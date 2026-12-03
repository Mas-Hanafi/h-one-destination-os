import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_ALL_IN_PRODUCT,
  DEMO_ALL_PRODUCTS,
  DEMO_PBJT_HIBURAN,
  DEMO_RIDES,
  DEMO_SINGLE_RIDE_PRODUCTS,
  DEMO_TERUSAN_PRODUCTS,
  DEMO_ZONES,
} from './demo-catalog.ts';
import { quoteOrder } from './pricing.ts';

test('H One - Theme Park demo catalog has exactly 30 rides, 5 Paket Terusan, and 1 Paket All-In', () => {
  assert.equal(DEMO_ZONES.length, 5);
  assert.equal(DEMO_RIDES.length, 30);
  assert.equal(DEMO_SINGLE_RIDE_PRODUCTS.length, 30);
  assert.equal(DEMO_TERUSAN_PRODUCTS.length, 5);
  assert.equal(DEMO_ALL_IN_PRODUCT.bundleTier, 'ALL_IN');
  assert.equal(DEMO_ALL_IN_PRODUCT.entitlements.length, 31); // GATE_MAIN + 30 rides
  assert.equal(DEMO_ALL_PRODUCTS.length, 38); // 1 All-In + 5 Terusan + 1 Entrance + 1 Group + 30 Rides
});

test('All 5 Paket Terusan and 1 Paket All-In have exact 10,000 bps weights and 0 Rupiah PBJT drift', () => {
  const bundles = [...DEMO_TERUSAN_PRODUCTS, DEMO_ALL_IN_PRODUCT];

  for (const bundle of bundles) {
    assert.ok(bundle.bundleComponents && bundle.bundleComponents.length > 0);
    const weightSum = bundle.bundleComponents.reduce((s, c) => s + c.weightBps, 0);
    assert.equal(weightSum, 10_000, `${bundle.sku} weight sum must be 10000`);

    const quote = quoteOrder({
      visitDate: '2026-12-05', // Weekend
      items: [
        {
          productId: bundle.id,
          productName: bundle.name,
          quantity: 1,
          basePriceMinor: bundle.basePriceMinor,
          priceRules: bundle.priceRules,
          taxProfile: DEMO_PBJT_HIBURAN,
          costCenterId: bundle.costCenterId,
          bundleComponents: bundle.bundleComponents,
        },
      ],
    });

    assert.equal(quote.netDppTotalMinor + quote.taxTotalMinor, quote.payableTotalMinor);
    assert.equal(quote.lines[0]!.allocations.length, bundle.bundleComponents.length);
  }
});
