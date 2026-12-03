import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteOrder, resolveUnitPriceMinor } from './pricing.ts';

const PBJT_HIBURAN = {
  id: 'tp-hiburan',
  taxType: 'PBJT_HIBURAN' as const,
  rateBps: 1000,
  mode: 'INCLUSIVE' as const,
};

test('resolveUnitPriceMinor picks HOLIDAY over WEEKEND and WEEKDAY', () => {
  const rules = [
    { id: 'r-wd', ruleType: 'WEEKDAY' as const, overridePriceMinor: 25_000, priority: 10 },
    { id: 'r-we', ruleType: 'WEEKEND' as const, overridePriceMinor: 35_000, priority: 10 },
    {
      id: 'r-hol',
      ruleType: 'HOLIDAY' as const,
      startDate: '2026-12-25',
      endDate: '2027-01-03',
      overridePriceMinor: 45_000,
      priority: 20,
    },
  ];

  // Thursday 2026-12-03 -> WEEKDAY
  assert.equal(resolveUnitPriceMinor(20_000, '2026-12-03', rules).unitPriceMinor, 25_000);
  // Saturday 2026-12-05 -> WEEKEND
  assert.equal(resolveUnitPriceMinor(20_000, '2026-12-05', rules).unitPriceMinor, 35_000);
  // Christmas peak season 2026-12-26 (Saturday) -> HOLIDAY overrides WEEKEND
  assert.equal(resolveUnitPriceMinor(20_000, '2026-12-26', rules).unitPriceMinor, 45_000);
});

test('quoteOrder keeps BUYER_PAID admin fee separated from PBJT DPP and balances exact Rupiah', () => {
  const quote = quoteOrder({
    visitDate: '2026-12-05', // Saturday
    onlineAdminFeeMode: 'BUYER_PAID',
    onlineAdminFeeMinor: 3_500,
    promo: {
      code: 'LIBURAN10',
      discountType: 'PERCENT_BPS',
      discountValue: 1000, // 10% off
    },
    items: [
      {
        productId: 'prod-terusan',
        productName: 'Paket Terusan Seru',
        quantity: 2,
        basePriceMinor: 75_000,
        priceRules: [
          { id: 'r-we', ruleType: 'WEEKEND', overridePriceMinor: 85_000, priority: 10 },
        ],
        taxProfile: PBJT_HIBURAN,
        costCenterId: 'CC-BUNDLE',
        bundleComponents: [
          { componentId: 'gate', costCenterId: 'CC-GATE', weightBps: 4000, taxProfile: PBJT_HIBURAN },
          { componentId: 'sky', costCenterId: 'CC-COASTER', weightBps: 3000, taxProfile: PBJT_HIBURAN },
          { componentId: 'water', costCenterId: 'CC-SPLASH', weightBps: 3000, taxProfile: PBJT_HIBURAN },
        ],
      },
    ],
  });

  // 2 x 85.000 = 170.000 -> 10% promo = 17.000 -> ticket net payable = 153.000 + 3.500 admin = 156.500
  assert.equal(quote.subtotalGrossMinor, 170_000);
  assert.equal(quote.discountTotalMinor, 17_000);
  assert.equal(quote.netDppTotalMinor + quote.taxTotalMinor, 153_000);
  assert.equal(quote.adminFeeMinor, 3_500);
  assert.equal(quote.payableTotalMinor, 156_500);
});
