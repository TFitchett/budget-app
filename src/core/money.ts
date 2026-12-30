export const MAX_CENTS = 9_999_999;

/** `1234567` as `1,234,567`: a comma before each group of three digits from the right. */
export function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatCents(cents: number): string {
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, '0');
  return `${cents < 0 ? '-' : ''}$${groupThousands(String(dollars))}.${rest}`;
}

export function parseAmount(text: string): number | null {
  const clean = text.replace(/[$\s]/g, '');
  // Commas only as thousands separators: `1,800.50`, never `1,2,3` or `18,00`.
  const match = /^(\d*|\d{1,3}(?:,\d{3})+)(?:\.(\d{0,2}))?$/.exec(clean);
  if (!match) return null;
  const whole = (match[1] ?? '').replace(/,/g, '');
  const frac = match[2] ?? '';
  if (whole === '' && frac === '') return null;
  const cents = Number(whole || '0') * 100 + Number(frac.padEnd(2, '0'));
  return cents > MAX_CENTS ? null : cents;
}
