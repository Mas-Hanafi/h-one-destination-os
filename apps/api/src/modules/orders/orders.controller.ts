import { Body, Controller, Get, Header, Headers, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DokuPaymentAdapter } from '@hone/integrations';
import { RequirePermission, ScopedRbacGuard } from '../auth/rbac.guard.ts';
import { DEMO_THEME_PARK_IDS } from '../catalog/catalog.service.ts';
import { OrdersService } from './orders.service.ts';
import type { CapacityPaymentMethod } from '../capacity/capacity.service.ts';

@ApiTags('Orders & DOKU Webhooks')
@Controller()
export class OrdersController {
  private readonly dokuAdapter = new DokuPaymentAdapter({
    clientId: process.env.DOKU_CLIENT_ID ?? 'BRN-DEMO-SANDBOX',
    secretKey: process.env.DOKU_SECRET_KEY ?? 'SK-DEMO-SANDBOX',
    baseUrl: process.env.DOKU_BASE_URL ?? 'https://api-sandbox.doku.com',
  });

  constructor(private readonly ordersService: OrdersService) {}

  @Post('orders')
  @ApiOperation({ summary: 'Create online order with adaptive capacity hold & PBJT quote' })
  createOrder(
    @Body()
    body: {
      organizationId?: string;
      destinationId?: string;
      visitDate: string;
      items: Array<{
        productId: string;
        quantity: number;
        groupModeOverride?: 'GROUP_MASTER' | 'INDIVIDUAL';
      }>;
      paymentMethod: CapacityPaymentMethod;
      idempotencyKey: string;
      promoCode?: string;
    },
  ) {
    return this.ordersService.createOnlineOrder({
      organizationId: body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      destinationId: body.destinationId ?? DEMO_THEME_PARK_IDS.destinationId,
      visitDate: body.visitDate,
      items: body.items,
      paymentMethod: body.paymentMethod,
      idempotencyKey: body.idempotencyKey,
      promoCode: body.promoCode,
    });
  }

  @Get('orders/overbooked')
  @ApiOperation({ summary: 'List late-paid DOKU orders awaiting OVERBOOKED_REVIEW escalation' })
  listOverbooked(@Query('organizationId') organizationId = DEMO_THEME_PARK_IDS.organizationId) {
    return this.ordersService.listOverbookedOrders(organizationId);
  }

  @Get('orders/sptpd.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="SPTPD-PBJT-H-One-Theme-Park.csv"')
  @ApiOperation({ summary: 'Download formula-safe Bapenda SPTPD PBJT CSV report' })
  downloadSptpdCsv(@Query('organizationId') organizationId = DEMO_THEME_PARK_IDS.organizationId) {
    return this.ordersService.exportSptpdCsvForOrg(organizationId);
  }

  @Post('orders/sync-offline-batch')
  @ApiOperation({ summary: 'Idempotently sync offline POS Terminal outbox orders upon reconnect' })
  syncOfflineBatch(
    @Body()
    body: {
      organizationId?: string;
      destinationId?: string;
      orders: Array<{
        idempotencyKey: string;
        orderNumber: string;
        visitDate: string;
        grossTotalMinor: number;
        netDppTotalMinor: number;
        taxTotalMinor: number;
        createdAtIso?: string;
      }>;
    },
  ) {
    return this.ordersService.syncOfflinePosBatch({
      organizationId: body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      destinationId: body.destinationId ?? DEMO_THEME_PARK_IDS.destinationId,
      orders: body.orders ?? [],
    });
  }

  @Post('orders/:orderId/resolve-overbooked')
  @ApiBearerAuth()
  @UseGuards(ScopedRbacGuard)
  @RequirePermission('orders:override_overbooked')
  @ApiOperation({ summary: 'Manager resolution for OVERBOOKED_REVIEW order (requires RBAC)' })
  resolveOverbooked(
    @Param('orderId') orderId: string,
    @Body()
    body: {
      organizationId?: string;
      decision: 'APPROVE_OVERRIDE' | 'TRIGGER_REFUND';
      supervisorUserId: string;
      reasonCode: string;
    },
  ) {
    return this.ordersService.resolveOverbookedOrder({
      organizationId: body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      orderId,
      decision: body.decision,
      supervisorUserId: body.supervisorUserId,
      reasonCode: body.reasonCode,
    });
  }

  @Post('webhooks/payments/doku')
  @ApiOperation({ summary: 'Verified idempotent DOKU payment webhook handler' })
  handleDokuWebhook(
    @Headers() headers: Record<string, string | undefined>,
    @Req() req: { rawBody?: Buffer; body?: unknown },
  ) {
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body ?? {});
    return this.ordersService.processDokuWebhook({
      headers,
      rawBody,
      requestTargetPath: process.env.DOKU_WEBHOOK_PATH ?? '/api/v1/webhooks/payments/doku',
      dokuAdapter: this.dokuAdapter,
    });
  }
}
