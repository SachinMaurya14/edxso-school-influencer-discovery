/**
 * RFC-4180 compliant UTF-8 CSV serializer with spreadsheet formula-injection protection.
 *
 * Security policy:
 * - Untrusted string values whose leading character (or first character after leading
 *   ASCII whitespace / control chars) is one of `=`, `+`, `-`, `@`, `\t`, or `\r` are
 *   prefixed with a single leading apostrophe (`'`) before RFC-4180 quoting so spreadsheet
 *   applications treat them strictly as literal text rather than executable formulas.
 * - Trusted numeric cells (`cell.kind === 'number'`) are serialized as plain unquoted
 *   numeric literals so negative numbers or numeric scores remain parseable numbers.
 * - `null` / `undefined` values serialize as empty strings (`""`) so missing relevance
 *   scores or unknown totals are never conflated with numeric `0`.
 */

export type CsvCellValue =
  | { kind: 'text'; value: string | null | undefined }
  | { kind: 'number'; value: number | null | undefined; decimals?: number }
  | { kind: 'boolean'; value: boolean | null | undefined }
  | { kind: 'json'; value: unknown };

export const UTF8_BOM = '\uFEFF';

const FORMULA_TRIGGER_PATTERN = /^[\u0000-\u0020]*[=+\-@]|^[\t\r]/;

export function neutralizeCsvFormula(text: string): string {
  if (text.length === 0) return text;
  if (FORMULA_TRIGGER_PATTERN.test(text)) {
    return `'${text}`;
  }
  return text;
}

export function quoteCsvField(raw: string, forceQuote = false): string {
  const needsQuotes =
    forceQuote ||
    raw.includes(',') ||
    raw.includes('"') ||
    raw.includes('\n') ||
    raw.includes('\r');
  if (!needsQuotes) {
    return raw;
  }
  return `"${raw.replace(/"/g, '""')}"`;
}

export function serializeCsvCell(cell: CsvCellValue): string {
  if (cell.kind === 'number') {
    if (cell.value === null || cell.value === undefined || !Number.isFinite(cell.value)) {
      return '';
    }
    if (typeof cell.decimals === 'number') {
      return cell.value.toFixed(cell.decimals);
    }
    return String(cell.value);
  }

  if (cell.kind === 'boolean') {
    if (cell.value === null || cell.value === undefined) return '';
    return cell.value ? 'true' : 'false';
  }

  if (cell.kind === 'json') {
    if (cell.value === null || cell.value === undefined) return '';
    const encoded = JSON.stringify(cell.value);
    return quoteCsvField(neutralizeCsvFormula(encoded));
  }

  // kind === 'text'
  if (cell.value === null || cell.value === undefined) {
    return '';
  }
  const safeText = neutralizeCsvFormula(String(cell.value));
  return quoteCsvField(safeText);
}

export function serializeCsvTable(params: {
  headers: readonly string[];
  rows: readonly (readonly CsvCellValue[])[];
  includeBom?: boolean;
}): string {
  const { headers, rows, includeBom = true } = params;
  const lines: string[] = [];

  lines.push(headers.map((h) => quoteCsvField(h)).join(','));

  for (const row of rows) {
    lines.push(row.map((cell) => serializeCsvCell(cell)).join(','));
  }

  const body = `${lines.join('\r\n')}\r\n`;
  return includeBom ? `${UTF8_BOM}${body}` : body;
}
