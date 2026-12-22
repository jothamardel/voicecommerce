export const formatNaira = (n: number): string => `₦${Math.round(n).toLocaleString('en-US')}`;

/** TTS-friendly money: "68,000 naira". */
export const spokenNaira = (n: number): string => `${Math.round(n).toLocaleString('en-US')} naira`;

export const formatQty = (n: number): string =>
  Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);

/** "bags" -> "bag" for "per bag" phrasing. Leaves mudu / kg untouched. */
export function singularUnit(unit: string): string {
  const u = unit.trim();
  if (/^(kg|kgs|kilograms?)$/i.test(u)) return 'kilogram';
  if (/^mudu$/i.test(u)) return 'mudu';
  if (/(ch|sh|x)es$/i.test(u)) return u.slice(0, -2);
  if (/[^s]s$/i.test(u)) return u.slice(0, -1);
  return u;
}

export function maskPhone(phone: string): string {
  const p = phone.trim();
  return p.length > 7 ? `${p.slice(0, 4)}•••${p.slice(-3)}` : p;
}

export const shortId = (id: string): string => id.slice(-6).toUpperCase();

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`;
}

export function toNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Number(value.replace(/[^\d.\-]/g, ''));
  return Number.NaN;
}
