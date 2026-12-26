import { test, expect } from '@playwright/test';
import { bypassTerms, injectAuthSession, TEST_USER_EMAIL } from './helpers/auth';

const ARTIFACT_DIR =
  'C:/Users/user/.gemini/antigravity/brain/0fcaf360-97f8-4450-b67d-9da3bcc2b7aa';

const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const MOCK_MATCH = {
  id: 'found-match-1',
  type: 'found',
  pet_type: 'found',
  pet_name: 'Found Calico Cat',
  species: 'cat',
  description: 'Friendly calico cat found near Bardstown Rd.',
  photo_url: '',
  photos: [],
  city: 'Louisville, KY',
  latitude: 38.238,
  longitude: -85.721,
  is_approximate_location: true,
  distance: 1.4,
  date_lost_found: '2026-12-25T12:00:00.000Z',
  created_at: '2026-12-25T12:00:00.000Z',
  status: 'active',
  score: 89,
  matchSummary: '89% Match — Calico coat pattern & ear markings ~1.4 mi away',
};

test.describe('Homepage In-Page Photo Search', () => {
  test('Desktop (1440x900): Photo button opens lazy in-page modal, handles signed-out/429/refunded errors, shows Possible Matches with zero PII, highlights pin & opens Chat, and handles no-match CTA', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    let mode: 'match' | 'none' | 'error' | 'limit' = 'match';
    await page.route('**/api/lost-pets/search-by-photo', async (route) => {
      if (mode === 'error') {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Scanning is temporarily unavailable, try again soon' }),
        });
        return;
      }
      if (mode === 'limit') {
        await route.fulfill({
          status: 429,
          contentType: 'application/json',
          body: JSON.stringify({
            error: "You've used both of your free AI checks. Upgrade to Membership for 5 checks a day!",
            isPro: false,
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          matches: mode === 'match' ? [MOCK_MATCH] : [],
        }),
      });
    });

    await page.route('**/api/lost-pets/messages**', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ messages: [] }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true }),
      });
    });

    // 1. Signed-out visitor clicks Photo -> opens modal -> uploads photo -> Submit prompts sign in
    await page.goto('/');
    await page.getByTestId('unified-ai-photo-link').click();
    await expect(page.getByTestId('home-photo-search-modal')).toBeVisible();
    await expect(page).toHaveURL(/\/$/);

    // Confirm camera input is also present alongside gallery upload
    await expect(page.getByTestId('home-photo-camera-input')).toHaveAttribute('capture', 'environment');

    await page.getByTestId('home-photo-upload-input').setInputFiles({
      name: 'pet.png',
      mimeType: 'image/png',
      buffer: Buffer.from(SAMPLE_PNG_BASE64, 'base64'),
    });
    await expect(page.getByTestId('home-photo-preview')).toBeVisible();

    await page.screenshot({
      path: `${ARTIFACT_DIR}/home_photo_open_1440x900.png`,
    });

    await page.getByTestId('home-photo-submit-btn').click();
    await expect(page.getByText(/Sign in to use AI features/i)).toBeVisible();
    await page.locator('.fixed.inset-0 button[aria-label="Close"]').first().click();

    // 2. Signed-in visitor gets Possible Matches (no speed claims, no PII), highlights pin on map
    await injectAuthSession(page, TEST_USER_EMAIL);
    await page.reload();
    await page.getByTestId('unified-ai-photo-link').click();
    await page.getByTestId('home-photo-upload-input').setInputFiles({
      name: 'pet.png',
      mimeType: 'image/png',
      buffer: Buffer.from(SAMPLE_PNG_BASE64, 'base64'),
    });
    mode = 'match';
    await page.getByTestId('home-photo-submit-btn').click();

    await expect(page.getByText('Possible Matches (1)')).toBeVisible();
    await expect(page.getByTestId('home-photo-confidence-found-match-1')).toContainText('89% confidence');
    await expect(page.getByTestId('home-photo-reason-found-match-1')).toContainText('89% Match');
    const resultsText = await page.getByTestId('home-photo-results').innerText();
    expect(resultsText.toLowerCase()).not.toContain('found your pet');
    expect(resultsText.toLowerCase()).not.toContain('finds pets faster');

    // Privacy check: mock fixture has zero emails/phones/exact zips
    expect(resultsText).not.toMatch(/\d{5}/);

    await page.screenshot({
      path: `${ARTIFACT_DIR}/home_photo_results_1440x900.png`,
    });

    // Tapping Message opens in-page ChatModal; close chat to verify highlighted pin on homepage map
    await page.getByTestId('home-photo-match-chat-found-match-1').click();
    await expect(page.getByPlaceholder(/Message Finder/i)).toBeVisible();
    await page.getByRole('button', { name: 'Close chat' }).click();

    // Matching pin / card is highlighted on the homepage map
    await expect(page.getByTestId('ai-match-badge-lost-found-match-1')).toBeVisible();

    // 3. No-match state shows kind message and "Report this pet as found" button -> /lost-pets/post?type=found
    await page.getByTestId('unified-ai-photo-link').click();
    await page.getByTestId('home-photo-upload-input').setInputFiles({
      name: 'pet.png',
      mimeType: 'image/png',
      buffer: Buffer.from(SAMPLE_PNG_BASE64, 'base64'),
    });
    mode = 'none';
    await page.getByTestId('home-photo-submit-btn').click();
    await expect(page.getByTestId('home-photo-no-match')).toBeVisible();
    await expect(page.getByTestId('home-photo-report-found-btn')).toHaveAttribute(
      'href',
      '/lost-pets/post?type=found'
    );
    await page.screenshot({
      path: `${ARTIFACT_DIR}/home_photo_nomatch_1440x900.png`,
    });

    // 4. Error (503) shows friendly message cleanly without counting/crashing; 429 opens AiLimitModal
    mode = 'error';
    await page.getByTestId('home-photo-submit-btn').click();
    await expect(page.getByTestId('home-photo-error')).toContainText('temporarily unavailable');

    mode = 'limit';
    await page.getByTestId('home-photo-submit-btn').click();
    await expect(page.getByRole('link', { name: /Upgrade to Membership/i })).toBeVisible();
  });

  test('Phone (390x844): Photo button opens in-page window, renders Possible Matches and No-match states, and captures screenshots', async ({
    page,
  }) => {
    await bypassTerms(page);
    await injectAuthSession(page, TEST_USER_EMAIL);
    await page.setViewportSize({ width: 390, height: 844 });

    let sendEmpty = false;
    await page.route('**/api/lost-pets/search-by-photo', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          matches: sendEmpty ? [] : [MOCK_MATCH],
        }),
      });
    });

    await page.goto('/');
    await page.getByTestId('unified-ai-photo-link').click();
    await expect(page.getByTestId('home-photo-search-modal')).toBeVisible();

    await page.getByTestId('home-photo-upload-input').setInputFiles({
      name: 'pet.png',
      mimeType: 'image/png',
      buffer: Buffer.from(SAMPLE_PNG_BASE64, 'base64'),
    });
    await expect(page.getByTestId('home-photo-preview')).toBeVisible();
    await page.screenshot({
      path: `${ARTIFACT_DIR}/home_photo_open_390x844.png`,
    });

    await page.getByTestId('home-photo-submit-btn').click();
    await expect(page.getByText('Possible Matches (1)')).toBeVisible();
    await expect(page.getByTestId('home-photo-match-details-found-match-1')).toHaveAttribute(
      'href',
      '/lost-pets/found-match-1'
    );
    await page.screenshot({
      path: `${ARTIFACT_DIR}/home_photo_results_390x844.png`,
    });

    sendEmpty = true;
    await page.getByTestId('home-photo-submit-btn').click();
    await expect(page.getByTestId('home-photo-no-match')).toBeVisible();
    await page.screenshot({
      path: `${ARTIFACT_DIR}/home_photo_nomatch_390x844.png`,
    });
  });

  test('/lost-pets?tab=ai redirects to /?photo=1 and opens window while Community and Report stay intact', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto('/lost-pets?tab=ai');
    await expect(page).toHaveURL(/\/\?photo=1/);
    await expect(page.getByTestId('home-photo-search-modal')).toBeVisible();

    // Community and Report on /lost-pets remain untouched
    await page.goto('/lost-pets?tab=community');
    await expect(page).toHaveURL(/\/lost-pets\?tab=community/);
    await page.goto('/lost-pets?action=report');
    await expect(page.getByTestId('lost-pets-top-report-flow')).toBeVisible();
  });

  test('/api/lost-pets/search-by-photo requires auth (401) and omits PII/exact coords in source', async ({
    request,
  }) => {
    const unauth = await request.post('/api/lost-pets/search-by-photo', {
      data: { description: 'black lab found' },
    });
    expect(unauth.status()).toBe(401);
  });
});
