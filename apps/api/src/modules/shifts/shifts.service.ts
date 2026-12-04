import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DEMO_THEME_PARK_IDS } from '@hone/domain';
import { AuditService } from '../audit/audit.service.ts';

export interface ShiftInternalRecord {
  id: string;
  organizationId: string;
  destinationId: string;
  outletId: string;
  cashierUserId: string;
  status: 'OPEN' | 'CLOSED_PENDING_APPROVAL' | 'APPROVED';
  openingFloatMinor: number;
  cashSalesMinor: number;
  nonCashSalesMinor: number;
  actualCashMinor?: number;
  varianceMinor?: number;
  openedAtIso: string;
  closedAtIso?: string;
  approvedByUserId?: string;
}

/**
 * Anti-Fraud Blind Shift Closing View for Cashiers:
 * NEVER exposes expectedCashMinor or varianceMinor while the shift is OPEN or pending approval.
 */
export interface CashierShiftSafeView {
  id: string;
  outletId: string;
  status: 'OPEN' | 'CLOSED_PENDING_APPROVAL' | 'APPROVED';
  openingFloatMinor: number;
  openedAtIso: string;
  closedAtIso?: string;
}

export interface ManagerShiftReconciliationView extends CashierShiftSafeView {
  expectedCashMinor: number;
  nonCashSalesMinor: number;
  actualCashMinor?: number;
  varianceMinor?: number;
  approvedByUserId?: string;
}

@Injectable()
export class ShiftsService {
  private readonly shifts = new Map<string, ShiftInternalRecord>();

  constructor(private readonly auditService: AuditService) {
    // Seed 1 realistic closed shift awaiting Finance Manager approval for demo/UAT
    const demoShiftId = '0199a001-0000-7000-8000-000000000103';
    this.shifts.set(demoShiftId, {
      id: demoShiftId,
      organizationId: DEMO_THEME_PARK_IDS.organizationId,
      destinationId: DEMO_THEME_PARK_IDS.destinationId,
      outletId: 'LOKET-01',
      cashierUserId: '0198a001-0000-7000-8000-000000000003',
      status: 'CLOSED_PENDING_APPROVAL',
      openingFloatMinor: 500_000,
      cashSalesMinor: 4_250_000,
      nonCashSalesMinor: 8_900_000,
      actualCashMinor: 4_745_000,
      varianceMinor: -5_000,
      openedAtIso: '2026-12-05T01:00:00.000Z',
      closedAtIso: '2026-12-05T09:00:00.000Z',
    });
  }

  listManagerShifts(organizationId: string): ManagerShiftReconciliationView[] {
    return [...this.shifts.values()]
      .filter((s) => s.organizationId === organizationId)
      .map((s) => this.getManagerReconciliationView(organizationId, s.id));
  }

  openShift(params: {
    organizationId: string;
    destinationId: string;
    outletId: string;
    cashierUserId: string;
    openingFloatMinor: number;
  }): CashierShiftSafeView {
    const shift: ShiftInternalRecord = {
      id: randomUUID(),
      organizationId: params.organizationId,
      destinationId: params.destinationId,
      outletId: params.outletId,
      cashierUserId: params.cashierUserId,
      status: 'OPEN',
      openingFloatMinor: params.openingFloatMinor,
      cashSalesMinor: 0,
      nonCashSalesMinor: 0,
      openedAtIso: new Date().toISOString(),
    };
    this.shifts.set(shift.id, shift);
    return this.toCashierSafeView(shift);
  }

  recordShiftSale(
    organizationId: string,
    shiftId: string,
    amountMinor: number,
    isCash: boolean,
  ): void {
    const shift = this.getInternalOrThrow(organizationId, shiftId);
    if (shift.status !== 'OPEN') {
      throw new BadRequestException('Cannot record sale on a closed shift');
    }
    if (isCash) shift.cashSalesMinor += amountMinor;
    else shift.nonCashSalesMinor += amountMinor;
  }

  getCashierView(organizationId: string, shiftId: string): CashierShiftSafeView {
    return this.toCashierSafeView(this.getInternalOrThrow(organizationId, shiftId));
  }

  submitBlindClosing(params: {
    organizationId: string;
    shiftId: string;
    actualCashMinor: number;
  }): CashierShiftSafeView {
    const shift = this.getInternalOrThrow(params.organizationId, params.shiftId);
    if (shift.status !== 'OPEN') {
      throw new BadRequestException('Shift is already closed');
    }

    const expectedCash = shift.openingFloatMinor + shift.cashSalesMinor;
    shift.actualCashMinor = params.actualCashMinor;
    shift.varianceMinor = params.actualCashMinor - expectedCash;
    shift.status = 'CLOSED_PENDING_APPROVAL';
    shift.closedAtIso = new Date().toISOString();

    this.auditService.validateEntry({
      organizationId: shift.organizationId,
      destinationId: shift.destinationId,
      actorUserId: shift.cashierUserId,
      action: 'SHIFT_BLIND_CLOSE',
      entityType: 'shift',
      entityId: shift.id,
    });

    return this.toCashierSafeView(shift);
  }

  getManagerReconciliationView(
    organizationId: string,
    shiftId: string,
  ): ManagerShiftReconciliationView {
    const s = this.getInternalOrThrow(organizationId, shiftId);
    return {
      ...this.toCashierSafeView(s),
      expectedCashMinor: s.openingFloatMinor + s.cashSalesMinor,
      nonCashSalesMinor: s.nonCashSalesMinor,
      actualCashMinor: s.actualCashMinor,
      varianceMinor: s.varianceMinor,
      approvedByUserId: s.approvedByUserId,
    };
  }

  approveShift(params: {
    organizationId: string;
    shiftId: string;
    managerUserId: string;
  }): ManagerShiftReconciliationView {
    const shift = this.getInternalOrThrow(params.organizationId, params.shiftId);
    if (shift.status !== 'CLOSED_PENDING_APPROVAL') {
      throw new BadRequestException('Shift must be blind-closed before approval');
    }
    shift.status = 'APPROVED';
    shift.approvedByUserId = params.managerUserId;

    this.auditService.validateEntry({
      organizationId: shift.organizationId,
      destinationId: shift.destinationId,
      actorUserId: params.managerUserId,
      action: 'SHIFT_APPROVE',
      entityType: 'shift',
      entityId: shift.id,
    });

    return this.getManagerReconciliationView(params.organizationId, params.shiftId);
  }

  private getInternalOrThrow(organizationId: string, shiftId: string): ShiftInternalRecord {
    const shift = this.shifts.get(shiftId);
    if (!shift || shift.organizationId !== organizationId) {
      throw new BadRequestException('Shift not found in tenant scope');
    }
    return shift;
  }

  private toCashierSafeView(s: ShiftInternalRecord): CashierShiftSafeView {
    return {
      id: s.id,
      outletId: s.outletId,
      status: s.status,
      openingFloatMinor: s.openingFloatMinor,
      openedAtIso: s.openedAtIso,
      closedAtIso: s.closedAtIso,
    };
  }
}
