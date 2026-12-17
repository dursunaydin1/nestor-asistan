// Phone numbers are stored as E.164 (+905321234567) so the duplicate check (FR-PER-02) compares
// like with like. Agents type them every way: 0532 123 45 67, 532-123-4567, +90 (532) 123 45 67,
// 0090 532… Anything without a country code is read as Turkish.

// Same pattern as the database CHECK on phone columns
export const e164Pattern = /^\+[1-9][0-9]{6,14}$/;

export function toE164(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed === '') return null;
  // Only digits and a leading plus carry meaning; spaces, dots, dashes and brackets do not
  if (/[^\d\s+().-]/.test(trimmed) || trimmed.lastIndexOf('+') > 0) return null;

  let digits = trimmed.replace(/\D/g, '');
  let international = trimmed.startsWith('+');
  if (!international && digits.startsWith('00')) {
    digits = digits.slice(2);
    international = true;
  }

  if (!international) {
    // National form: optional trunk 0, then a 10-digit number starting 2–5 or 8
    if (digits.startsWith('0')) digits = digits.slice(1);
    if (!/^[2-58]\d{9}$/.test(digits)) return null;
    digits = `90${digits}`;
  } else if (digits.startsWith('90') && !/^90[2-58]\d{9}$/.test(digits)) {
    return null;
  }

  const result = `+${digits}`;
  return e164Pattern.test(result) ? result : null;
}

// +905321234567 → 0532 123 45 67; other countries keep the E.164 form
export function formatPhone(e164: string): string {
  const match = /^\+90(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(e164);
  return match ? `0${match[1]} ${match[2]} ${match[3]} ${match[4]}` : e164;
}
