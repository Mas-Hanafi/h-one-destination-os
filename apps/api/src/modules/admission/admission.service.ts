import { BadRequestException, Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { revokeVenueSigningKeyPg, upsertVenueSigningKeyPg } from '@hone/database';
import { verifyQrTicketEd25519 } from '../../common/crypto.ts';
import { DatabaseService } from '../../common/database.service.ts';
import { AuditService } from '../audit/audit.service.ts';
import { AuthService } from '../auth/auth.service.ts';

export interface VenueSigningKeyRecord {
  organizationId: string;
  destinationId: string;
  keyId: string;
  publicKeyPem: string;
  deviceId?: string | null;
  status: 'ACTIVE' | 'ROTATED' | 'REVOKED';
}

export interface TrackedEntitlement {
  attractionCode: string;
  maxUses: number; // -1 = unlimited
  usedCount: number;
  antiPassbackMinutes: number;
  lastAdmittedAtMs?: number;
}

export interface TrackedTicketState {
  ticketId: string;
  organizationId: string;
  destinationId: string;
  validDate: string;
  ticketMode: 'INDIVIDUAL' | 'GROUP_MASTER';
  status: 'ACTIVE' | 'PARTIALLY_USED' | 'FULLY_USED' | 'VOIDED' | 'REFUNDED';
  printCount: number;
  entitlements: TrackedEntitlement[];
}

export interface AdmissionScanResult {
  admitted: boolean;
  code:
    | 'ACCEPTED'
    | 'ACCEPTED_SUPERVISOR_OVERRIDE'
    | 'REJECTED_INVALID_SIG'
    | 'REJECTED_KEY_REVOKED'
    | 'REJECTED_WRONG_TENANT'
    | 'REJECTED_WRONG_DATE'
    | 'REJECTED_TICKET_INACTIVE'
    | 'REJECTED_WRONG_ATTRACTION'
    | 'REJECTED_ALREADY_USED'
    | 'REJECTED_INSUFFICIENT_PAX'
    | 'REJECTED_ANTIPASSBACK';
  ticketId?: string;
  remainingUsesForAttraction?: number;
  otherRemainingEntitlements?: Array<{ attractionCode: string; remaining: number }>;
  idempotentReplay?: boolean;
}

export interface RainCheckVoucherRecord {
  id: string;
  voucherCode: string;
  sourceTicketId: string;
  remainingEntitlements: Array<{ attractionCode: string; remainingUses: number }>;
  validUntil: string;
  issuedBySupervisorId: string;
  reasonCode: string;
}

@Injectable()
export class AdmissionService {
  private readonly signingKeys = new Map<string, VenueSigningKeyRecord>(); // `${orgId}:${keyId}`
  private readonly ticketStates = new Map<string, TrackedTicketState>(); // `${orgId}:${ticketId}`
  private readonly processedScanKeys = new Map<string, AdmissionScanResult>(); // `${orgId}:${idemKey}`
  private readonly rainChecks = new Map<string, RainCheckVoucherRecord>();

  constructor(
    private readonly authService: AuthService,
    private readonly auditService: AuditService,
    @Optional() private readonly databaseService?: DatabaseService,
  ) {}

  registerVenueSigningKey(key: VenueSigningKeyRecord): void {
    this.signingKeys.set(`${key.organizationId}:${key.keyId}`, key);
    if (this.databaseService?.isConfigured()) {
      void this.databaseService
        .withTenant(key.organizationId, (tx) =>
          upsertVenueSigningKeyPg(tx, {
            organizationId: key.organizationId,
            destinationId: key.destinationId,
            deviceId: key.deviceId ?? null,
            keyId: key.keyId,
            publicKeyEd25519: key.publicKeyPem,
          }),
        )
        .catch(() => {});
    }
  }

  listVenueSigningKeys(
    organizationId: string,
    destinationId?: string,
  ): VenueSigningKeyRecord[] {
    return [...this.signingKeys.values()].filter(
      (k) =>
        k.organizationId === organizationId &&
        (!destinationId || k.destinationId === destinationId),
    );
  }

  revokeVenueSigningKey(organizationId: string, keyId: string): void {
    const rec = this.signingKeys.get(`${organizationId}:${keyId}`);
    if (rec) rec.status = 'REVOKED';
    if (this.databaseService?.isConfigured()) {
      void this.databaseService
        .withTenant(organizationId, (tx) => revokeVenueSigningKeyPg(tx, organizationId, keyId))
        .catch(() => {});
    }
  }

  /**
   * Validates an Ed25519 H1T1 QR token (issued online by server OR offline by paired POS terminal).
   * Enforces: signature integrity, key status, tenant/destination scope, visit date,
   * attraction entitlement, pax headcount (Group Master), anti-passback cooldown, and idempotency.
   */
  validateAndAdmitQr(params: {
    organizationId: string;
    destinationId: string;
    attractionCode: string;
    qrToken: string;
    currentDateYmd: string;
    paxCount?: number;
    idempotencyKey?: string;
    nowMs?: number;
  }): AdmissionScanResult {
    const paxCount = params.paxCount ?? 1;
    const nowMs = params.nowMs ?? Date.now();

    if (params.idempotencyKey) {
      const prior = this.processedScanKeys.get(`${params.organizationId}:${params.idempotencyKey}`);
      if (prior) return { ...prior, idempotentReplay: true };
    }

    // Extract kid safely before full verify by inspecting H1T1 payload segment
    const parts = params.qrToken.trim().split('.');
    if (parts.length !== 3 || parts[0] !== 'H1T1') {
      return { admitted: false, code: 'REJECTED_INVALID_SIG' };
    }

    let rawKid: string;
    try {
      const decoded = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as {
        kid?: string;
      };
      if (!decoded.kid) return { admitted: false, code: 'REJECTED_INVALID_SIG' };
      rawKid = decoded.kid;
    } catch {
      return { admitted: false, code: 'REJECTED_INVALID_SIG' };
    }

    const keyRec = this.signingKeys.get(`${params.organizationId}:${rawKid}`);
    if (!keyRec) {
      return { admitted: false, code: 'REJECTED_INVALID_SIG' };
    }
    if (keyRec.status === 'REVOKED') {
      return { admitted: false, code: 'REJECTED_KEY_REVOKED' };
    }

    const verified = verifyQrTicketEd25519(params.qrToken, keyRec.publicKeyPem);
    if (!verified.valid) {
      return { admitted: false, code: 'REJECTED_INVALID_SIG' };
    }

    const payload = verified.parsed.payload;
    if (payload.oid !== params.organizationId || payload.did !== params.destinationId) {
      return { admitted: false, code: 'REJECTED_WRONG_TENANT' };
    }
    if (payload.d !== params.currentDateYmd) {
      return { admitted: false, code: 'REJECTED_WRONG_DATE', ticketId: payload.tid };
    }

    // Hydrate state automatically if this ticket was minted offline by a paired POS device!
    const stateKey = `${params.organizationId}:${payload.tid}`;
    let state = this.ticketStates.get(stateKey);
    if (!state) {
      state = {
        ticketId: payload.tid,
        organizationId: payload.oid,
        destinationId: payload.did,
        validDate: payload.d,
        ticketMode: payload.m === 'G' ? 'GROUP_MASTER' : 'INDIVIDUAL',
        status: 'ACTIVE',
        printCount: 1,
        entitlements: payload.e.map(([code, maxUses, antiPassbackMinutes]) => ({
          attractionCode: code,
          maxUses,
          usedCount: 0,
          antiPassbackMinutes,
        })),
      };
      this.ticketStates.set(stateKey, state);
    }

    if (state.status === 'VOIDED' || state.status === 'REFUNDED') {
      return { admitted: false, code: 'REJECTED_TICKET_INACTIVE', ticketId: state.ticketId };
    }

    const entitlement = state.entitlements.find((e) => e.attractionCode === params.attractionCode);
    if (!entitlement) {
      return { admitted: false, code: 'REJECTED_WRONG_ATTRACTION', ticketId: state.ticketId };
    }

    // Anti-passback cooldown check
    if (
      entitlement.antiPassbackMinutes > 0 &&
      entitlement.lastAdmittedAtMs !== undefined &&
      nowMs - entitlement.lastAdmittedAtMs < entitlement.antiPassbackMinutes * 60 * 1000
    ) {
      return { admitted: false, code: 'REJECTED_ANTIPASSBACK', ticketId: state.ticketId };
    }

    if (entitlement.maxUses !== -1) {
      const remaining = entitlement.maxUses - entitlement.usedCount;
      if (remaining <= 0) {
        return { admitted: false, code: 'REJECTED_ALREADY_USED', ticketId: state.ticketId };
      }
      if (paxCount > remaining) {
        return {
          admitted: false,
          code: 'REJECTED_INSUFFICIENT_PAX',
          ticketId: state.ticketId,
          remainingUsesForAttraction: remaining,
        };
      }
    }

    entitlement.usedCount += paxCount;
    entitlement.lastAdmittedAtMs = nowMs;

    const allUsed = state.entitlements.every(
      (e) => e.maxUses !== -1 && e.usedCount >= e.maxUses,
    );
    state.status = allUsed ? 'FULLY_USED' : 'PARTIALLY_USED';

    const result: AdmissionScanResult = {
      admitted: true,
      code: 'ACCEPTED',
      ticketId: state.ticketId,
      remainingUsesForAttraction:
        entitlement.maxUses === -1 ? -1 : entitlement.maxUses - entitlement.usedCount,
      otherRemainingEntitlements: state.entitlements
        .filter((e) => e.attractionCode !== params.attractionCode)
        .map((e) => ({
          attractionCode: e.attractionCode,
          remaining: e.maxUses === -1 ? -1 : Math.max(0, e.maxUses - e.usedCount),
        })),
    };

    if (params.idempotencyKey) {
      this.processedScanKeys.set(`${params.organizationId}:${params.idempotencyKey}`, result);
    }
    return result;
  }

  /**
   * Anti-Fraud Refund vs Rain-Check rule:
   * - Full Refund allowed ONLY if 0 entitlements have been used.
   * - If >=1 entitlement used (e.g., rain after Main Gate), full refund is BLOCKED;
   *   supervisor must issue a Rain-Check Voucher instead.
   */
  refundUnusedTicket(params: {
    organizationId: string;
    ticketId: string;
    supervisorOverrideToken: string;
  }): TrackedTicketState {
    const claims = this.authService.consumeSupervisorOverrideToken(
      params.supervisorOverrideToken,
      'ORDER_REFUND',
      params.ticketId,
      params.organizationId,
    );

    const state = this.ticketStates.get(`${params.organizationId}:${params.ticketId}`);
    if (!state) throw new BadRequestException('Ticket not found');

    const anyUsed = state.entitlements.some((e) => e.usedCount > 0);
    if (anyUsed) {
      throw new BadRequestException(
        'Cannot full-refund partially used ticket; issue a Rain-Check Voucher instead',
      );
    }

    this.auditService.validateEntry({
      organizationId: params.organizationId,
      destinationId: state.destinationId,
      supervisorUserId: claims.supervisorUserId,
      action: 'ORDER_REFUND',
      entityType: 'ticket',
      entityId: state.ticketId,
      reasonCode: claims.reasonCode,
    });

    state.status = 'REFUNDED';
    return state;
  }

  issueRainCheckVoucher(params: {
    organizationId: string;
    ticketId: string;
    supervisorOverrideToken: string;
    validUntilYmd: string;
  }): RainCheckVoucherRecord {
    const claims = this.authService.consumeSupervisorOverrideToken(
      params.supervisorOverrideToken,
      'RAIN_CHECK_ISSUE',
      params.ticketId,
      params.organizationId,
    );

    const state = this.ticketStates.get(`${params.organizationId}:${params.ticketId}`);
    if (!state) throw new BadRequestException('Ticket not found');

    const remainingEntitlements = state.entitlements
      .filter((e) => e.maxUses === -1 || e.usedCount < e.maxUses)
      .map((e) => ({
        attractionCode: e.attractionCode,
        remainingUses: e.maxUses === -1 ? -1 : e.maxUses - e.usedCount,
      }));

    if (remainingEntitlements.length === 0) {
      throw new BadRequestException('Ticket has no unused entitlements left for Rain-Check');
    }

    this.auditService.validateEntry({
      organizationId: params.organizationId,
      destinationId: state.destinationId,
      supervisorUserId: claims.supervisorUserId,
      action: 'RAIN_CHECK_ISSUE',
      entityType: 'ticket',
      entityId: state.ticketId,
      reasonCode: claims.reasonCode,
    });

    const voucher: RainCheckVoucherRecord = {
      id: randomUUID(),
      voucherCode: `RCV-${randomUUID().slice(0, 8).toUpperCase()}`,
      sourceTicketId: state.ticketId,
      remainingEntitlements,
      validUntil: params.validUntilYmd,
      issuedBySupervisorId: claims.supervisorUserId,
      reasonCode: claims.reasonCode,
    };
    this.rainChecks.set(voucher.id, voucher);
    return voucher;
  }

  /**
   * Anti-Fraud Ticket Reprint: requires Supervisor PIN override token & returns REPRINT #n watermark.
   */
  reprintTicket(params: {
    organizationId: string;
    ticketId: string;
    supervisorOverrideToken?: string;
  }): { ticketId: string; printCount: number; watermark: string } {
    if (!params.supervisorOverrideToken) {
      throw new UnauthorizedException('Ticket reprint requires Supervisor PIN override token');
    }

    const claims = this.authService.consumeSupervisorOverrideToken(
      params.supervisorOverrideToken,
      'TICKET_REPRINT',
      params.ticketId,
      params.organizationId,
    );

    const state = this.ticketStates.get(`${params.organizationId}:${params.ticketId}`);
    if (!state) throw new BadRequestException('Ticket not found');

    this.auditService.validateEntry({
      organizationId: params.organizationId,
      destinationId: state.destinationId,
      supervisorUserId: claims.supervisorUserId,
      action: 'TICKET_REPRINT',
      entityType: 'ticket',
      entityId: state.ticketId,
      reasonCode: claims.reasonCode,
    });

    state.printCount += 1;
    const reprintNumber = Math.max(1, state.printCount - 1);
    return {
      ticketId: state.ticketId,
      printCount: state.printCount,
      watermark: `REPRINT #${reprintNumber}`,
    };
  }
}
