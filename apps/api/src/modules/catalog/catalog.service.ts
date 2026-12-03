import { BadRequestException, Injectable } from '@nestjs/common';
import {
  DEMO_ALL_PRODUCTS,
  DEMO_THEME_PARK_IDS,
  quoteOrder,
  type BundleAllocationComponent,
  type CompactEntitlementTuple,
  type OnlineAdminFeeMode,
  type OrderQuoteResult,
  type PriceRuleInput,
  type PromoInput,
  type TaxProfileInput,
} from '@hone/domain';

export { DEMO_THEME_PARK_IDS };

export interface CatalogProductRecord {
  id: string;
  organizationId: string;
  destinationId: string;
  sku: string;
  name: string;
  productType: 'ENTRANCE' | 'RIDE' | 'BUNDLE' | 'GROUP' | 'ADDON';
  bundleTier?: 'TERUSAN' | 'ALL_IN';
  ticketModeDefault: 'INDIVIDUAL' | 'GROUP_MASTER';
  basePriceMinor: number;
  minQty: number;
  taxProfile: TaxProfileInput;
  costCenterId: string;
  priceRules: PriceRuleInput[];
  bundleComponents?: BundleAllocationComponent[];
  entitlements: CompactEntitlementTuple[];
}

@Injectable()
export class CatalogService {
  private readonly products = new Map<string, CatalogProductRecord>();
  private readonly promos = new Map<string, PromoInput>();

  constructor() {
    this.seedDefaultDemoThemeParkCatalog();
  }

  private seedDefaultDemoThemeParkCatalog(): void {
    for (const def of DEMO_ALL_PRODUCTS) {
      this.registerProduct({
        id: def.id,
        organizationId: DEMO_THEME_PARK_IDS.organizationId,
        destinationId: DEMO_THEME_PARK_IDS.destinationId,
        sku: def.sku,
        name: def.name,
        productType: def.productType,
        bundleTier: def.bundleTier,
        ticketModeDefault: def.ticketModeDefault,
        basePriceMinor: def.basePriceMinor,
        minQty: def.minQty,
        taxProfile: def.taxProfile,
        costCenterId: def.costCenterId,
        priceRules: def.priceRules,
        bundleComponents: def.bundleComponents,
        entitlements: def.entitlements,
      });
    }

    this.promos.set('LIBURAN10', {
      code: 'LIBURAN10',
      discountType: 'PERCENT_BPS',
      discountValue: 1000,
      maxDiscountMinor: 50_000,
      minOrderMinor: 50_000,
    });
  }

  registerProduct(product: CatalogProductRecord): CatalogProductRecord {
    if (product.bundleComponents && product.bundleComponents.length > 0) {
      const weightSum = product.bundleComponents.reduce((s, c) => s + c.weightBps, 0);
      if (weightSum !== 10000) {
        throw new BadRequestException(
          `Bundle ${product.sku} weights must sum to 10000 bps (got ${weightSum})`,
        );
      }
    }
    this.products.set(product.id, product);
    return product;
  }

  listProducts(organizationId: string, destinationId: string): CatalogProductRecord[] {
    return [...this.products.values()].filter(
      (p) => p.organizationId === organizationId && p.destinationId === destinationId,
    );
  }

  getProductOrThrow(productId: string, organizationId: string): CatalogProductRecord {
    const product = this.products.get(productId);
    if (!product || product.organizationId !== organizationId) {
      throw new BadRequestException(`Product not found in tenant scope: ${productId}`);
    }
    return product;
  }

  quoteCart(params: {
    organizationId: string;
    visitDate: string;
    items: Array<{ productId: string; quantity: number }>;
    promoCode?: string;
    onlineAdminFeeMode?: OnlineAdminFeeMode;
    onlineAdminFeeMinor?: number;
  }): OrderQuoteResult {
    const quoteLines = params.items.map((entry) => {
      const product = this.getProductOrThrow(entry.productId, params.organizationId);
      if (entry.quantity < product.minQty) {
        throw new BadRequestException(
          `Minimum quantity for ${product.name} is ${product.minQty}`,
        );
      }
      return {
        productId: product.id,
        productName: product.name,
        quantity: entry.quantity,
        basePriceMinor: product.basePriceMinor,
        priceRules: product.priceRules,
        taxProfile: product.taxProfile,
        costCenterId: product.costCenterId,
        bundleComponents: product.bundleComponents,
      };
    });

    const promo = params.promoCode
      ? this.promos.get(params.promoCode.trim().toUpperCase())
      : undefined;

    return quoteOrder({
      visitDate: params.visitDate,
      items: quoteLines,
      promo,
      onlineAdminFeeMode: params.onlineAdminFeeMode,
      onlineAdminFeeMinor: params.onlineAdminFeeMinor,
    });
  }
}
