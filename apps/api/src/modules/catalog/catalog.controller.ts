import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { DEMO_PBJT_HIBURAN } from '@hone/domain';
import { RequirePermission, ScopedRbacGuard } from '../auth/rbac.guard.ts';
import { CatalogService, DEMO_THEME_PARK_IDS } from './catalog.service.ts';

@ApiTags('Catalog & Dynamic Pricing')
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  @Get('products')
  @ApiOperation({ summary: 'List active ticket products, bundles, and group packages' })
  listProducts(
    @Query('organizationId') organizationId = DEMO_THEME_PARK_IDS.organizationId,
    @Query('destinationId') destinationId = DEMO_THEME_PARK_IDS.destinationId,
  ) {
    return {
      organizationId,
      destinationId,
      products: this.catalogService.listProducts(organizationId, destinationId),
    };
  }

  @Post('products')
  @ApiBearerAuth()
  @UseGuards(ScopedRbacGuard)
  @RequirePermission('catalog:write')
  @ApiOperation({ summary: 'Create a new ticket/ride product (requires catalog:write permission)' })
  createProduct(
    @Body()
    body: {
      organizationId?: string;
      destinationId?: string;
      sku: string;
      name: string;
      productType: 'ENTRANCE' | 'RIDE' | 'BUNDLE' | 'GROUP' | 'ADDON';
      basePriceMinor: number;
      costCenterId?: string;
      attractionCode?: string;
    },
  ) {
    const orgId = body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId;
    const destId = body.destinationId ?? DEMO_THEME_PARK_IDS.destinationId;
    const id = `prod-custom-${body.sku.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
    return this.catalogService.registerProduct({
      id,
      organizationId: orgId,
      destinationId: destId,
      sku: body.sku.toUpperCase(),
      name: body.name,
      productType: body.productType,
      ticketModeDefault: body.productType === 'GROUP' ? 'GROUP_MASTER' : 'INDIVIDUAL',
      basePriceMinor: body.basePriceMinor,
      minQty: body.productType === 'GROUP' ? 20 : 1,
      taxProfile: DEMO_PBJT_HIBURAN,
      costCenterId: body.costCenterId ?? 'CC-GATE',
      priceRules: [],
      entitlements: [[body.attractionCode ?? 'GATE_MAIN', 1, 0]],
    });
  }

  @Post('quote')
  @ApiOperation({
    summary: 'Compute dynamic Weekday/Weekend/Holiday quote with PBJT & Cost-Center breakdown',
  })
  quoteCart(
    @Body()
    body: {
      organizationId?: string;
      visitDate: string;
      items: Array<{ productId: string; quantity: number }>;
      promoCode?: string;
      onlineAdminFeeMode?: 'MERCHANT_ABSORBED' | 'BUYER_PAID';
      onlineAdminFeeMinor?: number;
    },
  ) {
    return this.catalogService.quoteCart({
      organizationId: body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      visitDate: body.visitDate,
      items: body.items,
      promoCode: body.promoCode,
      onlineAdminFeeMode: body.onlineAdminFeeMode,
      onlineAdminFeeMinor: body.onlineAdminFeeMinor,
    });
  }
}
