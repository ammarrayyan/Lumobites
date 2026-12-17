import { test, expect } from '@playwright/test';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

test.describe('Push & Cron Endpoint Security', () => {
  const adminKey = process.env.ADMIN_API_KEY;

  test('test-push, test-push-direct, test-push-simple, and push/send reject unauthenticated requests with 401', async ({
    request,
  }) => {
    const endpoints = [
      { method: 'GET' as const, url: '/api/test-push?email=nobody@example.com' },
      { method: 'GET' as const, url: '/api/test-push' },
      { method: 'GET' as const, url: '/api/test-push-direct?email=nobody@example.com' },
      { method: 'GET' as const, url: '/api/test-push-simple?token=fake-token' },
      {
        method: 'POST' as const,
        url: '/api/push/send',
        data: { email: 'nobody@example.com', title: 'Test', body: 'Test' },
      },
    ];

    for (const ep of endpoints) {
      const res =
        ep.method === 'GET'
          ? await request.get(ep.url)
          : await request.post(ep.url, { data: ep.data });
      expect(res.status(), `${ep.method} ${ep.url} without key`).toBe(401);

      const badRes =
        ep.method === 'GET'
          ? await request.get(ep.url, { headers: { 'x-admin-key': 'wrong-key' } })
          : await request.post(ep.url, {
              headers: { 'x-admin-key': 'wrong-key' },
              data: ep.data,
            });
      expect(badRes.status(), `${ep.method} ${ep.url} with wrong key`).toBe(401);
    }
  });

  test('admin-authenticated requests pass auth gate and require explicit target parameter (no hardcoded email)', async ({
    request,
  }) => {
    test.skip(!adminKey, 'ADMIN_API_KEY not configured in local env');

    const headers = { 'x-admin-key': adminKey! };

    // Missing email on test-push must return 400 (proving hardcoded fallback email was removed)
    const testPushRes = await request.get('/api/test-push', { headers });
    expect(testPushRes.status()).toBe(400);
    expect(await testPushRes.json()).toEqual({ error: 'email required' });

    const directRes = await request.get('/api/test-push-direct', { headers });
    expect(directRes.status()).toBe(400);
    expect(await directRes.json()).toEqual({ error: 'email required' });

    const simpleRes = await request.get('/api/test-push-simple', { headers });
    expect(simpleRes.status()).toBe(400);
    expect(await simpleRes.json()).toEqual({ error: 'token required' });

    const sendRes = await request.post('/api/push/send', { headers, data: {} });
    expect(sendRes.status()).toBe(400);
  });

  test('push/debug accepts valid small payloads and rejects oversized or invalid bodies', async ({
    request,
  }) => {
    const okRes = await request.post('/api/push/debug', {
      data: {
        step: 'permission_granted',
        receive: 'granted',
        platform: 'ios',
        isCapacitor: true,
        timestamp: '2026-12-17T00:00:00.000Z',
      },
    });
    expect(okRes.status()).toBe(200);
    expect(await okRes.json()).toEqual({ ok: true });

    const largeRes = await request.post('/api/push/debug', {
      data: { step: 'overflow', extra: 'x'.repeat(2500) },
    });
    expect(largeRes.status()).toBe(413);

    const nonObjRes = await request.post('/api/push/debug', {
      headers: { 'Content-Type': 'application/json' },
      data: '"not-an-object"',
    });
    expect(nonObjRes.status()).toBe(400);
  });

  test('cron/partner-billing rejects missing or invalid CRON_SECRET with 401', async ({
    request,
  }) => {
    const noAuth = await request.get('/api/cron/partner-billing');
    expect(noAuth.status()).toBe(401);

    const badAuth = await request.get('/api/cron/partner-billing', {
      headers: { authorization: 'Bearer wrong-cron-secret' },
    });
    expect(badAuth.status()).toBe(401);
  });
});
