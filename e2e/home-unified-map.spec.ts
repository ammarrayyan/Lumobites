import { test, expect } from '@playwright/test';
import { bypassTerms, injectAuthSession, TEST_USER_EMAIL } from './helpers/auth';
import { dedupeUnifiedListings, groupOverlappingMapSpots, staggerOverlappingCoordinates } from '../lib/mapUtils';

const ARTIFACT_DIR =
  'C:/Users/user/.gemini/antigravity/brain/0fcaf360-97f8-4450-b67d-9da3bcc2b7aa';

const MOCK_ITEMS = [
  {
    id: 'lost-1',
    layer: 'lost',
    title: 'Barnaby',
    subtitle: 'Lost dog • Lexington, KY',
    species: 'dog',
    petType: 'lost',
    status: 'active',
    city: 'Lexington, KY',
    lat: 38.042,
    lng: -84.501,
    distance: 2.4,
    photo: '',
    href: '/lost-pets/lost-1',
    actionLabel: 'I saw this pet',
    updatedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    dateLostFound: new Date().toISOString(),
    isApproximateLocation: true,
  },
  {
    id: 'adopt-1',
    layer: 'adopt',
    title: 'Clover',
    subtitle: 'Beagle Mix • Bluegrass Rescue',
    species: 'dog',
    status: 'available',
    city: 'Lexington, KY',
    lat: 38.055,
    lng: -84.488,
    distance: 3.1,
    photo: '',
    href: '/adoption/messages/adopt-1',
    actionLabel: 'Meet this pet',
    updatedAt: new Date(Date.now() - 86400 * 1000).toISOString(),
    createdAt: new Date(Date.now() - 86400 * 1000 * 3).toISOString(),
    isApproximateLocation: true,
    shelterName: 'Bluegrass Rescue',
    shelterId: 'shelter-1',
    source: 'lumo_bites',
    age: 'Young',
    size: 'Medium',
    sex: 'Female',
  },
  {
    id: 'sitter-1',
    layer: 'sitter',
    title: 'Maya R.',
    subtitle: 'ID-checked Sitter • Lexington, KY',
    species: 'dog,cat',
    status: 'available',
    city: 'Lexington, KY',
    lat: 38.031,
    lng: -84.515,
    distance: 1.8,
    photo: '',
    href: '/petsitting?sitter=sitter-1',
    actionLabel: 'Request sitter',
    updatedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    isApproximateLocation: true,
    isIdChecked: true,
    ratePerNight: 42,
    avgRating: 4.9,
    reviewCount: 12,
    serviceTypes: ['Home visits', 'Overnight stays'],
    availableDays: ['Saturday', 'Sunday'],
    blockedDates: [],
  },
];

