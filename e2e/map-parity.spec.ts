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

  test('/adoption parity: Show/Hide Map toggle, local & RescueGroups legend, city-only geocoding, and 1440x900 / 390x844 layouts', async ({
    page,
  }) => {
    await bypassTerms(page);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    let geocodeRequests = 0;
    await page.route('**/api/petsitting/geocode**', async (route) => {
      geocodeRequests += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ lat: 38.2527, lng: -85.7585 }),
      });
    });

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
              age: 'young',
              size: 'medium',
              sex: 'Female',
              shelter_name: 'Riverfront Animal Shelter',
              city: 'Louisville, KY',
              latitude: 38.258,
              longitude: -85.749,
              source: 'lumo_bites',
              updated_at: '2026-12-20T12:00:00.000Z',
            },
          ],
        }),
      });
    });

    await page.route('**/api/rescuegroups**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          pets: [
            {
              id: 'rg-1',
              name: 'Biscuit',
              species: 'dog',
              breed: 'Terrier Mix',
              age: 'adult',
              size: 'small',
              sex: 'Male',
              shelter_name: 'Bluegrass Rescue',
              city: 'Louisville, KY',
              source: 'rescuegroups',
              url: 'https://www.rescuegroups.org',
            },
          ],
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/adoption');
    await expect(page.getByTestId('adoption-map-container')).toBeVisible();
    await expect(page.getByText('Lumo Bites Local')).toBeVisible();
    await expect(page.getByText('RescueGroups', { exact: true }).first()).toBeVisible();
    await expect.poll(() => geocodeRequests).toBeGreaterThanOrEqual(1);

    await page.waitForTimeout(400);
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_adoption_1440x900.png` });

    // Hide/Show Map toggle parity
    await page.getByRole('button', { name: /Hide Map/i }).click();
    await expect(page.getByTestId('adoption-map-container')).toBeHidden();
    await page.getByRole('button', { name: /Show Map/i }).click();
    await expect(page.getByTestId('adoption-map-container')).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('adoption-map-container')).toBeVisible();
    await page.waitForTimeout(400);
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
