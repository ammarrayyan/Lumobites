import { test, expect } from '@playwright/test';
import { bypassTerms, injectAuthSession, TEST_USER_EMAIL } from './helpers/auth';
import {
  openParticipantToken,
  safeInboxDisplayName,
  sealParticipantToken,
} from '../lib/inboxThreads';

const ARTIFACT_DIR =
  'C:/Users/user/.gemini/antigravity/brain/0fcaf360-97f8-4450-b67d-9da3bcc2b7aa';

test.describe('Commit 3: Unified Private Messages Inbox (/messages)', () => {
  test('sealed participant tokens bind strictly to viewer and never leak email/phone in display helpers', async () => {
    const token = sealParticipantToken('alice@example.com', 'bob@example.com');
    expect(token).toBeTruthy();
    expect(token).not.toContain('bob@example.com');
    expect(openParticipantToken('alice@example.com', token)).toBe('bob@example.com');
    // Different signed-in user cannot unseal Alice's participant token
    expect(openParticipantToken('eve@example.com', token)).toBeNull();
    // Emails and phone numbers are masked from display names
    expect(safeInboxDisplayName('bob@example.com', 'Pet Owner')).toBe('Pet Owner');
    expect(safeInboxDisplayName('502-555-1234', 'Neighbor')).toBe('Neighbor');
    expect(safeInboxDisplayName('Sarah Connor', 'Pet Owner')).toBe('Sarah C.');
  });

  test('/api/messages/inbox enforces 401 when unauthenticated', async ({ request }) => {
    const getRes = await request.get('/api/messages/inbox');
    expect(getRes.status()).toBe(401);

    const postRes = await request.post('/api/messages/inbox', {
      data: { type: 'sitter', targetId: 'bk-1', message: 'hi' },
    });
    expect(postRes.status()).toBe(401);
  });

  test('top bell opens /messages, shows grouped threads + unread badges, masks all emails/phones, sends reply, and redirects old links cleanly', async ({
    page,
  }) => {
    await bypassTerms(page);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const threads = [
      {
        threadKey: 'sitter:bk-1:tok1',
        type: 'sitter',
        targetId: 'bk-1',
        title: 'Jordan T. • Barnaby',
        subtitle: 'BK-101 • Jan 12 → Jan 14',
        counterpartName: 'Jordan T.',
        photoUrl: '',
        lastMessage: 'Looking forward to meeting Barnaby!',
        lastMessageAt: '2026-12-26T16:30:00.000Z',
        unreadCount: 1,
        status: 'accepted',
        canReply: true,
        contextHref: '/petsitting?tab=owner&booking=bk-1',
        participantToken: 'tok-sitter-1',
      },
      {
        threadKey: 'adoption:pet-1:tok2',
        type: 'adoption',
        targetId: 'pet-1',
        title: 'Maple • Riverfront Rescue',
        subtitle: 'Adoption Inquiry • dog',
        counterpartName: 'Riverfront Rescue',
        photoUrl: '',
        lastMessage: 'Maple loves fenced yards and squeaky toys.',
        lastMessageAt: '2026-12-26T16:15:00.000Z',
        unreadCount: 1,
        status: 'available',
        canReply: true,
        contextHref: '/adoption?pet=pet-1',
        participantToken: 'tok-adopt-1',
      },
      {
        threadKey: 'lost:lost-1:tok3',
        type: 'lost',
        targetId: 'lost-1',
        title: 'Charlie • Finder',
        subtitle: 'Found cat • Louisville, KY',
        counterpartName: 'Finder',
        photoUrl: '',
        lastMessage: 'Seen near Bardstown Rd around noon.',
        lastMessageAt: '2026-12-26T15:50:00.000Z',
        unreadCount: 1,
        status: 'active',
        canReply: true,
        contextHref: '/lost-pets/lost-1',
        participantToken: 'tok-lost-1',
      },
    ];

    const messageMap: Record<
      string,
      Array<{ id: string; isMine: boolean; senderLabel: string; message: string; read: boolean; createdAt: string }>
    > = {
      'sitter:bk-1': [
        {
          id: 'm1',
          isMine: false,
          senderLabel: 'Jordan T.',
          message: 'Looking forward to meeting Barnaby!',
          read: false,
          createdAt: '2026-12-26T16:30:00.000Z',
        },
      ],
      'adoption:pet-1': [
        {
          id: 'm2',
          isMine: false,
          senderLabel: 'Riverfront Rescue',
          message: 'Maple loves fenced yards and squeaky toys.',
          read: false,
          createdAt: '2026-12-26T16:15:00.000Z',
        },
      ],
      'lost:lost-1': [
        {
          id: 'm3',
          isMine: false,
          senderLabel: 'Finder',
          message: 'Seen near Bardstown Rd around noon.',
          read: false,
          createdAt: '2026-12-26T15:50:00.000Z',
        },
      ],
    };

    const computeCounts = () => {
      const sitterUnread = threads.filter((t) => t.type === 'sitter').reduce((a, b) => a + b.unreadCount, 0);
      const adoptionUnread = threads.filter((t) => t.type === 'adoption').reduce((a, b) => a + b.unreadCount, 0);
      const lostUnread = threads.filter((t) => t.type === 'lost').reduce((a, b) => a + b.unreadCount, 0);
      const chatUnread = sitterUnread + adoptionUnread + lostUnread;
      return {
        totalUnread: chatUnread,
        chatUnread,
        sitterUnread,
        adoptionUnread,
        lostUnread,
        alertUnread: 0,
        totalThreads: threads.length,
      };
    };

    await page.route('**/api/account/session', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ signedIn: true, email: TEST_USER_EMAIL, isSitter: false, sitterId: null }),
      });
    });

    await page.route('**/api/notifications**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ notifications: [] }),
      });
    });

    await page.route('**/api/messages/inbox**', async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON() as { type: 'sitter' | 'adoption' | 'lost'; targetId: string; message: string };
        const key = `${body.type}:${body.targetId}`;
        const created = {
          id: `msg-${Date.now()}`,
          isMine: true,
          senderLabel: 'You',
          message: body.message,
          read: false,
          createdAt: '2026-12-26T17:00:00.000Z',
        };
        messageMap[key] = [...(messageMap[key] || []), created];
        const t = threads.find((item) => item.type === body.type && item.targetId === body.targetId);
        if (t) {
          t.lastMessage = body.message;
          t.lastMessageAt = created.createdAt;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ message: created }),
        });
        return;
      }

      if (url.searchParams.get('summary') === '1') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ counts: computeCounts() }),
        });
        return;
      }

      const tType = url.searchParams.get('type');
      const tId = url.searchParams.get('id');
      let activeThread = null;
      let activeMessages: Array<Record<string, unknown>> = [];

      if (tType && tId) {
        activeThread = threads.find((t) => t.type === tType && t.targetId === tId) || null;
        if (activeThread) {
          activeThread.unreadCount = 0;
          activeMessages = messageMap[`${tType}:${tId}`] || [];
        }
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          threads,
          activeThread,
          messages: activeMessages,
          counts: computeCounts(),
        }),
      });
    });

    await injectAuthSession(page, TEST_USER_EMAIL);

    // 1. Top bell shows unread badge 3 and opens /messages
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    const desktopBell = page.locator('[data-testid="navbar-messages-bell"]:visible').first();
    await expect(desktopBell).toBeVisible();
    await expect(desktopBell.locator('[data-testid="navbar-bell-unread-badge"]')).toContainText('3');
    await page.screenshot({ path: `${ARTIFACT_DIR}/home_desktop_after_1440x900.png` });
    await desktopBell.click();
    await expect(page).toHaveURL(/\/messages/);

    // 2. Verify all 3 thread groups & open sitter thread -> reply -> unread drops & zero PII shown
    await expect(page.getByTestId('inbox-group-sitter')).toContainText('1');
    await expect(page.getByTestId('inbox-group-adoption')).toContainText('1');
    await expect(page.getByTestId('inbox-group-lost')).toContainText('1');

    const pane = page.getByTestId('inbox-conversation-pane');
    await page.getByTestId('inbox-thread-sitter-bk-1').click();
    await expect(pane.getByText('Looking forward to meeting Barnaby!')).toBeVisible();
    await page.getByTestId('inbox-reply-input').fill('See you Saturday at 10am!');
    await page.getByTestId('inbox-send-btn').click();
    await expect(pane.getByText('See you Saturday at 10am!')).toBeVisible();

    const desktopText = await page.locator('main, [data-testid="inbox-conversation-pane"], [data-testid="inbox-thread-list"]').allInnerTexts();
    expect(desktopText.join(' ')).not.toMatch(/secret|555-\d{4}|@/);

    await page.waitForTimeout(200);
    await page.screenshot({ path: `${ARTIFACT_DIR}/messages_inbox_after_1440x900.png` });

    // 3. Phone 390x844 view + back to list + thread switch + screenshot
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Back to messages list' }).click();
    await page.getByTestId('inbox-thread-adoption-pet-1').click();
    await expect(pane.getByText('Maple loves fenced yards and squeaky toys.')).toBeVisible();
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${ARTIFACT_DIR}/messages_inbox_after_390x844.png` });

    // 4. All legacy deep links redirect into unified /messages without errors
    await page.goto('/notifications');
    await expect(page).toHaveURL(/\/messages/);

    await page.goto('/petsitting/messages/bk-1');
    await expect(page).toHaveURL(/\/messages\?type=sitter&id=bk-1/);
    await expect(pane.getByText('Looking forward to meeting Barnaby!')).toBeVisible();

    await page.goto('/adoption/messages/pet-1?adopter=adopter%40example.com');
    await expect(page).toHaveURL(/\/messages\?type=adoption&id=pet-1/);

    await page.goto('/lost-pets/lost-1?chat=1&participant=finder%40example.com');
    await expect(page).toHaveURL(/\/messages\?type=lost&id=lost-1/);
    await expect(pane.getByText('Seen near Bardstown Rd around noon.')).toBeVisible();

    // Ensure no raw email leaked into final URL after replacement
    expect(page.url()).not.toContain('finder%40example.com');

    expect(pageErrors).toEqual([]);
  });
});
