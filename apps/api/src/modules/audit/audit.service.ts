import { Injectable } from '@nestjs/common';

export type AuditAction =
  | 'ORDER_VOID'
  | 'ORDER_REFUND'
  | 'TICKET_REPRINT'
  | 'RAIN_CHECK_ISSUE'
  | 'GATE_MANUAL_OVERRIDE'
  | 'OVERBOOKED_APPROVE'
  | 'SHIFT_BLIND_CLOSE'
  | 'SHIFT_APPROVE'
  | 'DEVICE_PAIR'
  | 'DEVICE_KEY_REVOKE';

const SUPERVISOR_MANDATORY_ACTIONS = new Set<AuditAction>([
  'ORDER_VOID',
  'ORDER_REFUND',
  'TICKET_REPRINT',
  'RAIN_CHECK_ISSUE',
  'GATE_MANUAL_OVERRIDE',
]);

export interface AppendAuditEntryInput {
  organizationId: string;
  destinationId?: string;
  actorUserId?: string;
  supervisorUserId?: string;
  action: AuditAction;
  entityType: string;
  entityId: string;
  reasonCode?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Append-only Audit Service enforcing mandatory supervisor authorization & reason
 * metadata for all anti-fraud critical actions.
 */
@Injectable()
export class AuditService {
  validateEntry(entry: AppendAuditEntryInput): void {
    if (!entry.organizationId) {
      throw new Error('Audit entry requires organizationId');
    }
    if (SUPERVISOR_MANDATORY_ACTIONS.has(entry.action)) {
      if (!entry.supervisorUserId) {
        throw new Error(`Audit action ${entry.action} requires supervisorUserId`);
      }
      if (!entry.reasonCode || !entry.reasonCode.trim()) {
        throw new Error(`Audit action ${entry.action} requires non-empty reasonCode`);
      }
    }
  }
}
