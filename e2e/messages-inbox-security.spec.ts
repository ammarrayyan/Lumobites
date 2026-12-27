import { test, expect } from '@playwright/test';
import { createTestSessionToken } from './helpers/auth';
import { openParticipantToken, sealParticipantToken } from '../lib/inboxThreads';

test.describe('Commit 4: Two-account security isolation for /api/messages/inbox and legacy redirects', () => {
  test('sealed participant tokens reject cross-account use and tampering', () => {
    const accountA = 'account-a@example.com';
    const accountB = 'account-b@example.com';
    const counterpart = 'sitter-x@example.com';

    const tokenForA = sealParticipantToken(accountA, counterpart);
    expect(openParticipantToken(accountA, tokenForA)).toBe(counterpart);
    expect(openParticipantToken(accountB, tokenForA)).toBeNull();
    const tampered = `${tokenForA.slice(0, -4)}${tokenForA.endsWith('AAAA') ? 'BBBB' : 'AAAA'}`;
    expect(openParticipantToken(accountA, tampered)).toBeNull();
  });

  test('Account B cannot read or post to Account A threads via /api/messages/inbox with pt, tampered token, or guessed ID', async ({
    request,
  }) => {
    const accountA = 'sec-a-isolation@example.com';
    const accountB = 'sec-b-isolation@example.com';
    const tokenB = createTestSessionToken(accountB);
    const tokenAForCounterpart = sealParticipantToken(accountA, 'counterpart-only@example.com');

    const headersB = { 'x-account-session': tokenB };

    // 1. Account A's pt token is rejected with 403 for Account B
    const resSitterPt = await request.get(
      `/api/messages/inbox?type=sitter&id=00000000-0000-0000-0000-000000000001&pt=${encodeURIComponent(tokenAForCounterpart)}`,
      { headers: headersB }
    );
    expect(resSitterPt.status()).toBe(403);

    // 2. Tampered pt token is rejected with 403
    const resLost = await request.get(
      `/api/messages/inbox?type=lost&id=00000000-0000-0000-0000-000000000002&pt=${encodeURIComponent(`${tokenAForCounterpart.slice(0, -4)}AAAA`)}`,
      { headers: headersB }
    );
    expect(resLost.status()).toBe(403);

    // 3. Guessed IDs without pt reject with 403 or return zero threads/messages
    for (const url of [
      '/api/messages/inbox?type=sitter&id=00000000-0000-0000-0000-000000000001',
      '/api/messages/inbox?type=adoption&id=00000000-0000-0000-0000-000000000003',
      '/api/messages/inbox?type=lost&id=00000000-0000-0000-0000-000000000002',
    ]) {
      const res = await request.get(url, { headers: headersB });
      expect([200, 403]).toContain(res.status());
      if (res.status() === 200) {
        const body = await res.json();
        expect(body.threads).toEqual([]);
        expect(body.activeThread).toBeNull();
        expect(body.messages).toEqual([]);
      }
    }

    // 4. Account B attempting to POST a reply to a guessed sitter booking or tampered pt fails closed
    const postAttempt = await request.post('/api/messages/inbox', {
      headers: headersB,
      data: {
        type: 'sitter',
        targetId: '00000000-0000-0000-0000-000000000001',
        participantToken: tokenAForCounterpart,
        message: 'Unauthorized cross-account probe',
      },
    });
    expect(postAttempt.ok()).toBe(false);
    expect([400, 403, 404]).toContain(postAttempt.status());
  });

  test('UI: legacy chat redirects while signed in as Account B never leak Account A threads or emails', async ({
    page,
  }) => {
    const accountB = 'sec-b-ui@example.com';

    await page.addInitScript((email) => {
      localStorage.setItem('lumo_terms_accepted', 'true');
      localStorage.setItem('lumo_pro_email', email);
      localStorage.setItem('lumo_session_token', 'mock-b-token');
    }, accountB);

    await page.route('**/api/account/session**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ signedIn: true, email: accountB, isSitter: false, sitterId: null }),
      });
    });

    await page.route('**/api/notifications**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ notifications: [] }),
      });
    });

    // Server returns empty inbox for Account B even when URL probes Account A's guessed IDs / emails
    await page.route('**/api/messages/inbox**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          threads: [],
          activeThread: null,
          messages: [],
          counts: {
            totalUnread: 0,
            chatUnread: 0,
            sitterUnread: 0,
            adoptionUnread: 0,
            lostUnread: 0,
            alertUnread: 0,
            totalThreads: 0,
          },
        }),
      });
    });

    await page.goto('/petsitting/messages/guessed-account-a-booking');
    await expect(page).toHaveURL(/\/messages\?type=sitter&id=guessed-account-a-booking/);
    await expect(page.getByText('No conversations yet')).toBeVisible();

    await page.goto('/adoption/messages/guessed-account-a-pet?adopter=accountA%40secret.com');
    await expect(page).toHaveURL(/\/messages\?type=adoption&id=guessed-account-a-pet/);
    await expect(page.getByText('No conversations yet')).toBeVisible();

    await page.goto('/lost-pets/guessed-account-a-lost?chat=1&participant=accountA%40secret.com');
    await expect(page).toHaveURL(/\/messages\?type=lost&id=guessed-account-a-lost/);
    await expect(page.getByText('No conversations yet')).toBeVisible();
    const inboxText = (
      await page.locator('[data-testid="inbox-thread-list"], [data-testid="inbox-conversation-pane"]').allInnerTexts()
    ).join(' ');
    expect(inboxText).not.toMatch(/accountA@secret\.com/i);
  });
});
