import { test, expect } from '@playwright/test';
import { bypassTerms, injectAuthSession, TEST_USER_EMAIL } from './helpers/auth';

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
    await expect(page.getByRole('heading', { name: 'Every pet need in your city, on one map.' })).toBeVisible();
    await expect(page.getByTestId('desktop-home-report-lost-btn')).toHaveAttribute('href', '/lost-pets/post');
    await expect(page.getByTestId('desktop-home-join-free-btn')).toBeVisible();

    // Prompt shown before location search (no hardcoded default city)
    await expect(page.getByTestId('unified-map-location-prompt')).toBeVisible();

    // Simplified Navbar (Map, More dropdown, Sign In)
    await expect(page.getByTestId('navbar-desktop-map-link')).toBeVisible();
    await expect(page.getByTestId('navbar-desktop-more-btn')).toBeVisible();
    await page.getByTestId('navbar-desktop-more-btn').click();
    await expect(page.getByTestId('navbar-desktop-more-menu')).toBeVisible();
    await page.getByTestId('navbar-desktop-more-btn').click();

    // More row under map
    const moreRow = page.getByTestId('desktop-home-more-row');
    await expect(moreRow).toBeVisible();
    await expect(moreRow.locator('a[href="/scan"]')).toBeVisible();
    await expect(moreRow.locator('a[href="/twin"]')).toBeVisible();
    await expect(moreRow.locator('a[href="/city-board"]')).toBeVisible();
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
    await expect(page.getByTestId('unified-map-card-adopt-1')).toContainText('Meet this pet');
    await expect(page.getByTestId('unified-map-card-sitter-1')).toContainText('Request sitter');
    await expect(page.getByTestId('unified-map-card-sitter-1')).toContainText('ID-checked');

    // Layer filter sync
    await page.getByTestId('unified-map-layer-lost').click();
    await expect(page.getByTestId('unified-map-card-lost-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-adopt-1')).toHaveCount(0);
    await expect(page.getByTestId('unified-map-card-sitter-1')).toHaveCount(0);

    await page.getByTestId('unified-map-layer-all').click();
    await page.screenshot({ path: `${ARTIFACT_DIR}/phase1_desktop_1440x900.png` });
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
});
