import { Injectable, UnauthorizedException } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { DEMO_THEME_PARK_IDS } from '@hone/domain';
import {
  hashSecret,
  signHmacToken,
  verifyHmacToken,
  verifySecret,
} from '../../common/crypto.ts';
import {
  hasScopedPermission,
  type ScopedRoleAssignment,
} from './rbac.types.ts';
import type { AuthenticatedAccessClaims } from './rbac.guard.ts';

export type SensitiveOverrideAction =
  | 'ORDER_VOID'
  | 'ORDER_REFUND'
  | 'TICKET_REPRINT'
  | 'RAIN_CHECK_ISSUE'
  | 'GATE_MANUAL_OVERRIDE';

export interface SupervisorOverrideClaims {
  typ: 'supervisor_override';
  organizationId: string;
  destinationId: string;
  supervisorUserId: string;
  action: SensitiveOverrideAction;
  entityId: string;
  reasonCode: string;
  jti: string;
}

export interface GuestMagicOrderClaims {
  typ: 'guest_magic_order';
  organizationId: string;
  destinationId: string;
  orderId: string;
  orderNumber: string;
}

interface StoredStaffUser {
  id: string;
  organizationId: string;
  email: string;
  fullName: string;
  passwordHash: string;
  pinHash?: string;
  assignments: ScopedRoleAssignment[];
}

interface PendingPairingCode {
  codeHash: string;
  organizationId: string;
  destinationId: string;
  expiresAtMs: number;
  used: boolean;
}

@Injectable()
export class AuthService {
  private readonly accessSecret =
    process.env.JWT_ACCESS_SECRET ?? 'dev-insecure-access-secret-change-me';
  private readonly refreshSecret =
    process.env.JWT_REFRESH_SECRET ?? 'dev-insecure-refresh-secret-change-me';

  private readonly consumedOverrideJtis = new Set<string>();
  private readonly users = new Map<string, StoredStaffUser>();
  private readonly pairingCodes = new Map<string, PendingPairingCode>();

  constructor() {
    this.seedDemoStaffUsers();
  }

  private seedDemoStaffUsers(): void {
    const orgId = DEMO_THEME_PARK_IDS.organizationId;
    const destId = DEMO_THEME_PARK_IDS.destinationId;

    const demoUsers: StoredStaffUser[] = [
      {
        id: '0198a001-0000-7000-8000-000000000001',
        organizationId: orgId,
        email: 'owner@h-one-themepark.local',
        fullName: 'Owner Demo (H One - Theme Park)',
        passwordHash: hashSecret('DemoOwner#2026'),
        pinHash: hashSecret('998877'),
        assignments: [{ organizationId: orgId, roleCode: 'ORG_OWNER' }],
      },
      {
        id: '0198a001-0000-7000-8000-000000000002',
        organizationId: orgId,
        email: 'supervisor@h-one-themepark.local',
        fullName: 'Supervisor Operasional',
        passwordHash: hashSecret('DemoSup#2026'),
        pinHash: hashSecret('778899'),
        assignments: [
          { organizationId: orgId, destinationId: destId, roleCode: 'OPERATIONS_SUPERVISOR' },
        ],
      },
      {
        id: '0198a001-0000-7000-8000-000000000003',
        organizationId: orgId,
        email: 'cashier@h-one-themepark.local',
        fullName: 'Budi (Kasir Loket 1)',
        passwordHash: hashSecret('DemoCashier#2026'),
        pinHash: hashSecret('123456'),
        assignments: [{ organizationId: orgId, destinationId: destId, roleCode: 'CASHIER' }],
      },
    ];

    for (const u of demoUsers) {
      this.users.set(u.email.toLowerCase(), u);
    }
  }

