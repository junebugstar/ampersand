/**
 * Safely parse a user-supplied Unicode hex identifier (with or without leading "U+" or "0x")
 * into a printable symbol character. Rejects control characters, surrogates, and out-of-range values.
 */
export function normalizeUnicodeHex(raw: string): string {
  return raw
    .trim()
    .replace(/^(u\+|0x)/i, '')
    .replace(/[^0-9a-fA-F]/g, '')
    .toUpperCase()
    .slice(0, 6);
}

export function resolveUnicodeBullet(rawHex: string): string | null {
  const cleaned = normalizeUnicodeHex(rawHex);
  if (!cleaned) return null;
  const codePoint = parseInt(cleaned, 16);
  if (Number.isNaN(codePoint)) return null;
  // Reject non-printable control chars, surrogates, and invalid code points
  if (codePoint < 0x0021 || codePoint > 0x10ffff) return null;
  if (codePoint >= 0x007f && codePoint <= 0x009f) return null;
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return null;
  try {
    return String.fromCodePoint(codePoint);
  } catch {
    return null;
  }
}

export function isValidUnicodeHexInput(raw: string): boolean {
  const trimmed = raw.trim().replace(/^(u\+|0x)/i, '');
  if (!trimmed) return true; // empty means fallback to circle
  if (!/^[0-9a-fA-F]{1,6}$/.test(trimmed)) return false;
  return resolveUnicodeBullet(trimmed) !== null;
}
