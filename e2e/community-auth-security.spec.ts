// NOTE: Community is hidden for now (see middleware.ts); tests that need the Community page are test.skip.
import { test, expect } from '@playwright/test';
import { createTestSessionToken } from './helpers/auth';

const ARTIFACT_DIR = 'C:/Users/user/.gemini/antigravity/brain/0fcaf360-97f8-4450-b67d-9da3bcc2b7aa';

test.describe('Community & Public Write Routes Security', () => {
  test('signed-out POST to City Board and public write routes returns 401; lost-pets POST stays open with spam/length guards', async ({
    request,
  }) => {
    // 1. All 4 City Board write routes reject signed-out requests with 401
    expect(
      (
        await request.post('/api/city-board/posts', {
          data: { city: 'Louisville, KY', category: 'General', content: 'Hello', device_cookie: 'dev-1' },
        })
      ).status()
    ).toBe(401);

    expect(
      (
        await request.post('/api/city-board/replies', {
          data: { post_id: 'LB-1234', content: 'Reply', device_cookie: 'dev-1', author_email: 'spoof@example.com' },
        })
      ).status()
    ).toBe(401);

    expect(
      (
        await request.post('/api/city-board/helpful', {
          data: { post_id: 'LB-1234', device_cookie: 'dev-1' },
        })
      ).status()
    ).toBe(401);

    expect(
      (
        await request.post('/api/city-board/report', {
          data: { post_id: 'LB-1234', reason: 'Spam', device_cookie: 'dev-1' },
        })
      ).status()
    ).toBe(401);

    // 2. Other anonymous-write routes fixed: lost-pets comments, lost-pets reactions, adoption shelter reviews
    expect(
      (
        await request.post('/api/lost-pets/comments', {
          data: { lost_pet_id: 'pet-1', author_name: 'Guest', comment_text: 'Saw them', author_email: 'spoof@example.com' },
        })
      ).status()
    ).toBe(401);

    expect(
      (
        await request.post('/api/lost-pets/reactions', {
          data: { post_id: 'pet-1', reaction: 'love', device_id: 'dev-1' },
        })
      ).status()
    ).toBe(401);

    expect(
      (
        await request.post('/api/adoption/shelter-reviews', {
          data: { shelter_id: 'sh-1', owner_email: 'spoof@example.com', owner_name: 'Alex', rating: 5, review_text: 'Great' },
        })
      ).status()
    ).toBe(401);

    // 3. Max-length enforcement when signed in (unique user + IP per run so repeated test runs never hit shared rate-limit buckets)
    const runSeed = Date.now() ^ Math.floor(Math.random() * 0xffffff);
    const uniqueIp = `10.${(runSeed >> 16) & 255}.${(runSeed >> 8) & 255}.${(runSeed & 254) || 1}`;
    const token = createTestSessionToken(`community-tester-${runSeed}@example.com`);
    const authHeaders = {
      'x-account-session': token,
      'x-forwarded-for': uniqueIp,
    };

    const tooLongPost = await request.post('/api/city-board/posts', {
      headers: authHeaders,
      data: { city: 'Louisville, KY', category: 'General', content: 'a'.repeat(2005) },
    });
    expect(tooLongPost.status()).toBe(400);

    const tooLongReply = await request.post('/api/city-board/replies', {
      headers: authHeaders,
      data: { post_id: 'LB-1234', content: 'b'.repeat(1005) },
    });
    expect(tooLongReply.status()).toBe(400);

    // 4. Lost/Found report stays open to signed-out users, with spam check (>2 URLs rejected 400, not 401)
    const spamReport = await request.post('/api/lost-pets', {
      headers: { 'x-forwarded-for': uniqueIp },
      data: {
        type: 'lost',
        species: 'dog',
        photo_url: 'https://example.com/dog.jpg',
        description: 'Visit http://a.com https://b.com http://c.com now!',
        city: 'Louisville, KY',
        contact_email: 'owner@example.com',
      },
    });
    expect(spamReport.status()).toBe(400);
  });

  test.skip('UI: signed-out visitors see "Sign in to post" which opens Sign In modal; signed-in user sees "Post Discussion" and posts', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lumo_terms_accepted', 'true');
    });

    await page.route('**/api/city-board/posts**', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            posts: [
              {
                post_id: 'LB-TEST',
                city: 'Louisville, KY',
                category: 'General',
                content: 'Best dog park in the Highlands?',
                created_at: new Date().toISOString(),
                helpful_count: 2,
                reply_count: 0,
                voted_helpful: false,
              },
            ],
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          post: {
            post_id: 'LB-NEW1',
            city: 'Louisville, KY',
            category: 'General',
            content: 'Signed in post works!',
            created_at: new Date().toISOString(),
            helpful_count: 0,
            reply_count: 0,
          },
        }),
      });
    });

    // Signed-out on phone 390x844: reads public feed, sees "Sign in to post"
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/lost-pets');
    await page.getByRole('button', { name: 'I am 18 or older' }).click({ timeout: 4000 }).catch(() => {});
    await expect(page.getByText('Best dog park in the Highlands?')).toBeVisible();
    const signInBtn = page.getByTestId('city-board-signin-to-post-btn');
    await expect(signInBtn).toBeVisible();
    await expect(page.getByTestId('city-board-post-submit-btn')).toHaveCount(0);
    await page.screenshot({ path: `${ARTIFACT_DIR}/community_signedout_390x844.png` });

    // Clicking "Sign in to post" opens the Sign In modal
    await signInBtn.click();
    await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();

    // Desktop 1440x900 signed-out screenshot (close modal first)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    await expect(page.getByTestId('city-board-signin-to-post-btn')).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/community_signedout_1440x900.png` });

    // Signed-in user sees "Post Discussion" and can submit
    await page.route('**/api/account/session**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ signedIn: true, email: 'community-user@example.com', isSitter: false, sitterId: null }),
      });
    });
    await page.addInitScript(() => {
      localStorage.setItem('lumo_pro_email', 'community-user@example.com');
      localStorage.setItem('lumo_session_token', 'mock-session-token');
    });
    await page.reload();
    await expect(page.getByTestId('city-board-post-submit-btn')).toBeVisible();
    await expect(page.getByTestId('city-board-signin-to-post-btn')).toHaveCount(0);
  });
});
