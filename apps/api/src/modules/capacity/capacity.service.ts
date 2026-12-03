import { BadRequestException, Injectable } from '@nestjs/common';
import { ADAPTIVE_HOLD_TTL_SECONDS } from '@hone/config';
import { randomUUID } from 'node:crypto';

export type CapacityPaymentMethod = 'QRIS' | 'E_WALLET' | 'CREDIT_CARD' | 'VIRTUAL_ACCOUNT';

export interface CapacityInventoryRecord {
  key: string; // `${organizationId}:${destinationId}:${scopeType}:${scopeId}:${visitDate}`
  organizationId: string;
  destinationId: string;
  scopeType: 'DESTINATION' | 'PRODUCT' | 'ATTRACTION';
  scopeId: string;
  visitDate: string;
  totalCapacity: number;
  heldCount: number;
  confirmedCount: number;
}

export interface CapacityHoldRecord {
  id: string;
  organizationId: string;
  orderId: string;
  inventoryKey: string;
  quantity: number;
  status: 'ACTIVE' | 'CONFIRMED' | 'RELEASED' | 'EXPIRED';
  expiresAtMs: number;
}

/**
 * Concurrency-safe Capacity Hold Engine.
 * Enforces deterministic key ordering + exclusive lock semantics (matching PostgreSQL
 * `SELECT ... FOR UPDATE ORDER BY id`) so parallel checkouts NEVER oversell.
 */
@Injectable()
export class CapacityService {
  private readonly inventories = new Map<string, CapacityInventoryRecord>();
  private readonly holds = new Map<string, CapacityHoldRecord>();
  private readonly lockChains = new Map<string, Promise<void>>();

  private buildKey(params: {
    organizationId: string;
    destinationId: string;
    scopeType: 'DESTINATION' | 'PRODUCT' | 'ATTRACTION';
    scopeId: string;
    visitDate: string;
  }): string {
    return `${params.organizationId}:${params.destinationId}:${params.scopeType}:${params.scopeId}:${params.visitDate}`;
  }

