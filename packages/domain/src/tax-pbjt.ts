/**
 * Deterministic Indonesia PBJT Tax Engine (UU HKPD No. 1/2022)
 * and Bundle Cost-Center Revenue Allocator.
 *
 * All monetary amounts are integers in minor units (IDR = whole Rupiah).
 * Zero floating-point drift guaranteed via Largest Remainder Method.
 */

export type TaxType = 'PBJT_HIBURAN' | 'PBJT_FNB' | 'PPN' | 'NON_TAX';
export type TaxMode = 'INCLUSIVE' | 'EXCLUSIVE';

export interface TaxProfileInput {
  id: string;
  taxType: TaxType;
  /** Rate in basis points (e.g. 1000 = 10.00%, 1100 = 11.00%) */
  rateBps: number;
  mode: TaxMode;
}

export interface TaxCalculationResult {
  grossMinor: number;
  netDppMinor: number;
  taxMinor: number;
  taxType: TaxType;
  rateBps: number;
  mode: TaxMode;
}

export interface BundleAllocationComponent {
  componentId: string;
  costCenterId: string;
  /** Weight in basis points; all components in a bundle MUST sum to 10000 */
  weightBps: number;
  taxProfile: TaxProfileInput;
}

export interface BundleAllocationLine extends TaxCalculationResult {
  componentId: string;
  costCenterId: string;
  weightBps: number;
}

export function calculatePbjt(
  amountMinor: number,
  profile: TaxProfileInput,
): TaxCalculationResult {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    throw new RangeError(`amountMinor must be a non-negative safe integer, got ${amountMinor}`);
  }
  if (!Number.isSafeInteger(profile.rateBps) || profile.rateBps < 0 || profile.rateBps > 10000) {
    throw new RangeError(`rateBps must be between 0 and 10000, got ${profile.rateBps}`);
  }

  if (profile.taxType === 'NON_TAX' || profile.rateBps === 0) {
    return {
      grossMinor: amountMinor,
      netDppMinor: amountMinor,
      taxMinor: 0,
      taxType: profile.taxType,
      rateBps: profile.rateBps,
      mode: profile.mode,
    };
  }

  if (profile.mode === 'INCLUSIVE') {
    const netDppMinor = Math.round((amountMinor * 10000) / (10000 + profile.rateBps));
    const taxMinor = amountMinor - netDppMinor;
    return {
      grossMinor: amountMinor,
      netDppMinor,
      taxMinor,
      taxType: profile.taxType,
      rateBps: profile.rateBps,
      mode: profile.mode,
    };
  }

  // EXCLUSIVE: amountMinor is Net DPP; tax is added on top
  const taxMinor = Math.round((amountMinor * profile.rateBps) / 10000);
  return {
    grossMinor: amountMinor + taxMinor,
    netDppMinor: amountMinor,
    taxMinor,
    taxType: profile.taxType,
    rateBps: profile.rateBps,
    mode: profile.mode,
  };
}

/**
 * Splits a bundle gross amount across cost-center components using the
 * Largest Remainder Method so SUM(allocated.grossMinor) === totalAmountMinor.
 */
export function allocateBundleRevenue(
  totalAmountMinor: number,
  components: readonly BundleAllocationComponent[],
): BundleAllocationLine[] {
  if (!Number.isSafeInteger(totalAmountMinor) || totalAmountMinor < 0) {
    throw new RangeError(`totalAmountMinor must be a non-negative safe integer`);
  }
  if (components.length === 0) {
    throw new Error('Bundle must contain at least one allocation component');
  }

  const totalWeight = components.reduce((sum, item) => sum + item.weightBps, 0);
  if (totalWeight !== 10000) {
    throw new Error(`Bundle component weights must sum to 10000 bps, got ${totalWeight}`);
  }

  const preliminary = components.map((comp, index) => {
    const exactNumerator = totalAmountMinor * comp.weightBps;
    const floored = Math.floor(exactNumerator / 10000);
    const remainder = exactNumerator % 10000;
    return { comp, index, floored, remainder };
  });

  let remainingUnits =
    totalAmountMinor - preliminary.reduce((sum, item) => sum + item.floored, 0);

  // Deterministic tie-breaker: highest remainder, then original index order
  const ranked = [...preliminary].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return a.index - b.index;
  });

  const allocatedByIndex = new Map<number, number>();
  for (const item of ranked) {
    const extra = remainingUnits > 0 ? 1 : 0;
    if (remainingUnits > 0) remainingUnits -= 1;
    allocatedByIndex.set(item.index, item.floored + extra);
  }

  return preliminary.map(({ comp, index }) => {
    const allocatedMinor = allocatedByIndex.get(index) ?? 0;
    const tax = calculatePbjt(allocatedMinor, comp.taxProfile);
    return {
      componentId: comp.componentId,
      costCenterId: comp.costCenterId,
      weightBps: comp.weightBps,
      ...tax,
    };
  });
}
