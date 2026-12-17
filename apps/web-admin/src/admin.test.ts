import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_THEME_PARK_IDS, exportSptpdCsv } from '@hone/domain';

test('Admin SPTPD PBJT CSV export neutralizes formula injection and includes NPWPD', () => {
  const csv = exportSptpdCsv([
    {
      businessDate: '2026-12-05',
      npwpd: DEMO_THEME_PARK_IDS.npwpd,
      destinationName: '=SUM(A1:A2)',
      costCenterCode: 'CC-GATE',
      taxType: 'PBJT_HIBURAN',
      netDppMinor: 10_000_000,
      taxMinor: 1_000_000,
    },
  ]);

  assert.match(csv, new RegExp(DEMO_THEME_PARK_IDS.npwpd.replace(/\./g, '\\.')));
  assert.equal(csv.includes(',=SUM('), false);
  assert.ok(csv.includes("'=SUM(A1:A2)"));
});
