import {
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { verifyHmacToken } from '../../common/crypto.ts';
import {
  hasScopedPermission,
  type PermissionCode,
  type ScopedRoleAssignment,
} from './rbac.types.ts';

export const REQUIRED_PERMISSION_KEY = 'hone:required_permission';
export const RequirePermission = (permission: PermissionCode) =>
  SetMetadata(REQUIRED_PERMISSION_KEY, permission);

export interface AuthenticatedAccessClaims {
  typ: 'access';
  sub: string; // userId
  email: string;
  organizationId: string;
  assignments: ScopedRoleAssignment[];
}

export function extractAndVerifyAccessToken(
  authHeader: string | undefined,
  secret: string,
): AuthenticatedAccessClaims {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new UnauthorizedException('Missing Bearer access token');
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const claims = verifyHmacToken<AuthenticatedAccessClaims>(token, secret);
  if (!claims || claims.typ !== 'access') {
    throw new UnauthorizedException('Invalid or expired access token');
  }
  return claims;
}

@Injectable()
export class ScopedRbacGuard implements CanActivate {
  private readonly accessSecret =
    process.env.JWT_ACCESS_SECRET ?? 'dev-insecure-access-secret-change-me';

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<PermissionCode | undefined>(
      REQUIRED_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required) return true;

    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      query?: Record<string, string | undefined>;
      body?: Record<string, unknown>;
      authContext?: AuthenticatedAccessClaims;
    }>();

    const claims = extractAndVerifyAccessToken(req.headers.authorization, this.accessSecret);
    req.authContext = claims;

    const targetOrgId =
      (typeof req.body?.organizationId === 'string' ? req.body.organizationId : undefined) ??
      req.query?.organizationId ??
      claims.organizationId;
    const targetDestId =
      (typeof req.body?.destinationId === 'string' ? req.body.destinationId : undefined) ??
      req.query?.destinationId;

    const allowed = hasScopedPermission(claims.assignments, required, {
      organizationId: targetOrgId,
      destinationId: targetDestId,
    });
    if (!allowed) {
      throw new ForbiddenException(`Missing permission "${required}" in requested tenant scope`);
    }
    return true;
  }
}
