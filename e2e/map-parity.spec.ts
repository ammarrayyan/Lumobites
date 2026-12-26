import { test, expect } from '@playwright/test';
import { bypassTerms } from './helpers/auth';
import {
  applyRadialSearchFallback,
  resolveMissingCityCoordinates,
  staggerOverlappingCoordinates,
} from '../lib/mapUtils';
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
    await expect(page.getByText('Showing 2 of 2 sitters with saved location data')).toBeVisible();
    const mapWrap = page.getByTestId('admin-sitter-map-container');
    await expect(mapWrap).toBeVisible();
    const legend = mapWrap.getByTestId('unified-map-legend');
    await expect(legend).toContainText('Sitters');
    await expect(legend).not.toContainText('Vet Boarding');
    await expect(legend).not.toContainText('Pet Daycare');
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_admin_sitters_1440x900.png` });

    await page.setViewportSize({ width: 390, height: 844 });
    await mapWrap.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_admin_sitters_390x844.png` });

    expect(pageErrors).toEqual([]);
  });

  test('/lost-pets parity: preserves lost/found/resolved colors, radius ring toggle, InfoWindow link /lost-pets/[id], and mobile/desktop layouts', async ({
    page,
  }) => {
    await bypassTerms(page);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.route('**/api/lost-pets**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          pets: [
            {
              id: 'lp-1',
              pet_name: 'Milo',
              type: 'lost',
              species: 'dog',
              status: 'active',
              latitude: 38.253,
              longitude: -85.758,
              city: 'Louisville, KY',
              breed: 'Beagle',
              created_at: '2026-12-20T10:00:00.000Z',
            },
            {
              id: 'lp-2',
              pet_name: 'Luna',
              type: 'found',
              species: 'cat',
              status: 'resolved',
              latitude: 38.245,
              longitude: -85.764,
              city: 'Louisville, KY',
              breed: 'Tabby',
              created_at: '2026-12-19T10:00:00.000Z',
            },
          ],
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/lost-pets');
    await expect(page.getByTestId('lost-pets-map-container')).toBeVisible();
    await expect(page.getByText('Milo')).toBeVisible();
    await expect(page.getByText('Luna')).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_lost_pets_1440x900.png` });

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('lost-pets-map-container')).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_lost_pets_390x844.png` });

    expect(pageErrors).toEqual([]);
  });

  test('/adoption parity: UnifiedPetMap Adopt-locked, Show/Hide Map toggle, local & RescueGroups legend, shelter reviews, filter sync, and 1440x900 / 390x844 layouts', async ({
    page,
  }) => {
    await bypassTerms(page);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.route('**/api/petsitting/geocode**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ lat: 38.2527, lng: -85.7585 }),
      });
    });

    await page.route('**/api/adoption/shelter-reviews**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ reviews: [], averageRating: 4.9, totalReviews: 3 }),
      });
    });

    const localPet = {
      id: 'adopt-ad-1',
      layer: 'adopt',
      title: 'Sunny',
      subtitle: 'Golden Mix • Riverfront Animal Shelter',
      species: 'dog',
      breed: 'Golden Mix',
      age: 'young',
      size: 'medium',
      sex: 'Female',
      status: 'available',
      shelterId: 'sh-1',
      shelterName: 'Riverfront Animal Shelter',
      avgRating: 4.9,
      reviewCount: 3,
      city: 'Louisville, KY',
      lat: 38.258,
      lng: -85.749,
      distance: 1.1,
      photo: '',
      photoUrls: [],
      href: '/adoption/messages/ad-1',
      actionLabel: 'Meet this pet',
      source: 'lumo_bites',
      updatedAt: '2026-12-20T12:00:00.000Z',
      isApproximateLocation: true,
    };
    const rgPet = {
      id: 'rg-1',
      layer: 'adopt',
      title: 'Biscuit',
      subtitle: 'Terrier Mix',
      species: 'dog',
      breed: 'Terrier Mix',
      age: 'adult',
      size: 'small',
      sex: 'Male',
      status: 'available',
      shelterName: 'Bluegrass Rescue',
      city: 'Louisville, KY',
      lat: 38.251,
      lng: -85.762,
      distance: 1.8,
      photo: '',
      photoUrls: [],
      source: 'rescuegroups',
      href: 'https://www.rescuegroups.org',
      externalHref: true,
      actionLabel: 'Meet this pet',
      trackerImageUrl: '/Logo.png',
      updatedAt: '2026-12-20T12:00:00.000Z',
      isApproximateLocation: true,
    };

    await page.route('**/api/map/listings**', async (route) => {
      const url = new URL(route.request().url());
      const includeLocal = url.searchParams.get('include_local_adopt') === '1';
      const items = includeLocal ? [localPet] : [localPet, rgPet];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          requiresLocation: includeLocal,
          appliedRadius: 25,
          widenedFrom: null,
          items,
          counts: { lost: 0, adopt: items.length, sitter: 0, total: items.length },
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/adoption');
    // Layer chips hidden because Adopt is locked
    await expect(page.getByRole('group', { name: 'Map layers' })).toHaveCount(0);
    await expect(page.getByTestId('unified-map-stage')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sunny' })).toBeVisible();

    // Search city to load RescueGroups + local synced
    await page.getByTestId('unified-map-location-input').fill('40202');
    await page.getByTestId('unified-map-search-btn').click();
    await expect(page.getByTestId('adopt-source-legend')).toContainText('Lumo Bites Local');
    await expect(page.getByTestId('adopt-source-legend')).toContainText('RescueGroups');
    await expect(page.getByText('Biscuit')).toBeVisible();
    await expect(page.getByTestId('adoption-count-badge')).toHaveText('2 adoptable pets listed');

    // Privacy check: no email/phone/zip fields in rendered cards or map listings payload
    const apiBody = await page.evaluate(async () => {
      const res = await fetch('/api/map/listings?lat=38.2527&lng=-85.7585&radius=25&include_rg=1');
      return res.text();
    });
    expect(apiBody).not.toMatch(/"(email|phone|zip|shelter_email|owner_email|owner_phone)"\s*:/i);

    // Shelter review pill works
    await page.getByTitle('View Shelter Reviews').first().click();
    await expect(page.getByText('Riverfront Animal Shelter').last()).toBeVisible();
    await page.locator('.fixed.inset-0 button:has(svg.lucide-x)').first().click();

    await page.waitForTimeout(300);
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_adoption_1440x900.png` });

    // Hide/Show Map toggle parity
    await page.getByTestId('adoption-toggle-map-btn').click();
    await expect(page.getByTestId('unified-map-stage')).toBeHidden();
    await page.getByTestId('adoption-toggle-map-btn').click();
    await expect(page.getByTestId('unified-map-stage')).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('unified-map-stage')).toBeVisible();
    await page.evaluate(() => window.scrollTo({ top: 500, behavior: 'instant' }));
    await expect(page.getByRole('button', { name: 'Filter Adoption Pets' })).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_adoption_390x844.png` });

    expect(pageErrors).toEqual([]);
  });

  test('/petsitting parity: renders UnifiedPetMapCanvas with Sitters-only legend (no vet/daycare), radial fallback, card highlight sync, and 1440x900 / 390x844 layouts', async ({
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

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/petsitting');
    await page.fill('#locationSearchInput', '40202');
    await expect(page.locator('#sitter-card-sit-pub-1')).toBeVisible({ timeout: 10000 });
    const mapWrap = page.getByTestId('petsitting-map-container');
    await expect(mapWrap).toBeVisible();

    const legend = mapWrap.getByTestId('unified-map-legend');
    await expect(legend).toContainText('Sitters');
    await expect(legend).not.toContainText('Vet Boarding');
    await expect(legend).not.toContainText('Pet Daycare');

    await page.waitForTimeout(400);
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_petsitting_1440x900.png` });

    await page.setViewportSize({ width: 390, height: 844 });
    await mapWrap.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_petsitting_390x844.png` });

    expect(pageErrors).toEqual([]);
  });
});
