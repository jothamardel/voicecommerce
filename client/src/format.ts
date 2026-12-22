export const formatNaira = (amount: number): string =>
  `₦${Math.round(amount).toLocaleString('en-US')}`;

export const formatQty = (qty: number): string =>
  Number.isInteger(qty) ? String(qty) : String(Math.round(qty * 10) / 10);

export const shortId = (id: string): string => id.slice(-6).toUpperCase();

export function singularUnit(unit: string): string {
  const u = unit.trim();
  if (/^(kg|kgs|kilograms?)$/i.test(u)) return 'kg';
  if (/^mudu$/i.test(u)) return 'mudu';
  if (/(ch|sh|x)es$/i.test(u)) return u.slice(0, -2);
  if (/[^s]s$/i.test(u)) return u.slice(0, -1);
  return u;
}

export function formatElapsedSla(createdAtIso: string, nowMs: number): { label: string; severity: 'normal' | 'warn' | 'urgent' } {
  const diffSec = Math.max(0, Math.floor((nowMs - Date.parse(createdAtIso)) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;

  let label: string;
  if (hrs > 0) label = `${hrs}h ${String(mins).padStart(2, '0')}m`;
  else if (mins > 0) label = `${mins}m ${String(secs).padStart(2, '0')}s`;
  else label = `${secs}s`;

  const severity = diffSec >= 45 * 60 ? 'urgent' : diffSec >= 15 * 60 ? 'warn' : 'normal';
  return { label, severity };
}

export function formatClock(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

