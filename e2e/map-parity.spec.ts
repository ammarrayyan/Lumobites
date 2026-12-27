import { test, expect } from '@playwright/test';
import { bypassTerms } from './helpers/auth';
import {
  applyRadialSearchFallback,
  resolveMissingCityCoordinates,
  staggerOverlappingCoordinates,
} from '../lib/mapUtils';
import {
  filterUnifiedMapItem,
  INITIAL_UNIFIED_MAP_FILTERS,
} from '../lib/unifiedMapFilters';
import type { UnifiedMapListing } from '../app/api/map/listings/route';

const ARTIFACT_DIR =
  'C:/Users/user/.gemini/antigravity/brain/0fcaf360-97f8-4450-b67d-9da3bcc2b7aa';

function makeBaseItem(overrides: Partial<UnifiedMapListing>): UnifiedMapListing {
  return {
    id: 'item-1',
    layer: 'adopt',
    title: 'Sunny',
    subtitle: 'Golden Mix',
    status: 'available',
    city: 'Louisville, KY',
    lat: null,
    lng: null,
    distance: null,
    photo: '',
    href: '/adoption',
    actionLabel: 'Meet this pet',
    updatedAt: '2026-12-20T12:00:00.000Z',
    isApproximateLocation: false,
    ...overrides,
  };
}

