/**
 * Phone normalization & matching helpers for Nigerian (+234 / 080...) and international (+1...) numbers.
 * Keeps passwordless phone sign-in resilient when users type local vs E.164 formats.
 */
export function normalizePhone(raw: string): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[\s\-().]+/g, '');
  if (!cleaned) return '';

  // Local Nigerian 11-digit mobile number: 080..., 070..., 081..., 090..., 091...
  if (/^0[789][01]\d{8}$/.test(cleaned)) {
    return `+234${cleaned.slice(1)}`;
  }
  // Nigerian number missing leading '+'
  if (/^234[789][01]\d{8}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  // US/Canada 11-digit number starting with 1 missing leading '+'
  if (/^1\d{10}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (cleaned.startsWith('+')) {
    return `+${cleaned.slice(1).replace(/\D/g, '')}`;
  }
  return cleaned.replace(/\D/g, '');
}

export function isValidPhone(raw: string): boolean {
  const norm = normalizePhone(raw);
  const digits = norm.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 && /^\+?\d+$/.test(norm);
}

/**
 * Matches two phone numbers after E.164 normalization (also matching Nigerian local vs +234
 * and 10-digit suffix parity when one side omitted the country code).
 */
export function phonesMatch(a: string, b: string): boolean {
  const na = normalizePhone(a);
  const nb = normalizePhone(b);
  if (!na || !nb) return false;
  if (na === nb) return true;

  const da = na.replace(/\D/g, '');
  const db = nb.replace(/\D/g, '');
  if (da === db) return true;

  // Match 10-digit subscriber number when one omitted country code (e.g. 8031234567 vs +2348031234567)
  if (da.length >= 10 && db.length >= 10 && da.slice(-10) === db.slice(-10)) {
    const ccA = da.slice(0, -10);
    const ccB = db.slice(0, -10);
    if (!ccA || !ccB || ccA === ccB) return true;
  }
  return false;
}

