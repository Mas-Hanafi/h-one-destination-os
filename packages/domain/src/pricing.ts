/**
 * Dynamic Price Calendar & Promo Evaluation Engine.
 * Evaluates WEEKDAY / WEEKEND / HOLIDAY / DATE_RANGE price rules in destination
 * calendar dates (YYYY-MM-DD) with deterministic integer minor units (IDR).
 */

import {
  allocateBundleRevenue,
  calculatePbjt,
  type BundleAllocationComponent,
  type BundleAllocationLine,
  type TaxProfileInput,
} from './tax-pbjt.ts';

export type PriceRuleType = 'WEEKDAY' | 'WEEKEND' | 'HOLIDAY' | 'DATE_RANGE';

export interface PriceRuleInput {
  id: string;
  ruleType: PriceRuleType;
  /** Inclusive start date YYYY-MM-DD (used for HOLIDAY / DATE_RANGE) */
  startDate?: string | null;
  /** Inclusive end date YYYY-MM-DD (used for HOLIDAY / DATE_RANGE) */
  endDate?: string | null;
  overridePriceMinor: number;
  /** Higher priority wins when multiple rules match */
  priority: number;
}

export interface PromoInput {
  code: string;
  discountType: 'PERCENT_BPS' | 'FIXED_MINOR';
  discountValue: number;
  maxDiscountMinor?: number | null;
  minOrderMinor?: number | null;
}

export type OnlineAdminFeeMode = 'MERCHANT_ABSORBED' | 'BUYER_PAID';

export function getDayType(visitDateYmd: string): 'WEEKDAY' | 'WEEKEND' {
  const parts = visitDateYmd.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isInteger(n))) {
    throw new Error(`Invalid YYYY-MM-DD date: ${visitDateYmd}`);
  }
  const utcDate = new Date(Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!));
  const day = utcDate.getUTCDay(); // 0 = Sun, 6 = Sat
  return day === 0 || day === 6 ? 'WEEKEND' : 'WEEKDAY';
}

export function resolveUnitPriceMinor(
  basePriceMinor: number,
  visitDateYmd: string,
  rules: readonly PriceRuleInput[],
): { unitPriceMinor: number; appliedRuleId: string | null; appliedRuleType: PriceRuleType | 'BASE' } {
  const dayType = getDayType(visitDateYmd);

  const matching = rules.filter((rule) => {
    if (rule.ruleType === 'WEEKDAY') return dayType === 'WEEKDAY';
    if (rule.ruleType === 'WEEKEND') return dayType === 'WEEKEND';
    if (rule.ruleType === 'HOLIDAY' || rule.ruleType === 'DATE_RANGE') {
      if (!rule.startDate) return false;
      const end = rule.endDate ?? rule.startDate;
      return visitDateYmd >= rule.startDate && visitDateYmd <= end;
    }
    return false;
  });

  if (matching.length === 0) {
    return { unitPriceMinor: basePriceMinor, appliedRuleId: null, appliedRuleType: 'BASE' };
  }

  // Specificity tie-breaker: HOLIDAY > DATE_RANGE > WEEKEND/WEEKDAY
  const specificityRank: Record<PriceRuleType, number> = {
    HOLIDAY: 4,
    DATE_RANGE: 3,
    WEEKEND: 2,
    WEEKDAY: 1,
  };

  const winner = [...matching].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return specificityRank[b.ruleType] - specificityRank[a.ruleType];
  })[0]!;

  return {
    unitPriceMinor: winner.overridePriceMinor,
    appliedRuleId: winner.id,
    appliedRuleType: winner.ruleType,
  };
}

export function computePromoDiscountMinor(
  grossSubtotalMinor: number,
  promo?: PromoInput | null,
): number {
  if (!promo || grossSubtotalMinor <= 0) return 0;
  if (promo.minOrderMinor && grossSubtotalMinor < promo.minOrderMinor) return 0;

  let discount =
    promo.discountType === 'PERCENT_BPS'
      ? Math.round((grossSubtotalMinor * promo.discountValue) / 10000)
      : promo.discountValue;

  if (promo.maxDiscountMinor && discount > promo.maxDiscountMinor) {
    discount = promo.maxDiscountMinor;
  }
  return Math.min(Math.max(0, discount), grossSubtotalMinor);
}

export interface QuoteLineInput {
  productId: string;
  productName: string;
  quantity: number;
  basePriceMinor: number;
  priceRules: readonly PriceRuleInput[];
  taxProfile: TaxProfileInput;
  costCenterId: string;
  bundleComponents?: readonly BundleAllocationComponent[];
}

export interface QuoteLineResult {
  productId: string;
  productName: string;
  quantity: number;
  unitPriceMinor: number;
  appliedRuleType: PriceRuleType | 'BASE';
  grossBeforeDiscountMinor: number;
  discountMinor: number;
  grossAfterDiscountMinor: number;
  netDppMinor: number;
  taxMinor: number;
  allocations: BundleAllocationLine[];
}