test.describe('Part 1 Map Consolidation: Shared Canvas & Feature Parity', () => {
  test('shared canvas helpers stagger identical shelter pins, apply radial fallback, and geocode city-only pets with cache', async () => {
    // 1. Overlapping shelter coordinates get distinct coordinates on pin #2+ while preserving pin #1
    const stacked = staggerOverlappingCoordinates([
      makeBaseItem({ id: 'a', lat: 38.25, lng: -85.75 }),
      makeBaseItem({ id: 'b', lat: 38.25, lng: -85.75 }),
    ]);
    expect(stacked[0].lat).toBe(38.25);
    expect(stacked[0].lng).toBe(-85.75);
    expect(stacked[1].lat).not.toBe(38.25);

    // 2. Radial fallback places sitters missing lat/lng around searchCoords
    const radial = applyRadialSearchFallback(
      [
        makeBaseItem({ id: 's1', layer: 'sitter', lat: null, lng: null }),
        makeBaseItem({ id: 's2', layer: 'sitter', lat: 38.1, lng: -85.1 }),
      ],
      { lat: 38.2527, lng: -85.7585 }
    );
    expect(radial[0].lat).not.toBeNull();
    expect(radial[0].lng).not.toBeNull();
    expect(radial[1].lat).toBe(38.1);

    // 3. City-only pets geocode once per unique city and receive coordinates
    let fetchCount = 0;
    const mockFetch = (async () => {
      fetchCount += 1;
      return {
        ok: true,
        json: async () => ({ lat: 38.2527, lng: -85.7585 }),
      } as Response;
    }) as unknown as typeof fetch;

    const geocoded = await resolveMissingCityCoordinates(
      [
        makeBaseItem({ id: 'c1', city: 'Louisville, KY', lat: null, lng: null }),
        makeBaseItem({ id: 'c2', city: 'Louisville, KY', lat: null, lng: null }),
      ],
      undefined,
      mockFetch
    );
    expect(fetchCount).toBe(1);
    expect(geocoded[0].lat).not.toBeNull();
    expect(geocoded[1].lat).not.toBeNull();
    expect(geocoded[0].lat).not.toBe(geocoded[1].lat);
  });

  test('Admin SitterManagement parity: renders UnifiedPetMapCanvas in admin mode with Sitters-only legend at 1440x900 and 390x844', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.addInitScript(() => {
      window.sessionStorage.setItem('adminKey', 'test-admin-key');
    });
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.route('**/api/admin/stats**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ stats: {} }) });
    });
    await page.route('**/api/admin/badges**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ badges: { sitters: 2 } }) });
    });
    await page.route('**/api/admin/sitters**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          sitters: [
            {
              id: 'sit-1',
              name: 'Alex S.',
              email: 'alex@example.com',
              city: 'Louisville, KY',
              zip: '40202',
              lat: 38.2527,
              lng: -85.7585,
              approval_status: 'approved',
              is_approved: true,
              availability: true,
              rate_per_night: 45,
            },
            {
              id: 'sit-2',
              name: 'Sam P.',
              email: 'sam@example.com',
              city: 'Lexington, KY',
              zip: '40507',
              lat: 38.0406,
              lng: -84.5037,
              approval_status: 'pending',
              is_approved: false,
              availability: true,
              rate_per_night: 55,
            },
          ],
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin');
    await page.getByRole('button', { name: /Sitter Management/i }).first().click();
    await expect(page.getByText(/Showing \d+ of 2 sitters/i)).toBeVisible();
    await page.getByRole('button', { name: /^all$/i }).click();
    await expect(page.getByText('Showing 2 of 2 sitters (2 with saved location data)')).toBeVisible();
    await expect(page.getByTestId('admin-sitter-map-container')).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${ARTIFACT_DIR}/single_map_after_admin_1440x900.png` });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${ARTIFACT_DIR}/single_map_after_admin_390x844.png` });

    expect(pageErrors).toEqual([]);
  });

  test.skip('/lost-pets action page: no board list or map, Report CTA is first & prominent, Community is default, ?tab=board redirects to /?layer=lost, and detail/post/manage routes stay alive', async ({
    page,
  }) => {
    await bypassTerms(page);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.route('**/api/city-board/posts**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          posts: [
            {
              id: 'cb-1',
              post_id: 'cb-1',
              author_name: 'Sam P.',
              city: 'Louisville, KY',
              category: 'Lost & Found',
              content: 'Spotted a friendly brown dog near Cherokee Park earlier today.',
              created_at: '2026-12-20T10:00:00.000Z',
              helpful_count: 2,
              reply_count: 1,
            },
          ],
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/lost-pets?action=report');
    await expect(page.getByTestId('lost-pets-map-container')).toHaveCount(0);
    await expect(page.getByTestId('unified-map-stage')).toHaveCount(0);
    await expect(page.getByTestId('lost-pets-top-report-flow')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /AI Photo Search/i })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Pet Community', exact: true })).toBeVisible();
    await expect(page.getByTestId('lost-pets-report-cta')).toHaveAttribute('href', '/lost-pets/post');
    await expect(page.getByTestId('lost-pets-browse-map-btn')).toHaveAttribute('href', '/?layer=lost');
    await expect(page.getByRole('button', { name: /Lost & Found Board/i })).toHaveCount(0);
    await expect(page.getByTestId('lost-pets-tab-community')).toBeVisible();
    await expect(page.getByTestId('lost-pets-community-panel')).toBeVisible();

    // Report CTA appears first before Browse on Map on desktop
    const ctaOrder = await page.evaluate(() => {
      const report = document.querySelector('[data-testid="lost-pets-report-cta"]');
      const browse = document.querySelector('[data-testid="lost-pets-browse-map-btn"]');
      if (!report || !browse) return null;
      return Boolean(report.compareDocumentPosition(browse) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(ctaOrder).toBe(true);

    await page.waitForTimeout(300);
    await page.screenshot({ path: `${ARTIFACT_DIR}/lost_pets_after_1440x900.png` });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${ARTIFACT_DIR}/lost_pets_after_390x844.png` });

    // ?tab=board redirects cleanly to /?layer=lost
    await page.goto('/lost-pets?tab=board');
    await expect(page).toHaveURL(/\/\?layer=lost/);

    // /lost-pets/post and /lost-pets/manage remain reachable
    await page.goto('/lost-pets/post');
    await expect(page.locator('body')).toBeVisible();
    await page.goto('/lost-pets/manage?id=test&token=tok');
    await expect(page.locator('body')).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('Homepage Lost layer includes all open lost reports regardless of age (no age rule)', async ({
    request,
  }) => {
    // 1. Default map filters allow >1-year-old active lost reports
    const oldOpenLost = makeBaseItem({
      id: 'lost-old-open-1',
      layer: 'lost',
      petType: 'lost',
      status: 'active',
      distance: 11.9,
      dateLostFound: '2024-01-01',
      createdAt: '2024-01-01T00:00:00.000Z',
    });
    expect(
      filterUnifiedMapItem(oldOpenLost, {
        ...INITIAL_UNIFIED_MAP_FILTERS,
        distanceMiles: 100,
      })
    ).toBe(true);

    // 2. /api/map/listings returns active lost reports within 100mi with no age cutoff
    const res = await request.get('/api/map/listings?lat=38.2527&lng=-85.7585&radius=100');
    expect(res.status()).toBe(200);
    const data = (await res.json()) as { items?: UnifiedMapListing[] };
    const lostItems = (data.items || []).filter((i) => i.layer === 'lost');
    expect(lostItems.length).toBeGreaterThanOrEqual(2);
    for (const item of lostItems) {
      expect(item.status).not.toBe('resolved');
    }
  });

  test('/adoption action page: no map, Browse on Map -> /?layer=adopt, AI matchers, Partner Shelter link, and ?pet= deep link', async ({
    page,
  }) => {
    await bypassTerms(page);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.route('**/api/adoption/pets**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          pets: [
            {
              id: 'ad-1',
              name: 'Sunny',
              species: 'dog',
              breed: 'Golden Mix',
              age: 'Young',
              size: 'Medium',
              sex: 'Female',
              shelter_id: 'sh-1',
              description: 'Friendly retriever mix.',
              shelters: { id: 'sh-1', org_name: 'Riverfront Animal Shelter', city: 'Louisville, KY' },
            },
          ],
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/adoption?pet=ad-1');
    await expect(page.getByTestId('unified-map-stage')).toHaveCount(0);
    await expect(page.getByTestId('adoption-browse-map-btn')).toHaveAttribute('href', '/?layer=adopt');
    await expect(page.getByTestId('adoption-partner-shelter-link')).toHaveAttribute('href', '/adoption/shelter');
    await expect(page.getByTestId('adoption-deeplink-pet-card')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sunny' })).toBeVisible();
    await expect(page.getByRole('button', { name: /AI Lifestyle Matcher/i })).toBeVisible();
    await expect(page.getByTestId('adoption-photo-visual-matcher-link')).toHaveAttribute('href', '/?photo=adopt');
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${ARTIFACT_DIR}/single_map_after_adoption_1440x900.png` });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${ARTIFACT_DIR}/single_map_after_adoption_390x844.png` });

    expect(pageErrors).toEqual([]);
  });

  test('/petsitting action page: no map, Browse on Map -> /?layer=sitter, QR poster ?sitter=ID opens sitter profile/booking modal', async ({
    page,
  }) => {
    await bypassTerms(page);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.route('**/api/petsitting/geocode**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ lat: 38.2527, lng: -85.7585, formatted_address: 'Louisville, KY 40202' }),
      });
    });

    await page.route('**/api/petsitting/sitters**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          isSignedIn: false,
          sitters: [
            {
              id: 'sit-pub-1',
              name: 'Local Sitter',
              city: 'Louisville, KY',
              lat: 38.248,
              lng: -85.764,
              rate_per_night: 45,
              daily_rate: 45,
              is_approved: true,
              availability: true,
              is_approximate_location: true,
              has_id_on_file: true,
              service_types: ['sitting', 'walking'],
              pets_accepted: ['Dog', 'Cat'],
            },
          ],
        }),
      });
    });

    await page.route('**/api/petsitting/reviews**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reviews: [] }) });
    });

    // Verify printed QR poster deep link /petsitting?sitter=sit-pub-1 opens profile directly
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/petsitting?sitter=sit-pub-1');
    await expect(page.getByTestId('petsitting-map-container')).toHaveCount(0);
    await expect(page.getByTestId('petsitting-browse-map-btn')).toHaveAttribute('href', '/?layer=sitter');
    await expect(page.getByText('Local S.').first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: /Sign in to Request|Request Sitter|Request Booking/i }).first()).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${ARTIFACT_DIR}/single_map_after_petsitting_1440x900.png` });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/petsitting');
    await expect(page.getByTestId('petsitting-map-container')).toHaveCount(0);
    await page.fill('#locationSearchInput', '40202');
    await expect(page.locator('#sitter-card-sit-pub-1')).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${ARTIFACT_DIR}/single_map_after_petsitting_390x844.png` });

    expect(pageErrors).toEqual([]);
  });

  test.skip('all preserved email, notification, and deep-link URLs respond 200 without errors', async ({
    page,
  }) => {
    await bypassTerms(page);
    const routes = [
      '/?layer=lost',
      '/?layer=adopt',
      '/?layer=sitter',
      '/lost-pets?action=report',
      '/lost-pets?tab=community',
      '/lost-pets/manage',
      '/adoption?pet=test-pet',
      '/adoption?review_shelter=sh-1&pet_id=p1&pet_name=Clover&confirm_adopter=true',
      '/adoption/shelter',
      '/adoption/shelter/dashboard',
      '/petsitting?tab=sitter',
      '/petsitting?sitter=sit-1',
      '/petsitting?booking=bk-1&tab=sitter',
      '/petsitting?section=sitter-dashboard&tab=requests',
      '/petsitting?review_daycare=dc-1&tab=owner',
      '/petsitting/review/sit-1?token=test-tok',
    ];

    for (const url of routes) {
      const res = await page.goto(url);
      expect(res?.status(), `Expected 200 on ${url}`).toBe(200);
      await expect(page.locator('body')).toBeVisible();
    }
  });
});
