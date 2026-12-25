import { test, expect } from '@playwright/test';
import { createTestSessionToken, TEST_USER_EMAIL, bypassTerms } from './helpers/auth';
import {
  HALF_MILE_METERS,
  PRIVACY_CIRCLE_MIN_RADIUS_PX,
  PRIVACY_MAX_ZOOM,
  getRoundPrivacyBadgeSvgUrl,
  getVisiblePrivacyCircleRadiusMeters,
} from '../lib/mapPrivacy';

const ARTIFACT_DIR =
  'C:/Users/user/.gemini/antigravity/brain/0fcaf360-97f8-4450-b67d-9da3bcc2b7aa';

test.describe('Public API Privacy & Coarsened Coordinates', () => {
  test('unauthenticated /api/lost-pets, /api/petsitting/sitters, /api/adoption/pets omit PII, ZIP, and exact coords', async ({
    request,
  }) => {
    const [lpRes, sitRes, adoptRes] = await Promise.all([
      request.get('/api/lost-pets'),
      request.get('/api/petsitting/sitters?owner_email=spoofed@example.com'),
      request.get('/api/adoption/pets'),
    ]);

    expect(lpRes.ok()).toBe(true);
    const lpData = await lpRes.json();
    expect(Array.isArray(lpData.pets)).toBe(true);
    for (const pet of lpData.pets) {
      expect(pet.contact_email).toBeUndefined();
      expect(pet.contact_phone).toBeUndefined();
      expect(pet.zip).toBeUndefined();
      expect(pet.zip_code).toBeUndefined();
      expect(pet.is_approximate_location).toBe(true);
      if (pet.latitude !== null && pet.latitude !== undefined) {
        // Coarsened to 3 decimal places (~110m quantization around shifted centroid)
        expect(Math.round(pet.latitude * 1000) / 1000).toBe(pet.latitude);
        expect(Math.round(pet.longitude * 1000) / 1000).toBe(pet.longitude);
      }
      if (pet.city) {
        expect(pet.city).not.toMatch(/\b\d{5}(?:-\d{4})?\b/);
      }
    }

    expect(sitRes.ok()).toBe(true);
    const sitData = await sitRes.json();
    // Spoofing ?owner_email= without verified cookie/header must stay unauthenticated
    expect(sitData.isSignedIn).toBe(false);
    expect(Array.isArray(sitData.sitters)).toBe(true);
    for (const s of sitData.sitters) {
      expect(s.email).toBeUndefined();
      expect(s.zip).toBeUndefined();
      expect(s.phone_number).toBeNull();
      expect(s.name).toBe('Local Sitter');
      expect(s.is_approximate_location).toBe(true);
      if (s.lat !== null && s.lat !== undefined) {
        expect(Math.round(s.lat * 1000) / 1000).toBe(s.lat);
        expect(Math.round(s.lng * 1000) / 1000).toBe(s.lng);
      }
      if (s.city) {
        expect(s.city).not.toMatch(/\b[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,4}\b/i);
      }
    }

    expect(adoptRes.ok()).toBe(true);
    const adoptData = await adoptRes.json();
    expect(Array.isArray(adoptData.pets)).toBe(true);
    for (const p of adoptData.pets) {
      expect(p.zip).toBeUndefined();
      expect(p.adopted_by_email).toBeUndefined();
      if (p.shelters) {
        expect(p.shelters.email).toBeUndefined();
        expect(p.shelters.phone).toBeUndefined();
      }
    }
  });

  test('verified Capacitor/web session header keeps signed-in workflow while still coarsening residential coordinates', async ({
    request,
  }) => {
    const token = createTestSessionToken(TEST_USER_EMAIL);
    const sitRes = await request.get('/api/petsitting/sitters', {
      headers: { 'x-account-session': token },
    });

    expect(sitRes.ok()).toBe(true);
    const sitData = await sitRes.json();
    expect(sitData.isSignedIn).toBe(true);
    for (const s of sitData.sitters) {
      expect(s.zip).toBeUndefined();
      expect(s.is_approximate_location).toBe(true);
      expect(s.email).toBeUndefined();
    }
  });

  test('existing /lost-pets, /petsitting, /adoption pages and 390x844 phone home render cleanly', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 390, height: 844 });

    for (const route of ['/', '/lost-pets', '/petsitting', '/adoption']) {
      await page.goto(route);
      await page.waitForLoadState('domcontentloaded');
      await expect(page.locator('body')).toBeVisible();
    }

    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    await page.screenshot({ path: `${ARTIFACT_DIR}/commit1_phone_after_390x844.png` });
  });

  test('/api/map/listings enforces ~0.5-mile coarsened coordinates for Lost & Sitter privacy circles', async ({
    request,
  }) => {
    const res = await request.get('/api/map/listings?q=Lexington&radius=50');
    expect(res.status()).toBe(200);
    const data = await res.json();
    expect(Array.isArray(data.items)).toBe(true);

    for (const item of data.items) {
      if (item.layer === 'lost' || item.layer === 'sitter') {
        expect(item.isApproximateLocation).toBe(true);
        if (item.lat !== null && item.lng !== null) {
          expect(Number(item.lat.toFixed(3))).toBe(item.lat);
          expect(Number(item.lng.toFixed(3))).toBe(item.lng);
        }
      }
    }
  });

  test('privacy polish helpers enforce zoom cap, min 18px screen circle radius, and centered round badges', () => {
    expect(PRIVACY_MAX_ZOOM).toBeGreaterThanOrEqual(13);
    expect(PRIVACY_MAX_ZOOM).toBeLessThanOrEqual(14);
    expect(PRIVACY_CIRCLE_MIN_RADIUS_PX).toBe(18);

    // At zoom 13, 805m exceeds 18px on screen so true ~0.5-mile radius is preserved
    const zoomedInRadius = getVisiblePrivacyCircleRadiusMeters(38.25, 13);
    expect(zoomedInRadius).toBe(HALF_MILE_METERS);

    // When zoomed far out (zoom 4), radius expands to maintain >= 18px screen radius
    const zoomedOutRadius = getVisiblePrivacyCircleRadiusMeters(38.25, 4);
    const metersPerPxZoom4 =
      (156543.03392 * Math.cos((38.25 * Math.PI) / 180)) / Math.pow(2, 4);
    expect(zoomedOutRadius).toBeGreaterThan(HALF_MILE_METERS * 10);
    expect(zoomedOutRadius / metersPerPxZoom4).toBeGreaterThanOrEqual(PRIVACY_CIRCLE_MIN_RADIUS_PX - 0.1);

    // Round badge SVGs must be centered circles with icons, never teardrop pointers
    const lostBadge = decodeURIComponent(getRoundPrivacyBadgeSvgUrl('#DC2626', 'lost', false));
    const sitterBadge = decodeURIComponent(getRoundPrivacyBadgeSvgUrl('#2563EB', 'sitter', true));
    expect(lostBadge).toContain('viewBox="0 0 36 36"');
    expect(lostBadge).toContain('<circle');
    expect(sitterBadge).toContain('viewBox="0 0 36 36"');
    expect(sitterBadge).toContain('#2563EB');
  });

  test('map privacy polish: 1440x900 desktop ZIP search, 390x844 phone ZIP search, and legacy /lost-pets & /petsitting render cleanly', async ({
    page,
  }) => {
    await bypassTerms(page);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.route('**/api/petsitting/geocode**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          lat: 38.2527,
          lng: -85.7585,
          city: 'Louisville',
          state: 'KY',
          formatted_address: 'Louisville, KY 40202',
        }),
      });
    });

    await page.route('**/api/map/listings**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          appliedRadius: 25,
          widenedFrom: null,
          items: [
            {
              id: 'lost-1',
              layer: 'lost',
              title: 'Lost Beagle',
              subtitle: 'Dog • Friendly • Reward',
              species: 'dog',
              petType: 'lost',
              status: 'lost',
              city: 'Louisville, KY',
              lat: 38.253,
              lng: -85.758,
              photo: null,
              href: '/lost-pets?pet=1',
              ctaLabel: 'I saw this pet',
              source: 'lost_pets',
              isApproximateLocation: true,
              distance: 1.2,
              updatedAt: '2026-12-20T12:00:00.000Z',
            },
            {
              id: 'sitter-1',
              layer: 'sitter',
              title: 'Local Sitter',
              subtitle: 'Pet Sitting • ID-checked',
              species: 'both',
              city: 'Louisville, KY',
              lat: 38.248,
              lng: -85.764,
              photo: null,
              href: '/petsitting?sitter=1',
              ctaLabel: 'Request sitter',
              source: 'sitters',
              isIdChecked: true,
              isApproximateLocation: true,
              distance: 1.8,
              updatedAt: '2026-12-20T12:00:00.000Z',
            },
            {
              id: 'adopt-local-1',
              layer: 'adopt',
              title: 'Sunny',
              subtitle: 'Dog • Local Shelter',
              species: 'dog',
              city: 'Louisville, KY',
              shelterName: 'Riverfront Animal Shelter',
              lat: 38.258,
              lng: -85.749,
              photo: null,
              href: '/adoption?pet=1',
              ctaLabel: 'Meet this pet',
              source: 'adoption_pets',
              isApproximateLocation: false,
              distance: 2.1,
              updatedAt: '2026-12-20T12:00:00.000Z',
            },
          ],
        }),
      });
    });

    // Desktop 1440x900 ZIP search + screenshot
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    const desktopInput = page.locator('[data-testid="unified-map-location-input"]:visible').first();
    await desktopInput.fill('40202');
    await page.locator('[data-testid="unified-map-search-btn"]:visible').first().click();
    await expect(page.getByText('2 pets and 1 sitter').first()).toBeVisible({ timeout: 10000 });
    await page.locator('[data-testid="unified-map-stage"]:visible').first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${ARTIFACT_DIR}/privacy_polish_1440x900.png` });

    // Legacy /lost-pets and /petsitting maps at 1440x900
    for (const route of ['/lost-pets', '/petsitting']) {
      await page.goto(route);
      await page.waitForLoadState('domcontentloaded');
      await expect(page.locator('body')).toBeVisible();
    }

    // Phone 390x844 ZIP search + screenshot
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    const phoneInput = page.locator('[data-testid="unified-map-location-input"]:visible').first();
    await phoneInput.fill('40202');
    await page.locator('[data-testid="unified-map-search-btn"]:visible').first().click();
    await expect(page.getByText('2 pets and 1 sitter').first()).toBeVisible({ timeout: 10000 });
    await page.locator('[data-testid="unified-map-stage"]:visible').first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${ARTIFACT_DIR}/privacy_polish_390x844.png` });

    expect(pageErrors).toEqual([]);
  });
});
