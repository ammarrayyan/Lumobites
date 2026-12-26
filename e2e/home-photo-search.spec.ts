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

    // Community and Report CTA on /lost-pets remain untouched; duplicate pink banner removed
    await page.goto('/lost-pets?tab=community');
    await expect(page).toHaveURL(/\/lost-pets\?tab=community/);
    await expect(page.getByTestId('lost-pets-community-panel')).toBeVisible();
    await page.goto('/lost-pets?action=report');
    await expect(page.getByTestId('lost-pets-top-report-flow')).toHaveCount(0);
    await expect(page.getByTestId('lost-pets-report-cta')).toHaveAttribute('href', '/lost-pets/post');
  });

  test('/api/lost-pets/search-by-photo and /api/adoption/visual-match require auth (401)', async ({
    request,
  }) => {
    const unauthLost = await request.post('/api/lost-pets/search-by-photo', {
      data: { description: 'black lab found' },
    });
    expect(unauthLost.status()).toBe(401);

    const unauthAdopt = await request.post('/api/adoption/visual-match', {
      data: { photo: `data:image/png;base64,${SAMPLE_PNG_BASE64}` },
    });
    expect(unauthAdopt.status()).toBe(401);
  });

  test('Adopt visual match mode: choice toggle, Possible Adoptable Matches, highlighted Adopt pins, Ask About chat, /adoption?tab=visual -> /?photo=adopt, and lifestyle matcher preserved', async ({
    page,
  }) => {
    await bypassTerms(page);
    await injectAuthSession(page, TEST_USER_EMAIL);

    const MOCK_ADOPT_MATCH = {
      pet: {
        id: 'adopt-visual-1',
        name: 'Maple',
        species: 'dog',
        breed: 'Golden Mix',
        age: 'Young',
        size: 'Medium',
        sex: 'Female',
        photo: '',
        shelter_id: 'sh-visual-1',
        shelter_name: 'Riverfront Animal Rescue',
        city: 'Louisville, KY',
        lat: 38.248,
        lng: -85.751,
        is_approximate_location: true,
      },
      similarityScore: 91,
      reason: 'Matching golden coat and friendly facial traits.',
    };

    let adoptMode: 'match' | 'none' | 'limit' | 'error' = 'match';
    await page.route('**/api/adoption/visual-match', async (route) => {
      if (adoptMode === 'error') {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Scanning is temporarily unavailable, try again soon' }),
        });
        return;
      }
      if (adoptMode === 'limit') {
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
          matches: adoptMode === 'match' ? [MOCK_ADOPT_MATCH] : [],
          empty: adoptMode === 'none',
        }),
      });
    });

    await page.route('**/api/adoption/messages**', async (route) => {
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

    // 1. /adoption?tab=visual redirects to /?photo=adopt with Adopt mode selected
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/adoption?tab=visual');
    await expect(page).toHaveURL(/\/\?photo=adopt/);
    await expect(page.getByTestId('home-photo-search-modal')).toBeVisible();
    await expect(page.getByTestId('home-photo-mode-adopt')).toHaveAttribute('aria-checked', 'true');

    // 2. Upload photo and run Adopt match -> highlights Adopt card/pin on map & opens Chat
    await page.getByTestId('home-photo-upload-input').setInputFiles({
      name: 'dog.png',
      mimeType: 'image/png',
      buffer: Buffer.from(SAMPLE_PNG_BASE64, 'base64'),
    });
    await page.getByTestId('home-photo-submit-btn').click();
    await expect(page.getByText('Possible Adoptable Matches (1)')).toBeVisible();
    await expect(page.getByTestId('home-photo-adopt-confidence-adopt-visual-1')).toContainText('91% match');
    await expect(page.getByTestId('home-photo-adopt-reason-adopt-visual-1')).toContainText('golden coat');
    await page.screenshot({
      path: `${ARTIFACT_DIR}/home_photo_adopt_results_1440x900.png`,
    });

    await page.getByTestId('home-photo-adopt-chat-adopt-visual-1').click();
    await expect(page.getByPlaceholder(/Message Riverfront/i)).toBeVisible();
    await page.getByRole('button', { name: 'Close chat' }).click();

    // Matching Adopt listing is highlighted on the homepage map
    await expect(page.getByTestId('ai-match-badge-adopt-adopt-visual-1')).toBeVisible();

    // 3. Phone (390x844) Adopt mode results + No-match + 429 limit check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByTestId('unified-ai-photo-link').click();
    await page.getByTestId('home-photo-mode-adopt').click();
    await page.getByTestId('home-photo-upload-input').setInputFiles({
      name: 'dog.png',
      mimeType: 'image/png',
      buffer: Buffer.from(SAMPLE_PNG_BASE64, 'base64'),
    });
    await page.getByTestId('home-photo-submit-btn').click();
    await expect(page.getByText('Possible Adoptable Matches (1)')).toBeVisible();
    await page.screenshot({
      path: `${ARTIFACT_DIR}/home_photo_adopt_results_390x844.png`,
    });

    adoptMode = 'none';
    await page.getByTestId('home-photo-submit-btn').click();
    await expect(page.getByTestId('home-photo-adopt-no-match')).toBeVisible();

    adoptMode = 'limit';
    await page.getByTestId('home-photo-submit-btn').click();
    await expect(page.getByRole('link', { name: /Upgrade to Membership/i })).toBeVisible();

    // 4. Verify /adoption keeps AI Lifestyle Matcher intact and Photo Visual Matcher links to /?photo=adopt
    await page.goto('/adoption');
    await expect(page.getByRole('button', { name: /AI Lifestyle Matcher/i })).toBeVisible();
    await expect(page.getByTestId('adoption-photo-visual-matcher-link')).toHaveAttribute('href', '/?photo=adopt');
  });
});
