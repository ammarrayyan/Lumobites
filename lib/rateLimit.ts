import type { NextRequest } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';

const MEMORY_WINDOW_BUCKETS = new Map<string, number[]>();
const DEFAULT_WINDOW_MS = 60 * 60 * 1000; // 1 hour

/**
 * Extracts best-effort client IP from standard proxy headers without failing on local dev requests.
 */
export function getClientIp(request: NextRequest | Request): string {
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);
  return 'unknown';
}

function hitMemoryBucket(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const cutoff = now - windowMs;
  const timestamps = (MEMORY_WINDOW_BUCKETS.get(key) || []).filter((t) => t > cutoff);
  if (timestamps.length >= maxRequests) {
    MEMORY_WINDOW_BUCKETS.set(key, timestamps);
    return false;
  }
  timestamps.push(now);
  MEMORY_WINDOW_BUCKETS.set(key, timestamps);
  return true;
}

export interface OtpRateLimitOptions {
  request: NextRequest | Request;
  routeKey: string;
  email?: string | null;
  maxPerEmail?: number;
  maxPerIp?: number;
  windowMs?: number;
  recordAttempt?: boolean;
}

/**
 * Enforces both per-email and per-IP sliding-window rate limits backed by in-memory buckets
 * and the persistent `otp_requests_log` table.
 */
export async function checkAndRecordOtpRateLimit({
  request,
  routeKey,
  email,
  maxPerEmail = 10,
  maxPerIp = 20,
  windowMs = DEFAULT_WINDOW_MS,
  recordAttempt = true,
}: OtpRateLimitOptions): Promise<{ allowed: boolean; reason?: 'email' | 'ip' }> {
  const cleanEmail = email ? email.toLowerCase().trim() : '';
  const ip = getClientIp(request);
  const windowStartIso = new Date(Date.now() - windowMs).toISOString();
  const ipKey = ip !== 'unknown' ? `ip:${routeKey}:${ip}` : '';

  // 1. Check email quota (memory + Supabase otp_requests_log)
  if (cleanEmail) {
    if (!hitMemoryBucket(`email:${routeKey}:${cleanEmail}`, maxPerEmail, windowMs)) {
      return { allowed: false, reason: 'email' };
    }
    try {
      const { count } = await supabaseAdmin
        .from('otp_requests_log')
        .select('*', { count: 'exact', head: true })
        .eq('email', cleanEmail)
        .gte('created_at', windowStartIso);
      if (count !== null && count >= maxPerEmail) {
        return { allowed: false, reason: 'email' };
      }
    } catch {
      // Memory bucket already enforced if Supabase is transiently unavailable
    }
  }

  // 2. Check IP quota (memory + Supabase otp_requests_log)
  if (ipKey) {
    if (!hitMemoryBucket(ipKey, maxPerIp, windowMs)) {
      return { allowed: false, reason: 'ip' };
    }
    try {
      const { count } = await supabaseAdmin
        .from('otp_requests_log')
        .select('*', { count: 'exact', head: true })
        .eq('email', ipKey)
        .gte('created_at', windowStartIso);
      if (count !== null && count >= maxPerIp) {
        return { allowed: false, reason: 'ip' };
      }
    } catch {
      // Memory bucket already enforced
    }
  }

  if (recordAttempt) {
    try {
      const rows: Array<{ email: string }> = [];
      if (cleanEmail) rows.push({ email: cleanEmail });
      if (ipKey) rows.push({ email: ipKey });
      if (rows.length > 0) {
        await supabaseAdmin.from('otp_requests_log').insert(rows);
      }
    } catch {
      // Do not fail OTP send strictly on log insert failure after passing limit checks
    }
  }

  return { allowed: true };
}
