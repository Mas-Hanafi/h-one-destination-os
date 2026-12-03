export type RoleCode =
  | 'PLATFORM_SUPER_ADMIN'
  | 'ORG_OWNER'
  | 'DESTINATION_MANAGER'
  | 'FINANCE_MANAGER'
  | 'SALES_MANAGER'
  | 'OPERATIONS_SUPERVISOR'
  | 'CASHIER'
  | 'GATE_OFFICER';

export type PermissionCode =
  | 'platform:manage'
  | 'org:manage'
  | 'catalog:write'
  | 'capacity:write'
  | 'orders:read'
  | 'orders:override_overbooked'
  | 'pos:sell'
  | 'gate:scan'
  | 'shift:blind_close'
  | 'shift:approve'
  | 'finance:read'
  | 'finance:export_sptpd'
  | 'security:supervisor_override'
  | 'devices:pair'
  | 'devices:revoke_key'
  | 'audit:read';

export const ROLE_PERMISSIONS: Record<RoleCode, readonly PermissionCode[]> = {
  PLATFORM_SUPER_ADMIN: [
    'platform:manage',
    'org:manage',
    'catalog:write',
    'capacity:write',
    'orders:read',
    'orders:override_overbooked',
    'pos:sell',
    'gate:scan',
    'shift:blind_close',
    'shift:approve',
    'finance:read',
    'finance:export_sptpd',
    'security:supervisor_override',
    'devices:pair',
    'devices:revoke_key',
    'audit:read',
  ],
  ORG_OWNER: [
    'org:manage',
    'catalog:write',
    'capacity:write',
    'orders:read',
    'orders:override_overbooked',
    'pos:sell',
    'gate:scan',
    'shift:blind_close',
    'shift:approve',
    'finance:read',
    'finance:export_sptpd',
    'security:supervisor_override',
    'devices:pair',
    'devices:revoke_key',
    'audit:read',
  ],
  DESTINATION_MANAGER: [
    'catalog:write',
    'capacity:write',
    'orders:read',
    'orders:override_overbooked',
    'shift:approve',
    'finance:read',
    'security:supervisor_override',
    'devices:pair',
    'devices:revoke_key',
    'audit:read',
  ],
  FINANCE_MANAGER: [
    'orders:read',
    'shift:approve',
    'finance:read',
    'finance:export_sptpd',
    'audit:read',
  ],
  SALES_MANAGER: ['catalog:write', 'capacity:write', 'orders:read'],
  OPERATIONS_SUPERVISOR: [
    'orders:read',
    'gate:scan',
    'security:supervisor_override',
    'devices:pair',
  ],
  CASHIER: ['pos:sell', 'shift:blind_close', 'orders:read'],
  GATE_OFFICER: ['gate:scan'],
};

export interface ScopedRoleAssignment {
  organizationId: string;
  roleCode: RoleCode;
  destinationId?: string | null;
  venueId?: string | null;
  outletId?: string | null;
}

export interface TargetAccessScope {
  organizationId: string;
  destinationId?: string;
  venueId?: string;
  outletId?: string;
}

/**
 * Evaluates whether any role assignment grants `permission` within `targetScope`.
 * Strict hierarchical isolation:
 * - Organization MUST ALWAYS match (except PLATFORM_SUPER_ADMIN).
 * - If assignment is narrowed to a destination/venue/outlet, it ONLY applies to that scope.
 */
export function hasScopedPermission(
  assignments: readonly ScopedRoleAssignment[],
  permission: PermissionCode,
  targetScope: TargetAccessScope,
): boolean {
  return assignments.some((a) => {
    const perms = ROLE_PERMISSIONS[a.roleCode];
    if (!perms || !perms.includes(permission)) return false;

    if (a.roleCode === 'PLATFORM_SUPER_ADMIN') return true;
    if (a.organizationId !== targetScope.organizationId) return false;

    if (a.destinationId && a.destinationId !== targetScope.destinationId) return false;
    if (a.venueId && a.venueId !== targetScope.venueId) return false;
    if (a.outletId && a.outletId !== targetScope.outletId) return false;

    return true;
  });
}
