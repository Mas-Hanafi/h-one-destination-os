import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermission, ScopedRbacGuard } from '../auth/rbac.guard.ts';
import { DEMO_THEME_PARK_IDS } from '../catalog/catalog.service.ts';
import { AdmissionService } from './admission.service.ts';

@ApiTags('Admission, Signing Keys, Offline Sync, Rain-Check & Reprint')
@Controller('admission')
export class AdmissionController {
  constructor(private readonly admissionService: AdmissionService) {}

  @Get('signing-keys')
  @ApiOperation({
    summary: 'Fetch active Ed25519 venue signing keys for offline Gate Scanner sync',
  })
  listSigningKeys(
    @Query('organizationId') organizationId = DEMO_THEME_PARK_IDS.organizationId,
    @Query('destinationId') destinationId = DEMO_THEME_PARK_IDS.destinationId,
  ) {
    return {
      organizationId,
      destinationId,
      keys: this.admissionService.listVenueSigningKeys(organizationId, destinationId),
    };
  }

  @Post('signing-keys')
  @ApiOperation({
    summary: 'Register a paired POS terminal WebCrypto Ed25519 public key into venue_signing_keys',
  })
  registerSigningKey(
    @Body()
    body: {
      organizationId?: string;
      destinationId?: string;
      keyId: string;
      publicKeyPem: string;
      deviceId?: string;
    },
  ) {
    const rec = {
      organizationId: body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      destinationId: body.destinationId ?? DEMO_THEME_PARK_IDS.destinationId,
      keyId: body.keyId,
      publicKeyPem: body.publicKeyPem,
      deviceId: body.deviceId ?? null,
      status: 'ACTIVE' as const,
    };
    this.admissionService.registerVenueSigningKey(rec);
    return { registered: true, keyId: rec.keyId };
  }

  @Post('signing-keys/:keyId/revoke')
  @ApiBearerAuth()
  @UseGuards(ScopedRbacGuard)
  @RequirePermission('devices:revoke_key')
  @ApiOperation({ summary: 'Immediately revoke a compromised POS/Device Ed25519 signing key' })
  revokeSigningKey(
    @Param('keyId') keyId: string,
    @Body() body?: { organizationId?: string },
  ) {
    const orgId = body?.organizationId ?? DEMO_THEME_PARK_IDS.organizationId;
    this.admissionService.revokeVenueSigningKey(orgId, keyId);
    return { revoked: true, keyId };
  }

  @Post('scan')
  @ApiOperation({
    summary: 'Validate Ed25519 QR ticket (online or offline POS-issued) for an attraction/gate',
  })
  scanQr(
    @Body()
    body: {
      organizationId?: string;
      destinationId?: string;
      attractionCode: string;
      qrToken: string;
      currentDateYmd: string;
      paxCount?: number;
      idempotencyKey?: string;
    },
  ) {
    return this.admissionService.validateAndAdmitQr({
      organizationId: body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      destinationId: body.destinationId ?? DEMO_THEME_PARK_IDS.destinationId,
      attractionCode: body.attractionCode,
      qrToken: body.qrToken,
      currentDateYmd: body.currentDateYmd,
      paxCount: body.paxCount,
      idempotencyKey: body.idempotencyKey,
    });
  }

  @Post('sync-offline-batch')
  @ApiOperation({
    summary: 'Idempotently sync offline Gate Scanner admission outbox events upon reconnect',
  })
  syncOfflineBatch(
    @Body()
    body: {
      organizationId?: string;
      destinationId?: string;
      events: Array<{
        idempotencyKey: string;
        qrToken: string;
        attractionCode: string;
        currentDateYmd: string;
        paxCount?: number;
      }>;
    },
  ) {
    const orgId = body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId;
    const destId = body.destinationId ?? DEMO_THEME_PARK_IDS.destinationId;
    const results = (body.events ?? []).map((ev) => ({
      idempotencyKey: ev.idempotencyKey,
      ...this.admissionService.validateAndAdmitQr({
        organizationId: orgId,
        destinationId: destId,
        attractionCode: ev.attractionCode,
        qrToken: ev.qrToken,
        currentDateYmd: ev.currentDateYmd,
        paxCount: ev.paxCount,
        idempotencyKey: ev.idempotencyKey,
      }),
    }));
    return { syncedCount: results.length, results };
  }

  @Post('rain-check')
  @ApiOperation({ summary: 'Issue Rain-Check Voucher for partially-used ticket (Supervisor PIN)' })
  issueRainCheck(
    @Body()
    body: {
      organizationId?: string;
      ticketId: string;
      supervisorOverrideToken: string;
      validUntilYmd: string;
    },
  ) {
    return this.admissionService.issueRainCheckVoucher({
      organizationId: body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      ticketId: body.ticketId,
      supervisorOverrideToken: body.supervisorOverrideToken,
      validUntilYmd: body.validUntilYmd,
    });
  }
}
