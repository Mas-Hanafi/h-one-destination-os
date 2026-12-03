import test from 'node:test';
import assert from 'node:assert/strict';
import { exportSptpdCsv, sanitizeCsvCell } from './sptpd-csv.ts';

test('sanitizeCsvCell neutralizes spreadsheet formula injection payloads', () => {
  assert.equal(sanitizeCsvCell('=CMD|"/C calc"!A0'), `"'=CMD|""/C calc""!A0"`);
  assert.equal(sanitizeCsvCell('+SUM(A1:A2)'), `'+SUM(A1:A2)`);
  assert.equal(sanitizeCsvCell('@HYPERLINK("http://evil")'), `"'@HYPERLINK(""http://evil"")"`);
  assert.equal(sanitizeCsvCell('H One - Theme Park'), 'H One - Theme Park');
});

test('exportSptpdCsv aggregates DPP and PBJT per cost center cleanly', () => {
  const csv = exportSptpdCsv([
    {
      businessDate: '2026-12-05',
      npwpd: 'P.0.0000000.00.00',
      destinationName: 'H One - Theme Park',
      costCenterCode: 'CC-GATE',
      taxType: 'PBJT_HIBURAN',
      netDppMinor: 22_727,
      taxMinor: 2_273,
    },
    {
      businessDate: '2026-12-05',
      npwpd: 'P.0.0000000.00.00',
      destinationName: 'H One - Theme Park',
      costCenterCode: 'CC-GATE',
      taxType: 'PBJT_HIBURAN',
      netDppMinor: 22_727,
      taxMinor: 2_273,
    },
  ]);

  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.equal(
    lines[1],
    '2026-12-05,P.0.0000000.00.00,H One - Theme Park,CC-GATE,PBJT_HIBURAN,45454,4546,50000',
  );
});
