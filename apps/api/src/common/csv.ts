/** One value of a CSV file. A text that a spreadsheet would run as a formula gets a leading quote. */
function cell(v: unknown): string {
  const s = v == null ? '' : v instanceof Date ? v.toISOString() : String(v);
  const safe = typeof v !== 'number' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** With a byte order mark, so Excel reads accents and other scripts correctly. */
export const csv = (head: string[], rows: unknown[][]): Buffer => Buffer.from(`\uFEFF${[head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`, 'utf8');