  /** Track 1: Back-office Email + Password login */
  loginWithEmailPassword(email: string, password: string): {
    accessToken: string;
    refreshToken: string;
    user: { id: string; email: string; fullName: string; organizationId: string; roles: string[] };
  } {
    const user = this.users.get(email.trim().toLowerCase());
    if (!user || !verifySecret(password, user.passwordHash)) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const claims: AuthenticatedAccessClaims = {
      typ: 'access',
      sub: user.id,
      email: user.email,
      organizationId: user.organizationId,
      assignments: user.assignments,
    };

    const accessToken = signHmacToken(claims, this.accessSecret, 15 * 60);
    const refreshToken = signHmacToken(
      { typ: 'refresh', sub: user.id, organizationId: user.organizationId },
      this.refreshSecret,
      7 * 24 * 60 * 60,
    );

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        organizationId: user.organizationId,
        roles: user.assignments.map((a) => a.roleCode),
      },
    };
  }

  /** Track 2: Fast 6-digit PIN login for Cashiers & Gate Officers */
  loginWithPin(organizationId: string, pin: string): {
    accessToken: string;
    staff: { id: string; fullName: string; roles: string[] };
  } {
    const matched = [...this.users.values()].find(
      (u) => u.organizationId === organizationId && u.pinHash && verifySecret(pin, u.pinHash),
    );
    if (!matched) {
      throw new UnauthorizedException('Invalid 6-digit staff PIN');
    }

    const claims: AuthenticatedAccessClaims = {
      typ: 'access',
      sub: matched.id,
      email: matched.email,
      organizationId: matched.organizationId,
      assignments: matched.assignments,
    };
    const accessToken = signHmacToken(claims, this.accessSecret, 8 * 60 * 60);
    return {
      accessToken,
      staff: {
        id: matched.id,
        fullName: matched.fullName,
        roles: matched.assignments.map((a) => a.roleCode),
      },
    };
  }

  /** Track 2: Manager generates one-time pairing code for POS/Gate terminal */
  generatePairingCode(
    organizationId: string = DEMO_THEME_PARK_IDS.organizationId,
    destinationId: string = DEMO_THEME_PARK_IDS.destinationId,
  ): { plainCode: string; codeHash: string; expiresAtIso: string } {
    const plainCode = randomBytes(4).toString('hex').toUpperCase();
    const codeHash = hashSecret(plainCode);
    const expiresAtMs = Date.now() + 15 * 60 * 1000;
    this.pairingCodes.set(plainCode, {
      codeHash,
      organizationId,
      destinationId,
      expiresAtMs,
      used: false,
    });
    return { plainCode, codeHash, expiresAtIso: new Date(expiresAtMs).toISOString() };
  }

  /** Track 2: POS/Gate exchanges one-time pairing code + Ed25519 public key for a signed device token */
  consumePairingCodeAndIssueDeviceToken(params: {
    pairingCode: string;
    deviceName: string;
    deviceType: 'POS_TERMINAL' | 'GATE_SCANNER';
    keyId: string;
    publicKeyPem: string;
  }): {
    deviceId: string;
    organizationId: string;
    destinationId: string;
    deviceToken: string;
  } {
    const entry = this.pairingCodes.get(params.pairingCode.trim().toUpperCase());
    if (!entry || entry.used || entry.expiresAtMs < Date.now()) {
      throw new UnauthorizedException('Invalid, used, or expired device pairing code');
    }
    entry.used = true;

    const deviceId = randomUUID();
    const deviceToken = signHmacToken(
      {
        typ: 'device',
        deviceId,
        deviceName: params.deviceName,
        deviceType: params.deviceType,
        keyId: params.keyId,
        organizationId: entry.organizationId,
        destinationId: entry.destinationId,
      },
      this.accessSecret,
      365 * 24 * 60 * 60,
    );

    return {
      deviceId,
      organizationId: entry.organizationId,
      destinationId: entry.destinationId,
      deviceToken,
    };
  }

  issueSupervisorOverrideByPin(params: {
    organizationId: string;
    destinationId: string;
    submittedPin: string;
    action: SensitiveOverrideAction;
    entityId: string;
    reasonCode: string;
  }): { overrideToken: string; expiresInSeconds: number; supervisorName: string } {
    const supervisor = [...this.users.values()].find(
      (u) =>
        u.organizationId === params.organizationId &&
        u.pinHash &&
        verifySecret(params.submittedPin, u.pinHash) &&
        hasScopedPermission(u.assignments, 'security:supervisor_override', {
          organizationId: params.organizationId,
          destinationId: params.destinationId,
        }),
    );
    if (!supervisor || !supervisor.pinHash) {
      throw new UnauthorizedException('Invalid supervisor PIN or insufficient permission');
    }

    const issued = this.issueSupervisorOverrideToken({
      supervisorUserId: supervisor.id,
      storedPinHash: supervisor.pinHash,
      submittedPin: params.submittedPin,
      assignments: supervisor.assignments,
      organizationId: params.organizationId,
      destinationId: params.destinationId,
      action: params.action,
      entityId: params.entityId,
      reasonCode: params.reasonCode,
    });

    return { ...issued, supervisorName: supervisor.fullName };
  }

  issueSupervisorOverrideToken(params: {
    supervisorUserId: string;
    storedPinHash: string;
    submittedPin: string;
    assignments: readonly ScopedRoleAssignment[];
    organizationId: string;
    destinationId: string;
    action: SensitiveOverrideAction;
    entityId: string;
    reasonCode: string;
  }): { overrideToken: string; expiresInSeconds: number } {
    if (!params.reasonCode.trim()) {
      throw new UnauthorizedException('Reason code is mandatory for supervisor overrides');
    }

    const canOverride = hasScopedPermission(
      params.assignments,
      'security:supervisor_override',
      {
        organizationId: params.organizationId,
        destinationId: params.destinationId,
      },
    );
    if (!canOverride) {
      throw new UnauthorizedException('User does not hold supervisor override permission in scope');
    }

    if (!verifySecret(params.submittedPin, params.storedPinHash)) {
      throw new UnauthorizedException('Invalid supervisor PIN');
    }

    const claims: SupervisorOverrideClaims = {
      typ: 'supervisor_override',
      organizationId: params.organizationId,
      destinationId: params.destinationId,
      supervisorUserId: params.supervisorUserId,
      action: params.action,
      entityId: params.entityId,
      reasonCode: params.reasonCode.trim(),
      jti: randomBytes(12).toString('hex'),
    };

    const ttlSeconds = 60;
    const overrideToken = signHmacToken(claims, this.accessSecret, ttlSeconds);
    return { overrideToken, expiresInSeconds: ttlSeconds };
  }

  consumeSupervisorOverrideToken(
    token: string,
    expectedAction: SensitiveOverrideAction,
    expectedEntityId: string,
    expectedOrganizationId: string,
  ): SupervisorOverrideClaims {
    const claims = verifyHmacToken<SupervisorOverrideClaims>(token, this.accessSecret);
    if (!claims || claims.typ !== 'supervisor_override') {
      throw new UnauthorizedException('Invalid or expired supervisor override token');
    }
    if (
      claims.action !== expectedAction ||
      claims.entityId !== expectedEntityId ||
      claims.organizationId !== expectedOrganizationId
    ) {
      throw new UnauthorizedException('Supervisor override token scope mismatch');
    }
    if (this.consumedOverrideJtis.has(claims.jti)) {
      throw new UnauthorizedException('Supervisor override token already consumed');
    }

    this.consumedOverrideJtis.add(claims.jti);
    return claims;
  }

  issueGuestMagicOrderToken(
    claims: Omit<GuestMagicOrderClaims, 'typ'>,
    ttlSeconds = 7 * 24 * 60 * 60,
  ): string {
    return signHmacToken<GuestMagicOrderClaims>(
      { typ: 'guest_magic_order', ...claims },
      this.accessSecret,
      ttlSeconds,
    );
  }

  verifyGuestMagicOrderToken(token: string): GuestMagicOrderClaims | null {
    const claims = verifyHmacToken<GuestMagicOrderClaims>(token, this.accessSecret);
    if (!claims || claims.typ !== 'guest_magic_order') return null;
    return claims;
  }
}