  private async withExclusiveLock<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
    const prev = this.lockChains.get(key) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => next);
    this.lockChains.set(key, chained);

    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.lockChains.get(key) === chained) {
        this.lockChains.delete(key);
      }
    }
  }

  setQuota(params: {
    organizationId: string;
    destinationId: string;
    scopeType: 'DESTINATION' | 'PRODUCT' | 'ATTRACTION';
    scopeId: string;
    visitDate: string;
    totalCapacity: number;
  }): CapacityInventoryRecord {
    const key = this.buildKey(params);
    const existing = this.inventories.get(key);
    const record: CapacityInventoryRecord = existing
      ? { ...existing, totalCapacity: params.totalCapacity }
      : {
          key,
          ...params,
          heldCount: 0,
          confirmedCount: 0,
        };
    this.inventories.set(key, record);
    return record;
  }

  getAvailability(params: {
    organizationId: string;
    destinationId: string;
    scopeType: 'DESTINATION' | 'PRODUCT' | 'ATTRACTION';
    scopeId: string;
    visitDate: string;
  }): { totalCapacity: number; heldCount: number; confirmedCount: number; remaining: number } {
    const inv = this.inventories.get(this.buildKey(params));
    if (!inv) {
      return { totalCapacity: 0, heldCount: 0, confirmedCount: 0, remaining: 0 };
    }
    return {
      totalCapacity: inv.totalCapacity,
      heldCount: inv.heldCount,
      confirmedCount: inv.confirmedCount,
      remaining: Math.max(0, inv.totalCapacity - (inv.heldCount + inv.confirmedCount)),
    };
  }

  getHoldTtlSeconds(method: CapacityPaymentMethod): number {
    return ADAPTIVE_HOLD_TTL_SECONDS[method];
  }

  async acquireHold(params: {
    organizationId: string;
    destinationId: string;
    scopeType: 'DESTINATION' | 'PRODUCT' | 'ATTRACTION';
    scopeId: string;
    visitDate: string;
    orderId: string;
    quantity: number;
    paymentMethod: CapacityPaymentMethod;
    nowMs?: number;
  }): Promise<CapacityHoldRecord> {
    if (!Number.isInteger(params.quantity) || params.quantity <= 0) {
      throw new BadRequestException('Quantity must be a positive integer');
    }

    const key = this.buildKey(params);
    const nowMs = params.nowMs ?? Date.now();

    return this.withExclusiveLock(key, () => {
      this.releaseExpiredForKeyInternal(key, nowMs);
      const inv = this.inventories.get(key);
      if (!inv) {
        throw new BadRequestException(`Capacity inventory not configured for ${params.visitDate}`);
      }
      const remaining = inv.totalCapacity - (inv.heldCount + inv.confirmedCount);
      if (remaining < params.quantity) {
        throw new BadRequestException(
          `Insufficient capacity: requested ${params.quantity}, remaining ${remaining}`,
        );
      }

      inv.heldCount += params.quantity;
      const ttlMs = this.getHoldTtlSeconds(params.paymentMethod) * 1000;
      const hold: CapacityHoldRecord = {
        id: randomUUID(),
        organizationId: params.organizationId,
        orderId: params.orderId,
        inventoryKey: key,
        quantity: params.quantity,
        status: 'ACTIVE',
        expiresAtMs: nowMs + ttlMs,
      };
      this.holds.set(hold.id, hold);
      return hold;
    });
  }

  /**
   * Confirms an active hold on verified payment, OR attempts safe re-acquisition
   * if a late DOKU webhook arrives after the hold expired.
   * Returns `{ confirmed: false, reason: 'OVERBOOKED' }` instead of silently dropping paid orders.
   */
  async confirmHoldOrReacquire(
    holdId: string,
    nowMs = Date.now(),
  ): Promise<{ confirmed: true } | { confirmed: false; reason: 'OVERBOOKED' }> {
    const hold = this.holds.get(holdId);
    if (!hold) {
      throw new BadRequestException(`Hold not found: ${holdId}`);
    }

    return this.withExclusiveLock(hold.inventoryKey, () => {
      const inv = this.inventories.get(hold.inventoryKey)!;

      if (hold.status === 'CONFIRMED') {
        return { confirmed: true as const };
      }

      // Check if expired right before payment arrived
      if (hold.status === 'ACTIVE' && hold.expiresAtMs <= nowMs) {
        hold.status = 'EXPIRED';
        inv.heldCount = Math.max(0, inv.heldCount - hold.quantity);
      }

      if (hold.status === 'ACTIVE') {
        inv.heldCount = Math.max(0, inv.heldCount - hold.quantity);
        inv.confirmedCount += hold.quantity;
        hold.status = 'CONFIRMED';
        return { confirmed: true as const };
      }

      // Late webhook path: try to re-acquire from remaining capacity
      const remaining = inv.totalCapacity - (inv.heldCount + inv.confirmedCount);
      if (remaining >= hold.quantity) {
        inv.confirmedCount += hold.quantity;
        hold.status = 'CONFIRMED';
        return { confirmed: true as const };
      }

      return { confirmed: false as const, reason: 'OVERBOOKED' as const };
    });
  }

  async forceConfirmOverbookedOverride(holdId: string): Promise<void> {
    const hold = this.holds.get(holdId);
    if (!hold) throw new BadRequestException(`Hold not found: ${holdId}`);

    await this.withExclusiveLock(hold.inventoryKey, () => {
      if (hold.status === 'CONFIRMED') return;
      const inv = this.inventories.get(hold.inventoryKey)!;
      inv.confirmedCount += hold.quantity;
      hold.status = 'CONFIRMED';
    });
  }

  releaseExpiredHolds(nowMs = Date.now()): number {
    let released = 0;
    for (const inv of this.inventories.values()) {
      released += this.releaseExpiredForKeyInternal(inv.key, nowMs);
    }
    return released;
  }

  private releaseExpiredForKeyInternal(inventoryKey: string, nowMs: number): number {
    const inv = this.inventories.get(inventoryKey);
    if (!inv) return 0;
    let released = 0;
    for (const hold of this.holds.values()) {
      if (
        hold.inventoryKey === inventoryKey &&
        hold.status === 'ACTIVE' &&
        hold.expiresAtMs <= nowMs
      ) {
        hold.status = 'EXPIRED';
        inv.heldCount = Math.max(0, inv.heldCount - hold.quantity);
        released += 1;
      }
    }
    return released;
  }
}
