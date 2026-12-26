import { test, expect } from '@playwright/test';
import { createTestSessionToken } from './helpers/auth';

test.describe('Security Step 2', () => {
  test('Commit A: phone send-code & verify-code require verified session; phone send-code & stripe/petsitting send-code enforce rate limits; verify-phone fails closed; safe security headers set', async ({
    request,
  }) => {
    // 1. Safe HTTP security headers (no CSP, no X-Frame-Options)
    const homeRes = await request.get('/');
    expect(homeRes.ok()).toBe(true);
    const headers = homeRes.headers();
    expect(headers['strict-transport-security']).toContain('max-age=31536000');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['permissions-policy']).toBe('camera=(self), geolocation=(self), microphone=()');
    expect(headers['x-frame-options']).toBeUndefined();
    expect(headers['content-security-policy']).toBeUndefined();

    // 2. /api/phone/send-code & /api/phone/verify-code reject unauthenticated requests with 401
    const unauthSendPhone = await request.post('/api/phone/send-code', {
      data: { phone: '+15025550100' },
    });
    expect(unauthSendPhone.status()).toBe(401);

    const unauthVerifyPhone = await request.post('/api/phone/verify-code', {
      data: { phone: '+15025550100', code: '123456', email: 'victim@example.com' },
    });
    expect(unauthVerifyPhone.status()).toBe(401);

    // 3. /api/stripe/verify-phone fails closed (must NEVER return 200 without valid Firebase Admin verification)
    const verifyPhoneFailClosed = await request.post('/api/stripe/verify-phone', {
      data: { email: 'victim@example.com', phone: '+15025550100' },
    });
    expect(verifyPhoneFailClosed.status()).toBeGreaterThanOrEqual(400);
    expect([400, 401, 503]).toContain(verifyPhoneFailClosed.status());

    // 4. Per-email rate limit on authenticated /api/phone/send-code (max 5/hr)
    const ts = Date.now();
    const phoneTestEmail = `phone-rl-${ts}@example.com`;
    const phoneToken = createTestSessionToken(phoneTestEmail);
    const phoneTestIp = `198.51.100.${(ts % 200) + 1}`;
    for (let i = 0; i < 5; i++) {
      const r = await request.post('/api/phone/send-code', {
        headers: { 'x-account-session': phoneToken, 'x-forwarded-for': phoneTestIp },
        data: { phone: '+15025550100' },
      });
      expect(r.status()).not.toBe(429);
    }
    const phoneRateLimited = await request.post('/api/phone/send-code', {
      headers: { 'x-account-session': phoneToken, 'x-forwarded-for': phoneTestIp },
      data: { phone: '+15025550100' },
    });
    expect(phoneRateLimited.status()).toBe(429);

    // 5. Per-email rate limit on /api/stripe/send-code (max 10/hr)
    const stripeEmail = `stripe-rl-${ts}@example.com`;
    const stripeIp = `198.51.100.${((ts + 17) % 200) + 1}`;
    for (let i = 0; i < 10; i++) {
      const r = await request.post('/api/stripe/send-code', {
        headers: { 'x-forwarded-for': stripeIp },
        data: { email: stripeEmail },
      });
      expect(r.status()).not.toBe(429);
    }
    const stripeRateLimited = await request.post('/api/stripe/send-code', {
      headers: { 'x-forwarded-for': stripeIp },
      data: { email: stripeEmail },
    });
    expect(stripeRateLimited.status()).toBe(429);

    // 6. Per-IP rate limit on /api/petsitting/auth/send-code (max 20/hr across distinct emails)
    const petsittingIp = `198.51.100.${((ts + 33) % 200) + 1}`;
    for (let i = 0; i < 20; i++) {
      const r = await request.post('/api/petsitting/auth/send-code', {
        headers: { 'x-forwarded-for': petsittingIp },
        data: { email: `ps-ip-${ts}-${i}@example.com`, type: 'owner' },
      });
      expect(r.status()).not.toBe(429);
    }
    const petsittingIpLimited = await request.post('/api/petsitting/auth/send-code', {
      headers: { 'x-forwarded-for': petsittingIp },
      data: { email: `ps-ip-${ts}-21@example.com`, type: 'owner' },
    });
    expect(petsittingIpLimited.status()).toBe(429);
  });
});
