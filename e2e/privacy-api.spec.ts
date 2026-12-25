import { test, expect } from '@playwright/test';
import { createTestSessionToken, TEST_USER_EMAIL, bypassTerms } from './helpers/auth';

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
});
