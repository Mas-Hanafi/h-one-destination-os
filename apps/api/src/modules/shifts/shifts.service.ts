import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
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

  constructor(private readonly auditService: AuditService) {}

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
