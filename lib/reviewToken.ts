import crypto from 'crypto';

function getReviewSigningSecret(): string {
  return (
    process.env.ACCOUNT_SESSION_SECRET ||
    process.env.CRON_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'lumo-dev-review-secret'
  );
}

/**
 * Create an HMAC-signed token authorizing one reviewer email for one sitterId.
 */
export function signReviewToken(sitterId: string, ownerEmail: string): string {
  const cleanEmail = ownerEmail.toLowerCase().trim();
  const payload = Buffer.from(
    JSON.stringify({ s: String(sitterId), e: cleanEmail }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getReviewSigningSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

/**
 * Verify a signed review token for the given sitterId and return the normalized email.
 */
export function verifyReviewToken(token: string, sitterId: string): string | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;
    const expected = crypto
      .createHmac('sha256', getReviewSigningSecret())
      .update(payload)
      .digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      s?: string;
      e?: string;
    };
    if (!parsed.s || !parsed.e || String(parsed.s) !== String(sitterId)) {
      return null;
    }
    return parsed.e.toLowerCase().trim();
  } catch {
    return null;
  }
}
