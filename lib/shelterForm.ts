// Helpers for the shelter sign-up form (website cleanup + logo upload checks).

/** "getpostlift.com" -> "https://getpostlift.com". Returns '' for empty or unusable input. */
export function normalizeWebsite(input: unknown): string {
  if (typeof input !== 'string') return '';
  let v = input.trim();
  if (!v) return '';
  if (/^(javascript|data|file|vbscript):/i.test(v)) return '';
  if (!/^https?:\/\//i.test(v)) v = `https://${v.replace(/^\/+/, '')}`;
  try {
    const u = new URL(v);
    if (!u.hostname.includes('.')) return '';
    return u.toString();
  } catch {
    return '';
  }
}

export const LOGO_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
export const LOGO_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** Parses a data URL logo. Returns null if the type or size is not allowed. */
export function parseLogoDataUrl(url: string): { buffer: Buffer; contentType: string; ext: string } | null {
  const m = url.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const buffer = Buffer.from(m[2], 'base64');
  if (buffer.length === 0 || buffer.length > LOGO_MAX_BYTES) return null;
  return { buffer, contentType: m[1], ext: LOGO_TYPES[m[1]] };
}
