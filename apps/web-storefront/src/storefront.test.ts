import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEMO_ALL_IN_PRODUCT,
  DEMO_SINGLE_RIDE_PRODUCTS,
  DEMO_TERUSAN_PRODUCTS,
  quoteOrder,
} from '@hone/domain';

test('Storefront demo catalog exposes 30 single rides, 5 zone bundles, and 1 all-in bundle with promo quoting', () => {
  assert.equal(DEMO_SINGLE_RIDE_PRODUCTS.length, 30);
  assert.equal(DEMO_TERUSAN_PRODUCTS.length, 5);
  assert.equal(DEMO_ALL_IN_PRODUCT.entitlements.length, 31);

  const quote = quoteOrder({
    visitDate: '2026-12-05',
    items: [
      {
        productId: DEMO_ALL_IN_PRODUCT.id,
        productName: DEMO_ALL_IN_PRODUCT.name,
        quantity: 2,
        basePriceMinor: DEMO_ALL_IN_PRODUCT.basePriceMinor,
        priceRules: DEMO_ALL_IN_PRODUCT.priceRules,
        taxProfile: DEMO_ALL_IN_PRODUCT.taxProfile,
        costCenterId: DEMO_ALL_IN_PRODUCT.costCenterId,
        bundleComponents: DEMO_ALL_IN_PRODUCT.bundleComponents,
      },
    ],
    promo: { code: 'LIBURAN10', discountType: 'PERCENT_BPS', discountValue: 1000 },
  });

  assert.ok(quote.payableTotalMinor > 0);
  assert.ok(quote.discountTotalMinor > 0);
  assert.equal(quote.netDppTotalMinor + quote.taxTotalMinor + quote.adminFeeMinor, quote.payableTotalMinor);
});