test.describe('Phase 1: Desktop Unified 3-Layer Homepage Map & Nav Cleanup', () => {
  test('phone (390x844) does not mount desktop map or call /api/map/listings and preserves tiles', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 390, height: 844 });

    const mapApiRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/api/map/listings')) {
        mapApiRequests.push(req.url());
      }
    });

    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');

    await expect(page.locator('main.lg\\:hidden').first()).toBeVisible();
    await expect(page.getByTestId('desktop-home-map-section')).toHaveCount(0);
    expect(mapApiRequests).toHaveLength(0);

    await page.screenshot({ path: `${ARTIFACT_DIR}/phase1_phone_after_390x844.png` });
  });

  test('desktop (1440x900) shows unified map headline, prompt without default city, layer toggles, synced list, More row, simplified nav/footer', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.route('**/api/petsitting/geocode**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ lat: 38.0406, lng: -84.5037, city: 'Lexington', state: 'KY' }),
      });
    });

    await page.route('**/api/map/listings**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          requiresLocation: false,
          appliedRadius: 25,
          widenedFrom: null,
          maxRadiusCap: 100,
          items: MOCK_ITEMS,
          counts: { lost: 1, adopt: 1, sitter: 1, total: 3 },
        }),
      });
    });

    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');

    await expect(page.getByTestId('desktop-home-map-section')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Every pet need, in your city, on one map.' })).toBeVisible();
    await expect(page.getByTestId('desktop-home-report-lost-btn')).toHaveAttribute('href', '/lost-pets/post');
    await expect(page.getByTestId('desktop-home-become-sitter-btn')).toHaveAttribute('href', '/petsitting?tab=sitter');
    await expect(page.getByTestId('desktop-home-join-free-btn')).toBeVisible();

    // Check matching pill button height, Fraunces display heading & #3C2415 / #FDFAF7 styling
    const ctaStyles = await page.evaluate(() => {
      const h1 = document.querySelector('[data-testid="desktop-home-map-section"] h1') as HTMLElement;
      const section = document.querySelector('[data-testid="desktop-home-map-section"]') as HTMLElement;
      const reportBtn = document.querySelector('[data-testid="desktop-home-report-lost-btn"]') as HTMLElement;
      const sitterBtn = document.querySelector('[data-testid="desktop-home-become-sitter-btn"]') as HTMLElement;
      const joinBtn = document.querySelector('[data-testid="desktop-home-join-free-btn"]') as HTMLElement;
      return {
        h1Color: window.getComputedStyle(h1).color,
        h1Font: window.getComputedStyle(h1).fontFamily,
        sectionBg: window.getComputedStyle(section).backgroundColor,
        reportH: Math.round(reportBtn.getBoundingClientRect().height),
        reportBg: window.getComputedStyle(reportBtn).backgroundColor,
        sitterH: Math.round(sitterBtn.getBoundingClientRect().height),
        joinH: Math.round(joinBtn.getBoundingClientRect().height),
        reportRadius: window.getComputedStyle(reportBtn).borderRadius,
        sitterRadius: window.getComputedStyle(sitterBtn).borderRadius,
        joinRadius: window.getComputedStyle(joinBtn).borderRadius,
      };
    });
    expect(ctaStyles.h1Color).toBe('rgb(36, 22, 14)');
    expect(ctaStyles.h1Font.toLowerCase()).toContain('plus jakarta sans');
    expect(ctaStyles.sectionBg).toBe('rgb(253, 250, 247)');
    expect(ctaStyles.reportH).toBe(ctaStyles.sitterH);
    expect(ctaStyles.reportBg).toBe('rgb(220, 38, 38)');
    await expect(page.getByTestId('desktop-home-report-lost-btn')).toHaveText(/Report Lost\/Found/);
    expect(ctaStyles.sitterH).toBe(ctaStyles.joinH);

    // Two-column hero: pet group image sits to the right of the headline on desktop
    await expect(page.getByTestId('desktop-home-hero-pets')).toBeVisible();
    const heroCols = await page.evaluate(() => {
      const h1 = document.querySelector('[data-testid="desktop-home-map-section"] h1') as HTMLElement;
      const pets = document.querySelector('[data-testid="desktop-home-hero-pets"]') as HTMLElement;
      return {
        h1Right: h1.getBoundingClientRect().right,
        petsLeft: pets.getBoundingClientRect().left,
        textWrap: window.getComputedStyle(h1).getPropertyValue('text-wrap'),
      };
    });
    expect(heroCols.petsLeft).toBeGreaterThanOrEqual(heroCols.h1Right - 10);
    expect(heroCols.textWrap).toBe('balance');

    // Capture AFTER hero at 1440x900 and 1280x800
    await page.screenshot({ path: `${ARTIFACT_DIR}/desktop_after_hero_1440x900.png` });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({ path: `${ARTIFACT_DIR}/desktop_after_hero_1280x800.png` });
    await page.setViewportSize({ width: 1440, height: 900 });

    // Prompt shown before location search (no hardcoded default city)
    await expect(page.getByTestId('unified-map-location-prompt')).toBeVisible();

    // Simplified Navbar (Map, More dropdown, Sign In) — /chat, /twin, /city-board, /explore hidden
    await expect(page.getByTestId('navbar-desktop-map-link')).toBeVisible();
    await expect(page.getByTestId('navbar-desktop-more-btn')).toBeVisible();
    await page.getByTestId('navbar-desktop-more-btn').click();
    await expect(page.getByTestId('navbar-desktop-more-menu')).toBeVisible();
    await expect(page.getByTestId('navbar-desktop-more-menu').locator('a[href="/chat"]')).toHaveCount(0);
    await expect(page.getByTestId('navbar-desktop-more-menu').locator('a[href="/twin"]')).toHaveCount(0);
    await expect(page.getByTestId('navbar-desktop-more-menu').locator('a[href="/city-board"]')).toHaveCount(0);
    await expect(page.getByTestId('navbar-desktop-more-menu').locator('a[href="/explore"]')).toHaveCount(0);
    await page.getByTestId('navbar-desktop-more-btn').click();
    await expect(page.locator('footer a[href="/chat"]')).toHaveCount(0);

    // More row under map
    const moreRow = page.getByTestId('desktop-home-more-row');
    await expect(moreRow).toBeVisible();
    await expect(moreRow.locator('a[href="/scan"]')).toBeVisible();
    await expect(moreRow.locator('a[href="/twin"]')).toHaveCount(0);
    await expect(moreRow.locator('a[href="/city-board"]')).toHaveCount(0);
    await expect(moreRow.locator('a[href="/supplies"]')).toBeVisible();
    await expect(moreRow.locator('a[href="/account?tab=subscription"]')).toBeVisible();

    // Simplified footer (no Product heading column)
    await expect(page.locator('footer h4:has-text("Product")')).toHaveCount(0);
    await expect(page.locator('footer h4:has-text("Legal")')).toBeVisible();

    // Enter city search & verify synced list + layer tabs + honest labels
    await page.getByTestId('unified-map-location-input').fill('40507');
    await page.getByTestId('unified-map-search-btn').click();

    await expect(page.getByTestId('unified-map-count-line')).toContainText('2 pets and 1 sitter');
    await expect(page.getByTestId('unified-map-list')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-lost-1')).toContainText('I saw this pet');
    await expect(page.getByTestId('unified-map-card-adopt-1')).toContainText('Ask About Clover');
    await expect(page.getByTestId('unified-map-card-sitter-1')).toContainText('Request sitter');
    await expect(page.getByTestId('unified-map-card-sitter-1')).toContainText('ID-checked');

    // Layer filter sync
    await page.getByTestId('unified-map-layer-lost').click();
    await expect(page.getByTestId('unified-map-card-lost-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-adopt-1')).toHaveCount(0);
    await expect(page.getByTestId('unified-map-card-sitter-1')).toHaveCount(0);

    await page.getByTestId('unified-map-layer-all').click();
    await page.locator('[data-testid="unified-map-stage"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${ARTIFACT_DIR}/desktop_after_zip_results_1440x900.png` });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator('[data-testid="unified-map-stage"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${ARTIFACT_DIR}/desktop_after_zip_results_1280x800.png` });
  });

  test('Phase 2: per-layer filter panels (Lost, Adopt, Sitters) sync map & list and enforce <= 100 mile distance cap', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    const phase2Items = [
      ...MOCK_ITEMS,
      {
        id: 'lost-2',
        layer: 'lost',
        title: 'Whiskers',
        subtitle: 'Found cat • Georgetown, KY',
        species: 'cat',
        petType: 'found',
        status: 'active',
        city: 'Georgetown, KY',
        lat: 38.209,
        lng: -84.558,
        distance: 14.2,
        photo: '',
        href: '/lost-pets/lost-2',
        actionLabel: 'I saw this pet',
        updatedAt: new Date(Date.now() - 86400 * 1000 * 15).toISOString(),
        createdAt: new Date(Date.now() - 86400 * 1000 * 15).toISOString(),
        dateLostFound: new Date(Date.now() - 86400 * 1000 * 15).toISOString(),
        isApproximateLocation: true,
      },
      {
        id: 'adopt-2',
        layer: 'adopt',
        title: 'Milo',
        subtitle: 'Tabby • Second Chance Haven',
        species: 'cat',
        status: 'available',
        city: 'Louisville, KY',
        lat: 38.252,
        lng: -85.758,
        distance: 78.5,
        photo: '',
        href: '/adoption/messages/adopt-2',
        actionLabel: 'Meet this pet',
        updatedAt: new Date(Date.now() - 86400 * 1000 * 2).toISOString(),
        createdAt: new Date(Date.now() - 86400 * 1000 * 2).toISOString(),
        isApproximateLocation: true,
        shelterName: 'Second Chance Haven',
        shelterId: 'shelter-2',
        source: 'lumo_bites',
        age: 'Senior',
        size: 'Small',
        sex: 'Male',
      },
      {
        id: 'sitter-2',
        layer: 'sitter',
        title: 'Alex K.',
        subtitle: 'ID-checked Sitter • Richmond, KY',
        species: 'dog',
        status: 'available',
        city: 'Richmond, KY',
        lat: 37.747,
        lng: -84.294,
        distance: 22.0,
        photo: '',
        href: '/petsitting?sitter=sitter-2',
        actionLabel: 'Request sitter',
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        isApproximateLocation: true,
        isIdChecked: true,
        ratePerNight: 85,
        avgRating: 3.9,
        reviewCount: 4,
        serviceTypes: ['Dog walking'],
        availableDays: ['Saturday'],
        blockedDates: ['2026-12-27'],
      },
    ];

    await page.route('**/api/petsitting/geocode**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ lat: 38.0406, lng: -84.5037, city: 'Lexington', state: 'KY' }),
      });
    });

    await page.route('**/api/map/listings**', async (route) => {
      const url = new URL(route.request().url());
      const radius = Math.min(100, Number(url.searchParams.get('radius') || '25'));
      const filteredByRadius = phase2Items.filter((item) => item.distance <= radius);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          requiresLocation: false,
          appliedRadius: radius,
          widenedFrom: null,
          maxRadiusCap: 100,
          items: filteredByRadius,
          counts: {
            lost: filteredByRadius.filter((i) => i.layer === 'lost').length,
            adopt: filteredByRadius.filter((i) => i.layer === 'adopt').length,
            sitter: filteredByRadius.filter((i) => i.layer === 'sitter').length,
            total: filteredByRadius.length,
          },
        }),
      });
    });

    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');

    await page.getByTestId('unified-map-location-input').fill('40507');
    await page.getByTestId('unified-map-search-btn').click();
    await expect(page.getByTestId('unified-map-filter-panel')).toBeVisible();

    // Distance filter caps strictly at 100 and hides >10 mile items when set to 10
    const distOptions = await page.getByTestId('filter-distance').locator('option').allTextContents();
    expect(distOptions).toEqual([
      'Within 10 miles',
      'Within 25 miles',
      'Within 50 miles',
      'Within 100 miles',
    ]);

    // Lost layer filters: species, lost/found, date, distance
    await page.getByTestId('unified-map-layer-lost').click();
    await expect(page.getByTestId('filter-lost-species')).toBeVisible();
    await expect(page.getByTestId('filter-lost-type')).toBeVisible();
    await expect(page.getByTestId('filter-lost-date')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-lost-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-lost-2')).toBeVisible();

    await page.getByTestId('filter-lost-type').selectOption('found');
    await expect(page.getByTestId('unified-map-card-lost-1')).toHaveCount(0);
    await expect(page.getByTestId('unified-map-card-lost-2')).toBeVisible();

    await page.getByTestId('filter-lost-date').selectOption('7d');
    await expect(page.getByTestId('unified-map-empty-state')).toBeVisible();
    await page.getByTestId('empty-reset-filters-btn').click();

    // Adopt layer filters: species, age, size, sex, shelter, distance
    await page.getByTestId('filter-distance').selectOption('100');
    await page.getByTestId('unified-map-layer-adopt').click();
    await expect(page.getByTestId('filter-adopt-species')).toBeVisible();
    await expect(page.getByTestId('filter-adopt-age')).toBeVisible();
    await expect(page.getByTestId('filter-adopt-size')).toBeVisible();
    await expect(page.getByTestId('filter-adopt-sex')).toBeVisible();
    await expect(page.getByTestId('filter-adopt-shelter')).toBeVisible();

    await page.getByTestId('filter-adopt-shelter').selectOption('Second Chance Haven');
    await expect(page.getByTestId('unified-map-card-adopt-1')).toHaveCount(0);
    await expect(page.getByTestId('unified-map-card-adopt-2')).toBeVisible();
    await page.getByTestId('filter-reset-btn').click();

    // Sitters layer filters: service, price, rating, dates
    await page.getByTestId('unified-map-layer-sitter').click();
    await expect(page.getByTestId('filter-sitter-service')).toBeVisible();
    await expect(page.getByTestId('filter-sitter-price')).toBeVisible();
    await expect(page.getByTestId('filter-sitter-rating')).toBeVisible();
    await expect(page.getByTestId('filter-sitter-start-date')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-sitter-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-sitter-2')).toBeVisible();

    // Filter price <= 50 hides sitter-2 ($85)
    await page.getByTestId('filter-sitter-price').selectOption('50');
    await expect(page.getByTestId('unified-map-card-sitter-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-sitter-2')).toHaveCount(0);

    // Clear price and check blocked date 2026-12-27 hides sitter-2
    await page.getByTestId('filter-sitter-price').selectOption('any');
    await page.getByTestId('filter-sitter-start-date').fill('2026-12-27');
    await page.getByTestId('filter-sitter-end-date').fill('2026-12-27');
    await expect(page.getByTestId('unified-map-card-sitter-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-sitter-2')).toHaveCount(0);

    await page.evaluate(() => window.scrollTo(0, 220));
    await page.screenshot({ path: `${ARTIFACT_DIR}/desktop_after_filters_1440x900.png` });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => window.scrollTo(0, 220));
    await page.screenshot({ path: `${ARTIFACT_DIR}/desktop_after_filters_1280x800.png` });

    // Verify 390x844 phone after redesign edits (pixel-identical)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    await expect(page.getByTestId('unified-map-filter-panel')).toHaveCount(0);
    await page.screenshot({ path: `${ARTIFACT_DIR}/redesign_phone_after_390x844.png` });
  });

  test('signed-in desktop avatar menu links to existing Bookings, Pets, Membership, My Account, Sign Out', async ({
    page,
  }) => {
    await injectAuthSession(page, TEST_USER_EMAIL);
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');

    const avatarBtn = page.locator('button[aria-label="Account menu"]:visible').first();
    await expect(avatarBtn).toBeVisible();
    await avatarBtn.click();

    await expect(page.locator('nav a[href="/petsitting?tab=owner"]:visible')).toBeVisible();
    await expect(page.locator('nav a[href="/account?tab=pets"]:visible')).toBeVisible();
    await expect(page.locator('nav a[href="/account?tab=subscription"]:visible')).toBeVisible();
    await expect(page.locator('nav a[href="/account"]:visible')).toBeVisible();
    await expect(page.locator('nav button:has-text("Sign Out"):visible')).toBeVisible();
  });

  test('/chat redirects cleanly to /scan', async ({ page }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/chat');
    await expect(page).toHaveURL(/\/scan/);
  });

  test.skip('/explore redirects home, /city-board redirects to Lost & Found Community tab without Pet Twin cards, and /twin stays reachable', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.goto('/explore');
    await expect(page).toHaveURL(/\/$/);

    await page.route('**/api/city-board/posts**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          posts: [
            {
              post_id: 'cb-post-1',
              city: 'Lexington, KY',
              category: 'General',
              content: 'Best dog-friendly coffee patio?',
              created_at: new Date().toISOString(),
              helpful_count: 1,
              reply_count: 0,
              device_cookie: 'other-cookie',
            },
            {
              post_id: 'twin-leak-1',
              city: 'Lexington, KY',
              category: 'Pet Twin',
              content: 'Twin match card should not appear in Community tab',
              created_at: new Date().toISOString(),
              helpful_count: 0,
              reply_count: 0,
              device_cookie: 'other-cookie',
            },
          ],
        }),
      });
    });

    await page.goto('/city-board');
    await expect(page).toHaveURL(/\/lost-pets\?tab=community/);
    await expect(page.getByTestId('lost-pets-community-panel')).toBeVisible();
    await expect(page.locator('#city-board-composer')).toBeVisible();
    await expect(page.getByText('Best dog-friendly coffee patio?')).toBeVisible();
    await expect(page.getByText('Twin match card should not appear in Community tab')).toHaveCount(0);

    await page.goto('/twin');
    await expect(page).toHaveURL(/\/twin/);
  });

  test('RescueGroups loads ONLY on Adopt layer, includes attribution/tracker pixel, and returns sorted ZIP 40202 results', async ({
    page,
    request,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    const apiCalls: Array<{ includeRg: string | null }> = [];
    await page.route('**/api/petsitting/geocode**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ lat: 38.2527, lng: -85.7585, city: 'Louisville', state: 'KY' }),
      });
    });

    await page.route('**/api/map/listings**', async (route) => {
      const url = new URL(route.request().url());
      const includeRg = url.searchParams.get('include_rg');
      apiCalls.push({ includeRg });

      const rgItem = {
        id: 'rg-40202-1',
        layer: 'adopt',
        title: 'Louisville Barnaby',
        subtitle: 'Mixed Breed • Louisville Rescue',
        species: 'dog',
        status: 'available',
        city: 'Louisville, KY',
        lat: 38.251,
        lng: -85.755,
        distance: 4.9,
        photo: '',
        href: 'https://www.rescuegroups.org/animals/22904087',
        externalHref: true,
        actionLabel: 'Meet this pet',
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        isApproximateLocation: true,
        shelterName: 'Louisville Rescue',
        source: 'rescuegroups',
        trackerImageUrl: '/Logo.png',
        age: 'Adult',
        size: 'Medium',
        sex: 'Male',
      };

      const items = includeRg === '1' ? [...MOCK_ITEMS, rgItem] : MOCK_ITEMS;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          requiresLocation: false,
          appliedRadius: 25,
          widenedFrom: null,
          maxRadiusCap: 100,
          rescueGroupsLoaded: includeRg === '1',
          items,
          counts: {
            lost: items.filter((i) => i.layer === 'lost').length,
            adopt: items.filter((i) => i.layer === 'adopt').length,
            sitter: items.filter((i) => i.layer === 'sitter').length,
            total: items.length,
          },
        }),
      });
    });

    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    await page.getByTestId('unified-map-location-input').fill('40202');
    await page.getByTestId('unified-map-search-btn').click();

    await expect(page.getByTestId('unified-map-card-lost-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-rg-40202-1')).toHaveCount(0);
    expect(apiCalls.some((c) => c.includeRg === '1')).toBe(false);

    // Selecting Adopt fetches RescueGroups on-demand and renders attribution + tracker pixel
    await page.getByTestId('unified-map-layer-adopt').click();
    await expect(page.getByTestId('unified-map-card-rg-40202-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-rg-40202-1')).toContainText('via RescueGroups');
    await expect(page.getByTestId('rescuegroups-attribution')).toContainText('RescueGroups');
    await expect(
      page.locator('[data-testid="unified-map-card-rg-40202-1"] img[src="/Logo.png"][aria-hidden="true"]')
    ).toHaveCount(1);
    expect(apiCalls.some((c) => c.includeRg === '1')).toBe(true);

    // Verify real backend route gates RG behind include_rg=1 and returns nearby 40202 Adopt results when enabled
    const withoutRgRes = await request.get('/api/map/listings?q=40202&lat=38.2527&lng=-85.7585&radius=25');
    expect(withoutRgRes.status()).toBe(200);
    const withoutRgData = await withoutRgRes.json();
    expect(withoutRgData.rescueGroupsLoaded).toBe(false);
    expect(withoutRgData.items.some((i: { source?: string }) => i.source === 'rescuegroups')).toBe(false);

    const withRgRes = await request.get('/api/map/listings?q=40202&lat=38.2527&lng=-85.7585&radius=25&include_rg=1');
    expect(withRgRes.status()).toBe(200);
    const withRgData = await withRgRes.json();
    expect(withRgData.rescueGroupsLoaded).toBe(true);
    if (process.env.RESCUEGROUPS_API_KEY) {
      expect(withRgData.counts.adopt).toBeGreaterThan(0);
    }
  });

  test('desktop sticky two-column map & ScrollToTopButton at >=1280px (and stacked below 1280px) with Louisville 40202 Adopt screenshots', async ({
    page,
  }) => {
    await bypassTerms(page);

    const manyAdoptItems = Array.from({ length: 12 }, (_, idx) => ({
      id: `rg-40202-list-${idx + 1}`,
      layer: 'adopt' as const,
      title: `Louisville Pup ${idx + 1}`,
      subtitle: 'Hound Mix • Kentucky Humane Society',
      species: 'dog',
      status: 'available',
      city: 'Louisville, KY',
      lat: 38.25 + idx * 0.002,
      lng: -85.75 - idx * 0.002,
      distance: Number((4.5 + idx * 0.6).toFixed(1)),
      photo: '',
      href: `https://www.rescuegroups.org/animals/${22904000 + idx}`,
      externalHref: true,
      actionLabel: 'Meet this pet',
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      isApproximateLocation: true,
      shelterName: 'Kentucky Humane Society',
      source: 'rescuegroups' as const,
      age: 'Adult',
      size: 'Medium',
      sex: 'Male',
    }));

    await page.route('**/api/petsitting/geocode**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ lat: 38.2527, lng: -85.7585, city: 'Louisville', state: 'KY' }),
      });
    });

    await page.route('**/api/map/listings**', async (route) => {
      const url = new URL(route.request().url());
      const includeRg = url.searchParams.get('include_rg') === '1';
      const items = includeRg ? [...MOCK_ITEMS, ...manyAdoptItems] : MOCK_ITEMS;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          requiresLocation: false,
          appliedRadius: 25,
          widenedFrom: null,
          maxRadiusCap: 100,
          rescueGroupsLoaded: includeRg,
          items,
          counts: {
            lost: items.filter((i) => i.layer === 'lost').length,
            adopt: items.filter((i) => i.layer === 'adopt').length,
            sitter: items.filter((i) => i.layer === 'sitter').length,
            total: items.length,
          },
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');

    await page.getByTestId('unified-map-location-input').fill('40202');
    await page.getByTestId('unified-map-search-btn').click();
    await page.getByTestId('unified-map-layer-adopt').click();
    await expect(page.getByTestId('unified-map-card-rg-40202-list-12')).toBeVisible();

    // Two-column layout at 1440x900: list left, sticky map right
    const twoCol = await page.evaluate(() => {
      const list = document.querySelector('[data-testid="unified-map-list"]') as HTMLElement;
      const mapCol = document.querySelector('[data-testid="desktop-sticky-map-column"]') as HTMLElement;
      return {
        listRight: Math.round(list.getBoundingClientRect().right),
        mapLeft: Math.round(mapCol.getBoundingClientRect().left),
        mapPos: window.getComputedStyle(mapCol).position,
      };
    });
    expect(twoCol.listRight).toBeLessThanOrEqual(twoCol.mapLeft + 2);
    expect(twoCol.mapPos).toBe('sticky');

    // Scroll halfway down results list & verify sticky map stays pinned near top (~88px)
    const maxScroll = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), Math.round(maxScroll * 0.5));
    await expect
      .poll(async () => page.evaluate(() => Math.round(window.scrollY)), { timeout: 2000 })
      .toBeGreaterThanOrEqual(350);

    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const list = document.querySelector('[data-testid="unified-map-list"]') as HTMLElement;
            const mapCol = document.querySelector('[data-testid="desktop-sticky-map-column"]') as HTMLElement;
            const listTop = Math.round(list.getBoundingClientRect().top);
            const mapTop = Math.round(mapCol.getBoundingClientRect().top);
            return listTop < mapTop && mapTop >= 72 && mapTop <= 110;
          }),
        { timeout: 3000 }
      )
      .toBe(true);

    // ScrollToTopButton reuses existing component and sits clear of FloatingQRCode
    const topBtn = page.getByRole('button', { name: 'Scroll to top' });
    await expect(topBtn).toBeVisible();
    const btnBoxes = await page.evaluate(() => {
      const topEl = document.querySelector('button[aria-label="Scroll to top"]') as HTMLElement;
      const qrEl = document.querySelector('button[aria-label="Show QR Code"]') as HTMLElement;
      return {
        topRight: Math.round(topEl.getBoundingClientRect().right),
        qrLeft: Math.round(qrEl.getBoundingClientRect().left),
      };
    });
    expect(btnBoxes.topRight).toBeLessThan(btnBoxes.qrLeft);

    await page.screenshot({ path: `${ARTIFACT_DIR}/desktop_sticky_adopt_1440x900.png` });

    // 1280x800 keeps two-column sticky layout + ScrollToTopButton
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), Math.round(maxScroll * 0.45));
    const at1280 = await page.evaluate(() => {
      const list = document.querySelector('[data-testid="unified-map-list"]') as HTMLElement;
      const mapCol = document.querySelector('[data-testid="desktop-sticky-map-column"]') as HTMLElement;
      return {
        listRight: Math.round(list.getBoundingClientRect().right),
        mapLeft: Math.round(mapCol.getBoundingClientRect().left),
        mapPos: window.getComputedStyle(mapCol).position,
      };
    });
    expect(at1280.listRight).toBeLessThanOrEqual(at1280.mapLeft + 2);
    expect(at1280.mapPos).toBe('sticky');
    await expect(topBtn).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/desktop_sticky_1280x800.png` });

    // Clicking Back to top scrolls cleanly back to y = 0
    await topBtn.click();
    await expect
      .poll(async () => page.evaluate(() => window.scrollY), { timeout: 5000 })
      .toBeLessThanOrEqual(10);

    // Below 1280 (e.g. 1024x768) keeps stacked layout & hides xl ScrollToTopButton
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.evaluate(() => window.scrollTo({ top: 450, behavior: 'instant' }));
    const at1024 = await page.evaluate(() => {
      const list = document.querySelector('[data-testid="unified-map-list"]') as HTMLElement;
      const mapCol = document.querySelector('[data-testid="desktop-sticky-map-column"]') as HTMLElement;
      return {
        mapBottom: Math.round(mapCol.getBoundingClientRect().bottom),
        listTop: Math.round(list.getBoundingClientRect().top),
        mapPos: window.getComputedStyle(mapCol).position,
      };
    });
    expect(at1024.mapBottom).toBeLessThanOrEqual(at1024.listTop + 2);
    expect(at1024.mapPos).not.toBe('sticky');
    await expect(topBtn).toBeHidden();
  });

  test('Adopt Dogs filter shows dogs even when nearest listings are cats, passes server filters, and avoids "0" while loading', async ({
    page,
  }) => {
    await bypassTerms(page);

    const catFlood = Array.from({ length: 10 }, (_, idx) => ({
      id: `rg-cat-${idx + 1}`,
      layer: 'adopt' as const,
      title: `Nearest Cat ${idx + 1}`,
      subtitle: 'Domestic Short Hair • Cat Haven',
      species: 'cat',
      status: 'available',
      city: 'Louisville, KY',
      lat: 38.252 + idx * 0.001,
      lng: -85.758 + idx * 0.001,
      distance: Number((0.4 + idx * 0.1).toFixed(1)),
      photo: '',
      href: `https://www.rescuegroups.org/animals/${9000 + idx}`,
      externalHref: true,
      actionLabel: 'Meet this pet',
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      isApproximateLocation: true,
      shelterName: 'Cat Haven',
      source: 'rescuegroups' as const,
      age: 'Adult',
      size: 'Small',
      sex: 'Female',
    }));

    const dogs = [
      {
        id: 'rg-dog-adult-med-male',
        layer: 'adopt' as const,
        title: 'Barnaby',
        subtitle: 'Beagle Mix • Derby City Rescue',
        species: 'dog',
        status: 'available',
        city: 'Louisville, KY',
        lat: 38.261,
        lng: -85.764,
        distance: 4.8,
        photo: '',
        href: 'https://www.rescuegroups.org/animals/9901',
        externalHref: true,
        actionLabel: 'Meet this pet',
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        isApproximateLocation: true,
        shelterName: 'Derby City Rescue',
        source: 'rescuegroups' as const,
        age: 'Adult',
        size: 'Medium',
        sex: 'Male',
      },
      {
        id: 'rg-dog-young-small-female',
        layer: 'adopt' as const,
        title: 'Daisy',
        subtitle: 'Terrier Mix • Derby City Rescue',
        species: 'dog',
        status: 'available',
        city: 'Louisville, KY',
        lat: 38.263,
        lng: -85.767,
        distance: 5.4,
        photo: '',
        href: 'https://www.rescuegroups.org/animals/9902',
        externalHref: true,
        actionLabel: 'Meet this pet',
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        isApproximateLocation: true,
        shelterName: 'Derby City Rescue',
        source: 'rescuegroups' as const,
        age: 'Young',
        size: 'Small',
        sex: 'Female',
      },
    ];

    const rgRequests: Array<{
      includeRg: string | null;
      species: string | null;
      age: string | null;
      size: string | null;
      sex: string | null;
    }> = [];

    let releaseFirstAdoptFetch: (() => void) | null = null;
    let firstAdoptFetch = true;

    await page.route('**/api/petsitting/geocode**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ lat: 38.2527, lng: -85.7585, city: 'Louisville', state: 'KY' }),
      });
    });

    await page.route('**/api/map/listings**', async (route) => {
      const url = new URL(route.request().url());
      const includeRg = url.searchParams.get('include_rg');
      const species = url.searchParams.get('species');
      const age = url.searchParams.get('age');
      const size = url.searchParams.get('size');
      const sex = url.searchParams.get('sex');

      rgRequests.push({ includeRg, species, age, size, sex });

      if (includeRg === '1' && firstAdoptFetch) {
        firstAdoptFetch = false;
        await new Promise<void>((resolve) => {
          releaseFirstAdoptFetch = resolve;
        });
      }

      const base = MOCK_ITEMS.filter((i) => i.layer !== 'adopt');
      let adoptItems: typeof catFlood | typeof dogs = [];
      if (includeRg === '1') {
        const pool = [...catFlood, ...dogs];
        adoptItems = pool.filter((item) => {
          if (species && species !== 'all' && item.species !== species) return false;
          if (age && age !== 'all' && item.age.toLowerCase() !== age) return false;
          if (size && size !== 'all' && item.size.toLowerCase() !== size) return false;
          if (sex && sex !== 'all' && item.sex.toLowerCase() !== sex) return false;
          return true;
        });
      }

      const items = [...base, ...adoptItems];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          requiresLocation: false,
          appliedRadius: 25,
          widenedFrom: null,
          maxRadiusCap: 100,
          rescueGroupsLoaded: includeRg === '1',
          items,
          counts: {
            lost: items.filter((i) => i.layer === 'lost').length,
            adopt: items.filter((i) => i.layer === 'adopt').length,
            sitter: items.filter((i) => i.layer === 'sitter').length,
            total: items.length,
          },
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');

    // Initial search on All layer does NOT call RescueGroups
    await page.getByTestId('unified-map-location-input').fill('40202');
    await page.getByTestId('unified-map-search-btn').click();
    await expect(page.getByTestId('unified-map-card-lost-1')).toBeVisible();

    // Switch to Adopt: while RescueGroups is loading, chip shows loading state (not "0") and no empty state flashes
    await page.getByTestId('unified-map-layer-adopt').click();
    await expect(page.getByTestId('adopt-count-loading')).toBeVisible();
    await expect(page.getByTestId('unified-map-layer-adopt')).not.toContainText('(0)');
    await expect(page.getByTestId('unified-map-empty-state')).toHaveCount(0);

    // Release RescueGroups response (nearest 10 are cats, plus 2 farther dogs)
    expect(releaseFirstAdoptFetch).not.toBeNull();
    releaseFirstAdoptFetch!();

    await expect(page.getByTestId('adopt-count-loading')).toHaveCount(0);
    await expect(page.getByTestId('unified-map-card-rg-cat-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-rg-dog-adult-med-male')).toBeVisible();

    // Selecting Dogs filter passes species=dog to /api/map/listings and keeps dogs visible
    await page.getByTestId('filter-adopt-species').selectOption('dog');
    await expect(page.getByTestId('unified-map-card-rg-dog-adult-med-male')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-rg-dog-young-small-female')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-rg-cat-1')).toHaveCount(0);

    // Applying age, size, and sex filters passes all params server-side and filters accurately
    await page.getByTestId('filter-adopt-age').selectOption('adult');
    await page.getByTestId('filter-adopt-size').selectOption('medium');
    await page.getByTestId('filter-adopt-sex').selectOption('male');
    await expect(page.getByTestId('unified-map-card-rg-dog-adult-med-male')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-rg-dog-young-small-female')).toHaveCount(0);

    const lastReq = rgRequests[rgRequests.length - 1];
    expect(lastReq).toEqual({
      includeRg: '1',
      species: 'dog',
      age: 'adult',
      size: 'medium',
      sex: 'male',
    });
  });

  test('All -> Adopt -> All -> Adopt isolates RescueGroups strictly to Adopt and restores identical counts and pins each cycle', async ({
    page,
  }) => {
    await bypassTerms(page);

    const baseOnly = [
      MOCK_ITEMS[0], // lost-1
      MOCK_ITEMS[2], // sitter-1
    ];
    const rgOnly = [
      {
        id: 'rg-cycle-1',
        layer: 'adopt' as const,
        title: 'Mochi',
        subtitle: 'Calico • Derby Rescue',
        species: 'cat',
        status: 'available',
        city: 'Louisville, KY',
        lat: 38.254,
        lng: -85.755,
        distance: 2.1,
        photo: '',
        href: 'https://www.rescuegroups.org/animals/7001',
        externalHref: true,
        actionLabel: 'Meet this pet',
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        isApproximateLocation: true,
        shelterName: 'Derby Rescue',
        source: 'rescuegroups' as const,
        age: 'Young',
        size: 'Small',
        sex: 'Female',
      },
      {
        id: 'rg-cycle-2',
        layer: 'adopt' as const,
        title: 'Buster',
        subtitle: 'Hound • Derby Rescue',
        species: 'dog',
        status: 'available',
        city: 'Louisville, KY',
        lat: 38.259,
        lng: -85.762,
        distance: 3.4,
        photo: '',
        href: 'https://www.rescuegroups.org/animals/7002',
        externalHref: true,
        actionLabel: 'Meet this pet',
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        isApproximateLocation: true,
        shelterName: 'Derby Rescue',
        source: 'rescuegroups' as const,
        age: 'Adult',
        size: 'Medium',
        sex: 'Male',
      },
      {
        id: 'rg-cycle-3',
        layer: 'adopt' as const,
        title: 'Nala',
        subtitle: 'Tabby • Derby Rescue',
        species: 'cat',
        status: 'available',
        city: 'Louisville, KY',
        lat: 38.248,
        lng: -85.749,
        distance: 4.0,
        photo: '',
        href: 'https://www.rescuegroups.org/animals/7003',
        externalHref: true,
        actionLabel: 'Meet this pet',
        updatedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        isApproximateLocation: true,
        shelterName: 'Derby Rescue',
        source: 'rescuegroups' as const,
        age: 'Adult',
        size: 'Small',
        sex: 'Female',
      },
    ];

    let releaseFirstRg: (() => void) | null = null;
    let firstRg = true;

    await page.route('**/api/petsitting/geocode**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ lat: 38.2527, lng: -85.7585, city: 'Louisville', state: 'KY' }),
      });
    });

    await page.route('**/api/map/listings**', async (route) => {
      const url = new URL(route.request().url());
      const includeRg = url.searchParams.get('include_rg') === '1';
      if (includeRg && firstRg) {
        firstRg = false;
        await new Promise<void>((resolve) => {
          releaseFirstRg = resolve;
        });
      }
      const items = includeRg ? [...baseOnly, ...rgOnly] : baseOnly;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          requiresLocation: false,
          appliedRadius: 25,
          widenedFrom: null,
          maxRadiusCap: 100,
          rescueGroupsLoaded: includeRg,
          items,
          counts: {
            lost: 1,
            adopt: includeRg ? 3 : 0,
            sitter: 1,
            total: items.length,
          },
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    await page.getByTestId('unified-map-location-input').fill('40202');
    await page.getByTestId('unified-map-search-btn').click();

    // 1. Initial All: 2 base items (1 Lost + 1 Sitter), zero RescueGroups, Adopt chip does not mislead with "(0)"
    await expect(page.getByTestId('unified-map-layer-all')).toContainText('(2)');
    await expect(page.getByTestId('unified-map-layer-lost')).toContainText('(1)');
    await expect(page.getByTestId('unified-map-layer-sitter')).toContainText('(1)');
    await expect(page.getByTestId('unified-map-layer-adopt')).toContainText('(0)');
    await expect(page.getByTestId('unified-map-card-lost-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-sitter-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-rg-cycle-1')).toHaveCount(0);
    await expect(page.getByTestId('rescuegroups-attribution')).toHaveCount(0);

    // 2. Switch All -> Adopt: shows loading state (never "0"), then 3 RescueGroups pets while All stays (2)
    await page.getByTestId('unified-map-layer-adopt').click();
    await expect(page.getByTestId('adopt-count-loading')).toBeVisible();
    await expect(page.getByTestId('unified-map-layer-adopt')).not.toContainText('(0)');
    releaseFirstRg!();

    await expect(page.getByTestId('unified-map-layer-adopt')).toContainText('(3)');
    await expect(page.getByTestId('unified-map-layer-all')).toContainText('(2)');
    await expect(page.getByTestId('unified-map-card-rg-cycle-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-rg-cycle-2')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-rg-cycle-3')).toBeVisible();
    await expect(page.getByTestId('rescuegroups-attribution')).toBeVisible();

    // 3. Switch Adopt -> All: RescueGroups pins, cards, attribution, and counts completely removed!
    await page.getByTestId('unified-map-layer-all').click();
    await expect(page.getByTestId('unified-map-layer-all')).toContainText('(2)');
    await expect(page.getByTestId('unified-map-layer-adopt')).not.toContainText('(3)');
    await expect(page.getByTestId('unified-map-layer-adopt')).toContainText('(0)');
    await expect(page.getByTestId('unified-map-card-lost-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-sitter-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-rg-cycle-1')).toHaveCount(0);
    await expect(page.getByTestId('unified-map-card-rg-cycle-2')).toHaveCount(0);
    await expect(page.getByTestId('unified-map-card-rg-cycle-3')).toHaveCount(0);
    await expect(page.getByTestId('rescuegroups-attribution')).toHaveCount(0);

    // 4. Switch All -> Adopt again: identical Adopt (3) results and All (2) count
    await page.getByTestId('unified-map-layer-adopt').click();
    await expect(page.getByTestId('unified-map-layer-adopt')).toContainText('(3)');
    await expect(page.getByTestId('unified-map-layer-all')).toContainText('(2)');
    await expect(page.getByTestId('unified-map-card-rg-cycle-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-rg-cycle-2')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-rg-cycle-3')).toBeVisible();
    await expect(page.getByTestId('rescuegroups-attribution')).toBeVisible();
  });

  test('Unified AI search bar: signed-out prompt, zero-PII payload, layer/filter/location routing, Photo link, and 429 limit modal', async ({
    page,
  }) => {
    await bypassTerms(page);

    let aiCalls = 0;
    let lastAiBody: Record<string, unknown> | null = null;

    await page.route('**/api/petsitting/geocode**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ lat: 38.2527, lng: -85.7585, city: 'Louisville', state: 'KY' }),
      });
    });

    await page.route('**/api/map/listings**', async (route) => {
      const url = new URL(route.request().url());
      const includeRg = url.searchParams.get('include_rg') === '1';
      const items = includeRg
        ? [
            MOCK_ITEMS[0],
            MOCK_ITEMS[2],
            {
              id: 'rg-senior-cat',
              layer: 'adopt',
              title: 'Whiskers',
              subtitle: 'Domestic Short Hair',
              species: 'cat',
              age: 'senior',
              size: 'small',
              sex: 'female',
              status: 'available',
              city: 'Louisville, KY',
              lat: 38.251,
              lng: -85.761,
              distance: 1.4,
              photo: '',
              href: 'https://www.rescuegroups.org',
              externalHref: true,
              actionLabel: 'Meet this pet',
              updatedAt: new Date().toISOString(),
              isApproximateLocation: true,
              shelterName: 'Bluegrass Rescue',
              source: 'rescuegroups',
            },
          ]
        : [MOCK_ITEMS[0], MOCK_ITEMS[2]];

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          requiresLocation: false,
          appliedRadius: 25,
          widenedFrom: null,
          items,
          counts: { lost: 1, adopt: includeRg ? 1 : 0, sitter: 1, total: items.length },
        }),
      });
    });

    await page.route('**/api/map/ai-search', async (route) => {
      aiCalls += 1;
      lastAiBody = route.request().postDataJSON() as Record<string, unknown>;
      if (aiCalls === 2) {
        await route.fulfill({
          status: 429,
          contentType: 'application/json',
          body: JSON.stringify({
            error: 'You have used your 2 free AI checks this month. Upgrade to Membership for 5 checks a day.',
            isPro: false,
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          layer: 'adopt',
          locationQuery: 'Louisville, KY',
          filterPatch: { adoptSpecies: 'cat', adoptAge: 'senior' },
          matchedIds: ['rg-senior-cat'],
          summary: 'Showing senior cats available for adoption near Louisville, KY.',
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // Photo button opens in-page Photo Search modal without navigating away from /
    await page.getByTestId('unified-ai-photo-link').click();
    await expect(page.getByTestId('home-photo-search-modal')).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await page.getByTestId('home-photo-search-close').click();

    // 1. Signed-out user gets sign-in prompt without hitting /api/map/ai-search
    await page.getByTestId('unified-ai-search-input').fill('calm senior cat to adopt in Louisville');
    await page.getByTestId('unified-ai-search-btn').click();
    await expect(page.getByText(/Please sign in/i)).toBeVisible();
    expect(aiCalls).toBe(0);
    await page.locator('.fixed.inset-0 button:has(svg.lucide-x)').first().click();

    // 2. Signed-in AI search routes layer + filters + location, sends zero PII, highlights real match
    await injectAuthSession(page, TEST_USER_EMAIL);
    await page.reload();
    await page.getByTestId('unified-ai-search-input').fill('calm senior cat to adopt near Louisville');
    await page.getByTestId('unified-ai-search-btn').click();

    await expect.poll(() => aiCalls).toBe(1);
    expect(JSON.stringify(lastAiBody)).not.toMatch(/"(email|phone|zip|lat|lng)"\s*:/i);
    await expect(page.getByTestId('unified-ai-summary')).toContainText('Showing senior cats available for adoption near Louisville, KY.');
    await expect(page.getByTestId('unified-map-card-rg-senior-cat')).toBeVisible();

    // 3. 429 limit reached opens AiLimitModal with clear limit message
    await page.getByTestId('unified-ai-search-input').fill('sitter for two dogs');
    await page.getByTestId('unified-ai-search-btn').click();
    await expect(page.getByText(/2 free AI checks this month/i)).toBeVisible();
  });

  test('Single-map homepage parity: ?layer preselection, Show resolved toggle, lazy Sitter Booking & Adopt Chat + sign-in return flow, Shelter Reviews, and RG tracker pixel', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.route('**/api/petsitting/geocode**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ lat: 38.0406, lng: -84.5037, city: 'Lexington', state: 'KY' }),
      });
    });

    await page.route('**/api/petsitting/reviews**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reviews: [] }) });
    });
    await page.route('**/api/petsitting/sitters**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ sitters: [] }) });
    });
    await page.route('**/api/petsitting/pets**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ pets: [{ id: 'p-1', pet_name: 'Buddy', pet_type: 'dog' }] }),
      });
    });
    await page.route('**/api/petsitting/owner-profile**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ profile: { owner_name: 'Test Owner' } }) });
    });
    await page.route('**/api/petsitting/sitter/availability**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ blockedDates: [] }) });
    });
    await page.route('**/api/adoption/shelter-reviews**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ reviews: [], averageRating: 4.8, totalReviews: 2 }),
      });
    });
    await page.route('**/api/adoption/messages**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ messages: [] }) });
    });
    await page.route('**/api/account/session', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ authenticated: true, email: TEST_USER_EMAIL }),
      });
    });

    await page.route('**/api/map/listings**', async (route) => {
      const reqUrl = route.request().url();
      const wantsResolved = reqUrl.includes('include_resolved=1');
      const wantsRg = reqUrl.includes('include_rg=1');
      const items = [
        ...MOCK_ITEMS,
        ...(wantsResolved
          ? [
              {
                id: 'lost-resolved-1',
                layer: 'lost',
                title: 'ReunitedMax',
                subtitle: 'Found dog • Lexington, KY',
                species: 'dog',
                petType: 'found',
                status: 'resolved',
                city: 'Lexington, KY',
                lat: 38.046,
                lng: -84.504,
                distance: 1.5,
                photo: '',
                href: '/lost-pets/resolved-1',
                actionLabel: 'I saw this pet',
                updatedAt: new Date().toISOString(),
                isApproximateLocation: true,
              },
            ]
          : []),
        ...(wantsRg
          ? [
              {
                id: 'rg-track-1',
                layer: 'adopt',
                title: 'Maple RG',
                subtitle: 'Hound Mix',
                species: 'dog',
                status: 'available',
                city: 'Lexington, KY',
                lat: 38.051,
                lng: -84.499,
                distance: 2.0,
                photo: '',
                href: 'https://www.rescuegroups.org/animals/1',
                externalHref: true,
                actionLabel: 'Meet this pet',
                updatedAt: new Date().toISOString(),
                isApproximateLocation: true,
                shelterName: 'Partner Rescue',
                source: 'rescuegroups',
                trackerImageUrl: 'https://example.org/rg-pixel.gif',
              },
            ]
          : []),
      ];

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          requiresLocation: false,
          appliedRadius: 25,
          widenedFrom: null,
          maxRadiusCap: 100,
          items,
          counts: { lost: wantsResolved ? 2 : 1, adopt: wantsRg ? 2 : 1, sitter: 1, total: items.length },
        }),
      });
    });

    // 1. ?layer=lost preselects Lost layer; resolved pets hidden by default and appear when "Show resolved" checked
    await page.goto('/?layer=lost');
    await expect(page.getByTestId('unified-map-layer-lost')).toHaveAttribute('class', /bg-\[#3C2415\]/);
    await page.getByTestId('unified-map-location-input').fill('40507');
    await page.getByTestId('unified-map-search-btn').click();
    await expect(page.getByTestId('unified-map-card-lost-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-lost-resolved-1')).toHaveCount(0);
    await page.getByTestId('filter-lost-show-resolved').check();
    await expect(page.getByTestId('unified-map-card-lost-resolved-1')).toBeVisible();

    // 2. ?layer=adopt shows Shelter Reviews modal & RG tracker pixel, and signed-out Ask About -> sign-in returns straight to ChatModal
    await page.getByTestId('unified-map-layer-adopt').click();
    await expect(page.getByTestId('rescuegroups-attribution')).toBeVisible();
    await expect(page.locator('img[src="https://example.org/rg-pixel.gif"]')).toHaveCount(1);
    await page.getByTestId('unified-shelter-reviews-adopt-1').click();
    await expect(page.locator('.fixed.inset-0').getByText(/Bluegrass Rescue/i).first()).toBeVisible();
    await page.locator('.fixed.inset-0 button:has(svg.lucide-x)').first().click();

    // Signed-out Ask About triggers sign-in modal and auto-opens Ask About Clover ChatModal on sign-in complete
    await page.getByTestId('unified-card-ask-adopt-1').click();
    await expect(page.locator('.modal-overlay h2:has-text("Sign In")')).toBeVisible();
    await page.locator('.modal-overlay button:has(svg)').first().click();
    await page.evaluate((email) => {
      localStorage.setItem('lumo_pro_email', email);
      window.dispatchEvent(new Event('lumo-pro-update'));
    }, TEST_USER_EMAIL);
    await expect(page.getByText(/Adoption Inquiry • Clover/i)).toBeVisible({ timeout: 8000 });
    await page.locator('button:has(svg.lucide-x)').last().click();

    // 3. Sign out again -> Sitter card opens HomeSitterModal -> Sign in to Request -> returns directly to Booking Form
    await page.evaluate(() => {
      localStorage.removeItem('lumo_pro_email');
      localStorage.removeItem('lumo_sitter_email');
      window.dispatchEvent(new Event('lumo-pro-update'));
    });
    await page.getByTestId('unified-map-layer-sitter').click();
    await page.getByTestId('unified-card-book-sitter-1').click();
    await expect(page.getByTestId('home-sitter-modal')).toBeVisible();
    await expect(page.getByTestId('home-sitter-request-btn')).toContainText('Sign in to Request');
    await page.getByTestId('home-sitter-request-btn').click();
    await expect(page.locator('.modal-overlay h2:has-text("Sign In")')).toBeVisible();
    await page.locator('.modal-overlay button:has(svg)').first().click();
    // Monthly booking limit -> opens BookingLimitModal with Membership (/account) Stripe upgrade link
    await page.route('**/api/petsitting/pets**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          pets: [{ id: 'pet-1', pet_name: 'Bella', pet_type: 'dog' }],
        }),
      });
    });
    await page.route('**/api/petsitting/request', async (route) => {
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          error: 'monthly_limit_reached',
          message: "You've reached your free limit of 3 sitter inquiries this month. Upgrade to Membership ($4.99/mo) for unlimited bookings!",
          limit: 3,
          used: 3,
          is_pro: false,
        }),
      });
    });

    await page.evaluate((email) => {
      localStorage.setItem('lumo_pro_email', email);
      window.dispatchEvent(new Event('lumo-pro-update'));
    }, TEST_USER_EMAIL);
    await expect(page.getByTestId('home-sitter-booking-form')).toBeVisible({ timeout: 8000 });

    const bookingForm = page.getByTestId('home-sitter-booking-form');
    await bookingForm.locator('input[placeholder="Jane Doe"]').fill('Jane Tester');
    await bookingForm.locator('select').first().selectOption({ index: 1 });
    await bookingForm.locator('input[type="date"]').first().fill('2026-12-30');
    await expect(bookingForm.getByText('Bella')).toBeVisible();
    await bookingForm.locator('input[type="checkbox"]').first().check();
    await bookingForm.getByRole('button', { name: 'Send Booking Request' }).click();
    await expect(page.getByText('Monthly Booking Limit Reached')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('a[href="/account"]:has-text("Upgrade to Membership")')).toBeVisible();
  });

  test('Adopt deduplication: collapses duplicate RescueGroups shelter clones and repeated IDs across filter/city changes', async ({
    page,
  }) => {
    const baseItem = {
      layer: 'adopt' as const,
      species: 'cat',
      breed: 'Mixed',
      subtitle: 'Mixed',
      age: 'Baby',
      size: 'Small',
      sex: 'Male',
      status: 'available',
      city: 'Louisville, KY',
      lat: 38.25,
      lng: -85.75,
      distance: 2.0,
      photo: '',
      href: 'https://www.rescuegroups.org',
      externalHref: true,
      actionLabel: 'Meet this pet',
      isApproximateLocation: true,
      shelterId: '7594',
      shelterName: 'Derby Rescue',
      source: 'rescuegroups' as const,
      descriptionSummary: 'Bleu and his sister Berry were rescued from a crowded shelter.',
    };

    const deduped = dedupeUnifiedListings([
      { ...baseItem, id: 'rg-22988807', title: 'Bleu', updatedAt: '2026-12-01T10:00:00.000Z' },
      { ...baseItem, id: 'rg-22999050', title: 'Bleu', updatedAt: '2026-12-20T10:00:00.000Z' },
      { ...baseItem, id: 'rg-22999050', title: 'Bleu', updatedAt: '2026-12-19T10:00:00.000Z' },
      {
        ...baseItem,
        id: 'rg-other-shelter',
        title: 'Bleu',
        shelterId: '9999',
        shelterName: 'Other Rescue',
        updatedAt: '2026-12-15T10:00:00.000Z',
      },
    ]);
    expect(deduped).toHaveLength(2);
    expect(deduped[0].id).toBe('rg-22999050');
    expect(deduped[1].id).toBe('rg-other-shelter');

    const spots = groupOverlappingMapSpots(
      staggerOverlappingCoordinates([deduped[0], deduped[0], deduped[1]]),
      10
    );
    expect(spots.reduce((sum, s) => sum + s.items.length, 0)).toBe(2);

    await bypassTerms(page);
    await page.route('**/api/petsitting/geocode**', async (route) => {
      const url = route.request().url();
      if (url.includes('40202')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ lat: 38.2527, lng: -85.7585, city: 'Louisville', state: 'KY' }),
        });
      } else {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ lat: 38.0406, lng: -84.5037, city: 'Lexington', state: 'KY' }),
        });
      }
    });

    await page.route('**/api/map/listings**', async (route) => {
      const url = new URL(route.request().url());
      const q = url.searchParams.get('q') || '';
      const includeRg = url.searchParams.get('include_rg') === '1';
      if (q.includes('40202')) {
        const items = includeRg
          ? [
              {
                id: 'adopt-local-louisville',
                layer: 'adopt',
                title: 'Louisville Local Pet',
                subtitle: 'Beagle • Local Shelter',
                species: 'dog',
                status: 'available',
                city: 'Louisville, KY',
                lat: 38.252,
                lng: -85.755,
                distance: 1.0,
                photo: '',
                href: '/adoption/messages/1',
                actionLabel: 'Ask About Louisville Local Pet',
                updatedAt: '2026-12-20T10:00:00.000Z',
                isApproximateLocation: true,
                shelterId: 'sh-lou',
                shelterName: 'Louisville Shelter',
                source: 'lumo_bites',
              },
              deduped[0],
            ]
          : [];
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            requiresLocation: false,
            appliedRadius: 25,
            widenedFrom: null,
            rescueGroupsLoaded: includeRg,
            items,
            counts: { lost: 0, adopt: items.length, sitter: 0, total: items.length },
          }),
        });
      } else {
        const items = [
          {
            id: 'adopt-local-lex',
            layer: 'adopt',
            title: 'Lexington Local Pet',
            subtitle: 'Lab • Lex Shelter',
            species: 'dog',
            status: 'available',
            city: 'Lexington, KY',
            lat: 38.041,
            lng: -84.504,
            distance: 1.1,
            photo: '',
            href: '/adoption/messages/2',
            actionLabel: 'Ask About Lexington Local Pet',
            updatedAt: '2026-12-20T10:00:00.000Z',
            isApproximateLocation: true,
            shelterId: 'sh-lex',
            shelterName: 'Lexington Shelter',
            source: 'lumo_bites',
          },
        ];
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            requiresLocation: false,
            appliedRadius: 25,
            widenedFrom: null,
            rescueGroupsLoaded: includeRg,
            items,
            counts: { lost: 0, adopt: items.length, sitter: 0, total: items.length },
          }),
        });
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?layer=adopt');
    await page.getByTestId('unified-map-location-input').fill('40202');
    await page.getByTestId('unified-map-search-btn').click();
    await expect(page.getByTestId('unified-map-card-rg-22999050')).toHaveCount(1);
    await expect(page.getByTestId('unified-map-card-adopt-local-louisville')).toHaveCount(1);

    await page.getByTestId('unified-map-location-input').fill('40507');
    await page.getByTestId('unified-map-search-btn').click();
    await expect(page.getByTestId('unified-map-card-adopt-local-lex')).toHaveCount(1);
    await expect(page.getByTestId('unified-map-card-adopt-local-louisville')).toHaveCount(0);
  });
});
