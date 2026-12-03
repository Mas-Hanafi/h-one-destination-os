/**
 * Indonesia Bapenda SPTPD PBJT CSV Exporter (UU HKPD No. 1/2022)
 * Protects against CSV Formula Injection (=, +, -, @, tab, CR) on every cell.
 */

export interface SptpdLedgerRow {
  businessDate: string; // YYYY-MM-DD
  npwpd: string;
  destinationName: string;
  costCenterCode: string;
  taxType: string; // PBJT_HIBURAN | PBJT_FNB | PPN | NON_TAX
  netDppMinor: number;
  taxMinor: number;
}

const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

export function sanitizeCsvCell(value: string | number): string {
  const str = String(value);
  const safe = FORMULA_PREFIX_REGEX.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportSptpdCsv(rows: readonly SptpdLedgerRow[]): string {
  const header = [
    'Tanggal_Bisnis',
    'NPWPD',
    'Destinasi',
    'Cost_Center',
    'Kategori_Pajak',
    'Penjualan_Bersih_DPP_IDR',
    'Liabilitas_PBJT_IDR',
    'Total_Bruto_IDR',
  ];

  // Aggregate by (businessDate, npwpd, destinationName, costCenterCode, taxType)
  const grouped = new Map<string, SptpdLedgerRow>();
  for (const row of rows) {
    const key = `${row.businessDate}|${row.npwpd}|${row.destinationName}|${row.costCenterCode}|${row.taxType}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.netDppMinor += row.netDppMinor;
      existing.taxMinor += row.taxMinor;
    } else {
      grouped.set(key, { ...row });
    }
  }

  const lines = [header.join(',')];
  const sorted = [...grouped.values()].sort((a, b) =>
    `${a.businessDate}:${a.costCenterCode}:${a.taxType}`.localeCompare(
      `${b.businessDate}:${b.costCenterCode}:${b.taxType}`,
    ),
  );

  for (const item of sorted) {
    const gross = item.netDppMinor + item.taxMinor;
    lines.push(
      [
        sanitizeCsvCell(item.businessDate),
        sanitizeCsvCell(item.npwpd),
        sanitizeCsvCell(item.destinationName),
        sanitizeCsvCell(item.costCenterCode),
        sanitizeCsvCell(item.taxType),
        sanitizeCsvCell(item.netDppMinor),
        sanitizeCsvCell(item.taxMinor),
        sanitizeCsvCell(gross),
      ].join(','),
    );
  }

  return lines.join('\n');
}
