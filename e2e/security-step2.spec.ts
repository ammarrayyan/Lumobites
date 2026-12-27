import { test, expect } from '@playwright/test';
import { TEST_USER_EMAIL, createTestSessionToken } from './helpers/auth';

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
    const seed = ts ^ Math.floor(Math.random() * 0xffffff);
    const uniqueIp = (offset: number) =>
      `10.${((seed + offset) >> 16) & 255}.${((seed + offset) >> 8) & 255}.${((seed + offset) & 254) || 1}`;
    const phoneTestEmail = `phone-rl-${ts}-${seed}@example.com`;
    const phoneToken = createTestSessionToken(phoneTestEmail);
    const phoneTestIp = uniqueIp(1);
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
    const stripeEmail = `stripe-rl-${ts}-${seed}@example.com`;
    const stripeIp = uniqueIp(17);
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
    const petsittingIp = uniqueIp(33);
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

  test('Commit B: messages, requests, recall-subscribe, reviews POST, and stripe/status enforce verified session while accept/decline remain token-based', async ({
    request,
  }) => {
    const userToken = createTestSessionToken(TEST_USER_EMAIL);
    const otherToken = createTestSessionToken('other-user@example.com');

    // 1. Messages routes reject unauthenticated (401) and spoofed sender/mailbox (403)
    expect((await request.get('/api/petsitting/messages?booking_id=fake-id')).status()).toBe(401);
    expect(
      (
        await request.post('/api/petsitting/messages', {
          data: { booking_id: 'fake-id', sender_email: 'spoof@example.com', message: 'hi' },
        })
      ).status()
    ).toBe(401);
    expect(
      (
        await request.post('/api/petsitting/messages', {
          headers: { 'x-account-session': userToken },
          data: { booking_id: 'fake-id', sender_email: 'spoof@example.com', message: 'hi' },
        })
      ).status()
    ).toBe(403);

    expect((await request.get('/api/lost-pets/messages?lost_pet_id=00000000-0000-0000-0000-000000000000')).status()).toBe(401);
    expect(
      (
        await request.post('/api/lost-pets/messages', {
          headers: { 'x-account-session': userToken },
          data: { lost_pet_id: '00000000-0000-0000-0000-000000000000', sender_email: 'spoof@example.com', message: 'hi' },
        })
      ).status()
    ).toBe(403);

    expect((await request.get('/api/adoption/messages?shelter_email=shelter@example.com')).status()).toBe(401);
    expect(
      (
        await request.get('/api/adoption/messages?shelter_email=shelter@example.com', {
          headers: { 'x-account-session': otherToken },
        })
      ).status()
    ).toBe(403);
    expect(
      (
        await request.post('/api/adoption/messages', {
          headers: { 'x-account-session': userToken },
          data: { pet_id: 'pet-1', sender_email: 'spoof@example.com', message: 'hi' },
        })
      ).status()
    ).toBe(403);

    // 2. Petsitting booking routes enforce session (POST/GET request, cancel, confirm-completed)
    expect(
      (
        await request.post('/api/petsitting/request', {
          data: { sitter_id: 's1', owner_email: 'spoof@example.com', pet_name: 'Rex', pet_type: 'dog', dates: 'Dec 30' },
        })
      ).status()
    ).toBe(401);
    expect(
      (
        await request.post('/api/petsitting/request', {
          headers: { 'x-account-session': userToken },
          data: { sitter_id: 's1', owner_email: 'spoof@example.com', pet_name: 'Rex', pet_type: 'dog', dates: 'Dec 30' },
        })
      ).status()
    ).toBe(403);
    expect((await request.get('/api/petsitting/request?id=nonexistent')).status()).toBe(401);
    expect((await request.post('/api/petsitting/request/cancel', { data: { id: 'x', by: 'owner' } })).status()).toBe(401);
    expect((await request.post('/api/petsitting/request/confirm-completed', { data: { id: 'x' } })).status()).toBe(401);

    // Token-based email accept/decline links do NOT require a login cookie (reject invalid token/params, not 401)
    const acceptRes = await request.get('/api/petsitting/request/accept?id=00000000-0000-0000-0000-000000000000&token=bad');
    expect([403, 404]).toContain(acceptRes.status());
    const declineRes = await request.get('/api/petsitting/request/decline?id=00000000-0000-0000-0000-000000000000&token=bad');
    expect([403, 404]).toContain(declineRes.status());

    // 3. recall-subscribe enforces session & matching email
    expect(
      (await request.post('/api/recall-subscribe', { data: { email: TEST_USER_EMAIL, pet_type: 'dog' } })).status()
    ).toBe(401);
    expect(
      (
        await request.post('/api/recall-subscribe', {
          headers: { 'x-account-session': otherToken },
          data: { email: TEST_USER_EMAIL, pet_type: 'dog' },
        })
      ).status()
    ).toBe(403);

    // 4. petsitting/reviews POST enforces session; GET remains readable
    expect(
      (
        await request.post('/api/petsitting/reviews', {
          data: {
            sitter_id: 's1',
            rating: 5,
            review_text: 'Great sitter who took amazing care of my dog!',
            owner_name: 'Alex',
            owner_email: 'spoof@example.com',
          },
        })
      ).status()
    ).toBe(401);
    expect(
      (
        await request.post('/api/petsitting/reviews', {
          headers: { 'x-account-session': userToken },
          data: {
            sitter_id: 's1',
            rating: 5,
            review_text: 'Great sitter who took amazing care of my dog!',
            owner_name: 'Alex',
            owner_email: 'spoof@example.com',
          },
        })
      ).status()
    ).toBe(403);

    // 5. /api/stripe/status stops leaking isPro or phone_verified without matching verified session
    const statusUnauthGet = await request.get(`/api/stripe/status?email=${encodeURIComponent(TEST_USER_EMAIL)}`);
    expect(statusUnauthGet.status()).toBe(401);
    const statusUnauthBody = await statusUnauthGet.json();
    expect(statusUnauthBody.isPro).toBe(false);
    expect(statusUnauthBody.phone_verified).toBe(false);

    const statusWrongUser = await request.post('/api/stripe/status', {
      headers: { 'x-account-session': otherToken },
      data: { email: TEST_USER_EMAIL },
    });
    expect(statusWrongUser.status()).toBe(403);
    const statusWrongBody = await statusWrongUser.json();
    expect(statusWrongBody.isPro).toBe(false);
    expect(statusWrongBody.phone_verified).toBe(false);

    const statusSelf = await request.post('/api/stripe/status', {
      headers: { 'x-account-session': userToken },
      data: { email: TEST_USER_EMAIL },
    });
    expect(statusSelf.status()).toBe(200);
  });
});
