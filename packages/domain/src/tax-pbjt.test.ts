import test from 'node:test';
import assert from 'node:assert/strict';
import { allocateBundleRevenue, calculatePbjt } from './tax-pbjt.ts';

test('calculatePbjt INCLUSIVE 10% on Rp 25.000 produces zero drift', () => {
  const res = calculatePbjt(25_000, {
    id: 'tp-hiburan',
    taxType: 'PBJT_HIBURAN',
    rateBps: 1000,
    mode: 'INCLUSIVE',
  });
  assert.equal(res.grossMinor, 25_000);
  assert.equal(res.netDppMinor, 22_727);
  assert.equal(res.taxMinor, 2_273);
  assert.equal(res.netDppMinor + res.taxMinor, res.grossMinor);
});

test('calculatePbjt EXCLUSIVE 10% adds tax cleanly on top of DPP', () => {
  const res = calculatePbjt(50_000, {
    id: 'tp-hiburan-ex',
    taxType: 'PBJT_HIBURAN',
    rateBps: 1000,
    mode: 'EXCLUSIVE',
  });
  assert.equal(res.netDppMinor, 50_000);
  assert.equal(res.taxMinor, 5_000);
  assert.equal(res.grossMinor, 55_000);
});

test('allocateBundleRevenue preserves exact Rupiah sum across 3 uneven H One - Theme Park cost centers', () => {
  const taxHiburan = {
    id: 'tp-hiburan',
    taxType: 'PBJT_HIBURAN' as const,
    rateBps: 1000,
    mode: 'INCLUSIVE' as const,
  };
  const taxFnb = {
    id: 'tp-fnb',
    taxType: 'PBJT_FNB' as const,
    rateBps: 1000,
    mode: 'INCLUSIVE' as const,
  };

  const lines = allocateBundleRevenue(75_001, [
    { componentId: 'gate', costCenterId: 'CC-GATE', weightBps: 3334, taxProfile: taxHiburan },
    { componentId: 'coaster', costCenterId: 'CC-COASTER', weightBps: 3333, taxProfile: taxHiburan },
    { componentId: 'fnb', costCenterId: 'CC-FNB', weightBps: 3333, taxProfile: taxFnb },
  ]);

  const totalGross = lines.reduce((sum, l) => sum + l.grossMinor, 0);
  const totalDppPlusTax = lines.reduce((sum, l) => sum + l.netDppMinor + l.taxMinor, 0);

  assert.equal(totalGross, 75_001);
  assert.equal(totalDppPlusTax, 75_001);
  assert.equal(lines.length, 3);
});