export interface OrderQuoteResult {
  visitDate: string;
  lines: QuoteLineResult[];
  subtotalGrossMinor: number;
  discountTotalMinor: number;
  netDppTotalMinor: number;
  taxTotalMinor: number;
  adminFeeMinor: number;
  payableTotalMinor: number;
}

/**
 * Produces a complete, audit-ready order price + PBJT + Cost-Center allocation quote.
 * Admin fee (when BUYER_PAID) is strictly separated from PBJT DPP.
 */
export function quoteOrder(params: {
  visitDate: string;
  items: readonly QuoteLineInput[];
  promo?: PromoInput | null;
  onlineAdminFeeMode?: OnlineAdminFeeMode;
  onlineAdminFeeMinor?: number;
}): OrderQuoteResult {
  if (params.items.length === 0) {
    throw new Error('Cannot quote an empty cart');
  }

  const priced = params.items.map((item) => {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new RangeError(`Invalid quantity for ${item.productId}`);
    }
    const { unitPriceMinor, appliedRuleType } = resolveUnitPriceMinor(
      item.basePriceMinor,
      params.visitDate,
      item.priceRules,
    );
    return {
      item,
      unitPriceMinor,
      appliedRuleType,
      grossBeforeDiscountMinor: unitPriceMinor * item.quantity,
    };
  });

  const subtotalGrossMinor = priced.reduce((sum, p) => sum + p.grossBeforeDiscountMinor, 0);
  const discountTotalMinor = computePromoDiscountMinor(subtotalGrossMinor, params.promo);

  // Distribute order-level discount across lines deterministically (largest remainder)
  let remainingDiscount = discountTotalMinor;
  const lineDiscounts = priced.map((p, idx) => {
    if (subtotalGrossMinor === 0 || discountTotalMinor === 0) return 0;
    const raw = Math.floor((discountTotalMinor * p.grossBeforeDiscountMinor) / subtotalGrossMinor);
    remainingDiscount -= raw;
    return { idx, raw, rem: (discountTotalMinor * p.grossBeforeDiscountMinor) % subtotalGrossMinor };
  });

  if (discountTotalMinor > 0 && remainingDiscount > 0) {
    const ranked = (lineDiscounts as Array<{ idx: number; raw: number; rem: number }>).sort(
      (a, b) => (b.rem !== a.rem ? b.rem - a.rem : a.idx - b.idx),
    );
    for (const entry of ranked) {
      if (remainingDiscount <= 0) break;
      entry.raw += 1;
      remainingDiscount -= 1;
    }
  }

  const discountByIdx = new Map<number, number>();
  for (let i = 0; i < lineDiscounts.length; i++) {
    const val = lineDiscounts[i];
    if (typeof val === 'number') discountByIdx.set(i, val);
    else if (val) discountByIdx.set(val.idx, val.raw);
  }

  const lines: QuoteLineResult[] = priced.map((p, idx) => {
    const discountMinor = discountByIdx.get(idx) ?? 0;
    const discountedAmount = p.grossBeforeDiscountMinor - discountMinor;

    const allocations: BundleAllocationLine[] =
      p.item.bundleComponents && p.item.bundleComponents.length > 0
        ? allocateBundleRevenue(discountedAmount, p.item.bundleComponents)
        : [
            {
              componentId: p.item.productId,
              costCenterId: p.item.costCenterId,
              weightBps: 10000,
              ...calculatePbjt(discountedAmount, p.item.taxProfile),
            },
          ];

    const grossAfterDiscountMinor = allocations.reduce((s, a) => s + a.grossMinor, 0);
    const netDppMinor = allocations.reduce((s, a) => s + a.netDppMinor, 0);
    const taxMinor = allocations.reduce((s, a) => s + a.taxMinor, 0);

    return {
      productId: p.item.productId,
      productName: p.item.productName,
      quantity: p.item.quantity,
      unitPriceMinor: p.unitPriceMinor,
      appliedRuleType: p.appliedRuleType,
      grossBeforeDiscountMinor: p.grossBeforeDiscountMinor,
      discountMinor,
      grossAfterDiscountMinor,
      netDppMinor,
      taxMinor,
      allocations,
    };
  });

  const netDppTotalMinor = lines.reduce((s, l) => s + l.netDppMinor, 0);
  const taxTotalMinor = lines.reduce((s, l) => s + l.taxMinor, 0);
  const ticketPayableMinor = lines.reduce((s, l) => s + l.grossAfterDiscountMinor, 0);
  const adminFeeMinor =
    params.onlineAdminFeeMode === 'BUYER_PAID' ? (params.onlineAdminFeeMinor ?? 0) : 0;

  return {
    visitDate: params.visitDate,
    lines,
    subtotalGrossMinor,
    discountTotalMinor,
    netDppTotalMinor,
    taxTotalMinor,
    adminFeeMinor,
    payableTotalMinor: ticketPayableMinor + adminFeeMinor,
  };
}
