import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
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
