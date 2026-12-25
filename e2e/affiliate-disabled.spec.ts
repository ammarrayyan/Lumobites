import { test, expect } from '@playwright/test';

test.describe('Referral Affiliate Program Disabled', () => {
  test('/affiliate and /affiliate/dashboard redirect home, ?ref= sets no cookie, and affiliate APIs return 410', async ({
    page,
    request,
    context,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lumo_terms_accepted', 'true');
    });

    await page.goto('/affiliate');
    await expect(page).toHaveURL(/\/$/);

    await page.goto('/affiliate/dashboard');
    await expect(page).toHaveURL(/\/$/);

    await page.goto('/?ref=TESTCODE123');
    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === 'lumobites_ref')).toBeUndefined();

    const signupRes = await request.post('/api/affiliate/signup', { data: {} });
    expect(signupRes.status()).toBe(410);

    const sendCodeRes = await request.post('/api/affiliate/send-code', { data: {} });
    expect(sendCodeRes.status()).toBe(410);

    const verifyCodeRes = await request.post('/api/affiliate/verify-code', { data: {} });
    expect(verifyCodeRes.status()).toBe(410);

    const statsRes = await request.post('/api/affiliate/stats', { data: {} });
    expect(statsRes.status()).toBe(410);

    const adminGetRes = await request.get('/api/admin/affiliates');
    expect(adminGetRes.status()).toBe(410);

    const adminPostRes = await request.post('/api/admin/affiliates', { data: {} });
    expect(adminPostRes.status()).toBe(410);
  });
});
