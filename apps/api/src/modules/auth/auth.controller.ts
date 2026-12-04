import { Body, Controller, Optional, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DEMO_THEME_PARK_IDS } from '@hone/domain';
import { AdmissionService } from '../admission/admission.service.ts';
import { AuthService, type SensitiveOverrideAction } from './auth.service.ts';
import { RequirePermission, ScopedRbacGuard } from './rbac.guard.ts';

@ApiTags('3-Track Auth & Device Pairing')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    @Optional() private readonly admissionService?: AdmissionService,
  ) {}

  @Post('login')
  @ApiOperation({ summary: 'Track 1: Back-office Email + Password login (JWT Access + Refresh)' })
  login(@Body() body: { email: string; password: string }) {
    return this.authService.loginWithEmailPassword(body.email, body.password);
  }

  @Post('pin-login')
  @ApiOperation({ summary: 'Track 2: Fast 6-digit staff PIN login on POS/Gate terminals' })
  pinLogin(@Body() body: { organizationId?: string; pin: string }) {
    return this.authService.loginWithPin(
      body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      body.pin,
    );
  }

  @Post('devices/pairing-code')
  @ApiBearerAuth()
  @UseGuards(ScopedRbacGuard)
  @RequirePermission('devices:pair')
  @ApiOperation({
    summary: 'Track 2: Generate one-time pairing code for POS Terminal or Gate Scanner (RBAC)',
  })
  createPairingCode(
    @Body() body?: { organizationId?: string; destinationId?: string },
  ) {
    const { plainCode, expiresAtIso } = this.authService.generatePairingCode(
      body?.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      body?.destinationId ?? DEMO_THEME_PARK_IDS.destinationId,
    );
    return {
      pairingCode: plainCode,
      expiresAt: expiresAtIso,
      note: 'Exchange via POST /api/v1/auth/devices/pair with device Ed25519 SPKI PEM public key',
    };
  }

  @Post('devices/pair')
  @ApiOperation({
    summary: 'Track 2: Exchange pairing code + Ed25519 public key for signed deviceToken',
  })
  pairDevice(
    @Body()
    body: {
      pairingCode: string;
      deviceName: string;
      deviceType: 'POS_TERMINAL' | 'GATE_SCANNER';
      keyId: string;
      publicKeyPem: string;
    },
  ) {
    const result = this.authService.consumePairingCodeAndIssueDeviceToken(body);
    if (this.admissionService) {
      this.admissionService.registerVenueSigningKey({
        organizationId: result.organizationId,
        destinationId: result.destinationId,
        keyId: body.keyId,
        publicKeyPem: body.publicKeyPem,
        deviceId: result.deviceId,
        status: 'ACTIVE',
      });
    }
    return result;
  }

  @Post('supervisor-override')
  @ApiOperation({
    summary: 'Track 2 Anti-Fraud: Issue single-use 60s Supervisor Override Token via 6-digit PIN',
  })
  supervisorOverride(
    @Body()
    body: {
      organizationId?: string;
      destinationId?: string;
      pin: string;
      action: SensitiveOverrideAction;
      entityId: string;
      reasonCode: string;
    },
  ) {
    return this.authService.issueSupervisorOverrideByPin({
      organizationId: body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      destinationId: body.destinationId ?? DEMO_THEME_PARK_IDS.destinationId,
      submittedPin: body.pin,
      action: body.action,
      entityId: body.entityId,
      reasonCode: body.reasonCode,
    });
  }

  @Post('guest/magic-link-preview')
  @ApiOperation({
    summary: 'Track 3: Verify a Storefront Guest Checkout signed magic order token',
  })
  verifyGuestToken(@Body() body: { token: string }) {
    const claims = this.authService.verifyGuestMagicOrderToken(body.token);
    return { valid: Boolean(claims), claims };
  }
}
