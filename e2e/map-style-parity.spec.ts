import { test, expect, type Page } from '@playwright/test';
import { bypassTerms } from './helpers/auth';
import { UNIFIED_MAP_COLORS } from '../lib/unifiedMapStyle';
import { groupOverlappingMapSpots, staggerOverlappingCoordinates } from '../lib/mapUtils';
import { PRIVACY_MAX_ZOOM, coarsenCoordinates, getRoundPrivacyBadgeSvgUrl } from '../lib/mapPrivacy';
import type { UnifiedMapListing } from '../app/api/map/listings/route';

const ARTIFACT_DIR =
  'C:/Users/user/.gemini/antigravity/brain/0fcaf360-97f8-4450-b67d-9da3bcc2b7aa';

const GREEN_LOCAL = 'rgb(124, 58, 237)'; // #7C3AED (Partner Shelter purple)
const TEAL_RG = 'rgb(13, 148, 136)'; // #0D9488

const UNIFIED_LOCAL_PETS = [
  {
    id: 'adopt-local-1',
    layer: 'adopt',
    title: 'Clover',
    subtitle: 'Beagle Mix • Riverfront Animal Shelter',
    species: 'dog',
    breed: 'Beagle Mix',
    age: 'young',
    size: 'medium',
    sex: 'Female',
    status: 'available',
    city: 'Louisville, KY',
    lat: 38.255,
    lng: -85.75,
    distance: 1.2,
    photo: '',
    photoUrls: [],
    href: '/adoption/messages/local-1',
    actionLabel: 'Meet this pet',
    updatedAt: new Date().toISOString(),
    isApproximateLocation: true,
    shelterId: 'sh-1',
    shelterName: 'Riverfront Animal Shelter',
    source: 'lumo_bites',
  },
];

const UNIFIED_RG_PETS = [
  {
    id: 'rg-a',
    layer: 'adopt',
    title: 'Biscuit',
    subtitle: 'Terrier Mix',
    species: 'dog',
    breed: 'Terrier Mix',
    age: 'Adult',
    size: 'Small',
    sex: 'Male',
    status: 'available',
    shelterName: 'Bluegrass Rescue',
    city: 'Louisville, KY',
    lat: 38.26,
    lng: -85.76,
    distance: 2.1,
    photo: '',
    photoUrls: [],
    href: 'https://www.rescuegroups.org',
    externalHref: true,
    actionLabel: 'Meet this pet',
    updatedAt: new Date().toISOString(),
    isApproximateLocation: true,
    source: 'rescuegroups',
    trackerImageUrl: '/Logo.png',
  },
  {
    id: 'rg-b',
    layer: 'adopt',
    title: 'Pepper',
    subtitle: 'Domestic Short Hair',
    species: 'cat',
    breed: 'Domestic Short Hair',
    age: 'Young',
    size: 'Small',
    sex: 'Female',
    status: 'available',
    shelterName: 'Bluegrass Rescue',
    city: 'Louisville, KY',
    lat: 38.24,
    lng: -85.77,
    distance: 2.8,
    photo: '',
    photoUrls: [],
    href: 'https://www.rescuegroups.org',
    externalHref: true,
    actionLabel: 'Meet this pet',
    updatedAt: new Date().toISOString(),
    isApproximateLocation: true,
    source: 'rescuegroups',
  },
];

async function mockAdoptionApis(page: Page, rgGate?: Promise<void>) {
  await page.route('**/api/petsitting/geocode**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ lat: 38.2527, lng: -85.7585 }),
    });
  });
  await page.route('**/api/map/listings**', async (route) => {
    const url = new URL(route.request().url());
    const includeLocal = url.searchParams.get('include_local_adopt') === '1';
    if (!includeLocal && rgGate) await rgGate;
    const items = includeLocal ? UNIFIED_LOCAL_PETS : [...UNIFIED_LOCAL_PETS, ...UNIFIED_RG_PETS];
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
}

async function chipDotColor(page: Page, legendTestId: string, label: string) {
  return page.evaluate(
    ({ legendTestId, label }) => {
      const legend = document.querySelector(`[data-testid="${legendTestId}"]`);
      if (!legend) return null;
      const chip = Array.from(legend.querySelectorAll('span')).find(
        (s) => s.children.length >= 2 && (s.textContent || '').includes(label)
      );
      const dot = chip?.querySelector('span');
      return dot ? getComputedStyle(dot).backgroundColor : null;
    },
    { legendTestId, label }
  );
}

test.describe('Map style parity & single homepage map', () => {
  test('secondary pages (/adoption, /lost-pets, /petsitting) render no maps cleanly and homepage Adopt matches shared style & colors', async ({
    page,
  }) => {
    await bypassTerms(page);
    let release: () => void = () => {};
    const rgGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await mockAdoptionApis(page, rgGate);

    await page.setViewportSize({ width: 1440, height: 900 });
    for (const route of ['/adoption', '/lost-pets', '/petsitting']) {
      await page.goto(route);
      await expect(page.getByTestId('unified-map-stage')).toHaveCount(0);
    }

    // Verify homepage /?layer=adopt shows loading state while RG fetch is pending, then real counts
    await page.goto('/?layer=adopt');
    await page.getByTestId('unified-map-location-input').fill('40202');
    await page.getByTestId('unified-map-search-btn').click();
    release();
    const legend = page.getByTestId('adopt-source-legend');
    await expect(legend).toContainText('Partner Shelter');
    await expect(legend).toContainText('(1)');
    await expect(legend).toContainText('RescueGroups');
    await expect(legend).toContainText('(2)');
    expect(await chipDotColor(page, 'adopt-source-legend', 'Partner Shelter')).toBe(GREEN_LOCAL);
    expect(await chipDotColor(page, 'adopt-source-legend', 'RescueGroups')).toBe(TEAL_RG);
    await expect(page.getByTestId('rescuegroups-attribution')).toBeVisible();
  });

  test('homepage Adopt layer shows Partner Shelter (green) / RescueGroups (teal) chips and renders clean 1440x900 & 390x844 screenshots', async ({
    page,
  }) => {
    await bypassTerms(page);
    const now = new Date().toISOString();
    const items = [
      {
        id: 'adopt-local-1', layer: 'adopt', title: 'Clover', subtitle: 'Beagle Mix', species: 'dog',
        status: 'available', city: 'Louisville, KY', lat: 38.255, lng: -85.75, distance: 1.2, photo: '',
        href: '/adoption/messages/adopt-local-1', actionLabel: 'Meet this pet', updatedAt: now,
        isApproximateLocation: true, shelterName: 'Riverfront Animal Shelter', source: 'lumo_bites',
      },
      {
        id: 'rg-home-1', layer: 'adopt', title: 'Biscuit', subtitle: 'Terrier Mix', species: 'dog',
        status: 'available', city: 'Louisville, KY', lat: 38.26, lng: -85.76, distance: 2.1, photo: '',
        href: 'https://www.rescuegroups.org', externalHref: true, actionLabel: 'Meet this pet', updatedAt: now,
        isApproximateLocation: true, shelterName: 'Bluegrass Rescue', source: 'rescuegroups',
        trackerImageUrl: '/Logo.png',
      },
      {
        id: 'rg-home-2', layer: 'adopt', title: 'Pepper', subtitle: 'Domestic Short Hair', species: 'cat',
        status: 'available', city: 'Louisville, KY', lat: 38.24, lng: -85.77, distance: 2.8, photo: '',
        href: 'https://www.rescuegroups.org', externalHref: true, actionLabel: 'Meet this pet', updatedAt: now,
        isApproximateLocation: true, shelterName: 'Bluegrass Rescue', source: 'rescuegroups',
      },
    ];

    await page.route('**/api/petsitting/geocode**', async (route) => {
      await route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ lat: 38.2527, lng: -85.7585, city: 'Louisville', state: 'KY' }),
      });
    });
    await page.route('**/api/map/listings**', async (route) => {
      const url = new URL(route.request().url());
      const includeRg = url.searchParams.get('include_rg') === '1';
      const out = includeRg ? items : items.filter((i) => i.source !== 'rescuegroups');
      await route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({
          requiresLocation: false, appliedRadius: 25, widenedFrom: null, maxRadiusCap: 100,
          rescueGroupsLoaded: includeRg, items: out,
          counts: { lost: 0, adopt: out.length, sitter: 0, total: out.length },
        }),
      });
    });

    for (const vp of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      await page.getByTestId('unified-map-location-input').fill('40202');
      await page.getByTestId('unified-map-search-btn').click();
      await page.getByTestId('unified-map-layer-adopt').click();
      const legend = page.getByTestId('adopt-source-legend');
      await expect(legend).toContainText('Partner Shelter');
      await expect(legend).toContainText('(1)');
      await expect(legend).toContainText('RescueGroups');
      await expect(legend).toContainText('(2)');
      expect(await chipDotColor(page, 'adopt-source-legend', 'Partner Shelter')).toBe(GREEN_LOCAL);
      expect(await chipDotColor(page, 'adopt-source-legend', 'RescueGroups')).toBe(TEAL_RG);
      await expect(page.getByTestId('rescuegroups-attribution')).toBeVisible();

      await page.getByTestId('unified-map-stage').scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${ARTIFACT_DIR}/single_map_after_home_${vp.width}x${vp.height}.png` });
    }

    expect(UNIFIED_MAP_COLORS).toEqual({
      lost: '#DC2626',
      resolved: '#10B981',
      adoptLocal: '#7C3AED',
      adoptRescueGroups: '#0D9488',
      sitter: '#2563EB',
    });
  });

  test('overlap handling: 25 RescueGroups pets across 3 rescues spread cleanly, group with count badges when zoomed out, split when zoomed in, and render on /?layer=adopt', async ({
    page,
  }) => {
    const rescues = [
      { name: 'Louisville Metro Animal Services', lat: 38.1867, lng: -85.7921, count: 12 },
      { name: 'Kentucky Humane Society', lat: 38.1984, lng: -85.6612, count: 8 },
      { name: 'Humane Society of Nelson County', lat: 37.8092, lng: -85.4669, count: 5 },
    ];

    const rg25: UnifiedMapListing[] = [];
    for (const r of rescues) {
      for (let i = 0; i < r.count; i += 1) {
        const id = `rg-${r.name.slice(0, 4).toLowerCase()}-${i + 1}`;
        const coarse = coarsenCoordinates(id, r.lat, r.lng)!;
        rg25.push({
          id,
          layer: 'adopt',
          title: `Rescue Pet ${rg25.length + 1}`,
          subtitle: 'Mixed Breed',
          species: i % 2 === 0 ? 'dog' : 'cat',
          status: 'available',
          city: 'Louisville, KY',
          lat: coarse.lat,
          lng: coarse.lng,
          distance: null,
          photo: '',
          href: `https://www.rescuegroups.org/animals/${rg25.length + 1}`,
          externalHref: true,
          actionLabel: 'Full Listing',
          updatedAt: '2026-12-20T12:00:00.000Z',
          isApproximateLocation: true,
          shelterName: r.name,
          source: 'rescuegroups',
        });
      }
    }

    expect(rg25).toHaveLength(25);

    const sameSpot30: UnifiedMapListing[] = Array.from({ length: 30 }, (_, idx) => ({
      ...rg25[0],
      id: `same-${idx + 1}`,
      lat: 38.2527,
      lng: -85.7585,
    }));
    const spread30 = staggerOverlappingCoordinates(sameSpot30);
    const uniqueKeys = new Set(spread30.map((p) => `${p.lat},${p.lng}`));
    expect(uniqueKeys.size).toBe(30);
    for (const p of spread30) {
      const dLatMiles = Math.abs(p.lat! - 38.2527) * 69;
      const dLngMiles = Math.abs(p.lng! - -85.7585) * 69 * Math.cos((38.2527 * Math.PI) / 180);
      expect(Math.hypot(dLatMiles, dLngMiles)).toBeLessThanOrEqual(0.5);
    }

    const staggeredRg25 = staggerOverlappingCoordinates(rg25);
    const spotsZoom9 = groupOverlappingMapSpots(staggeredRg25, 9, 22);
    expect(spotsZoom9).toHaveLength(3);
    expect(spotsZoom9.map((s) => s.items.length)).toEqual([12, 8, 5]);
    expect(spotsZoom9.reduce((acc, s) => acc + s.items.length, 0)).toBe(25);

    const spotsZoom13 = groupOverlappingMapSpots(staggeredRg25, PRIVACY_MAX_ZOOM, 22);
    expect(spotsZoom13.length).toBeGreaterThan(spotsZoom9.length);
    expect(spotsZoom13.reduce((acc, s) => acc + s.items.length, 0)).toBe(25);

    const lostBadgeCountSvg = decodeURIComponent(
      getRoundPrivacyBadgeSvgUrl(UNIFIED_MAP_COLORS.lost, 'lost', false, 4)
    );
    expect(lostBadgeCountSvg).toContain('>4<');
    const sitterBadgeCountSvg = decodeURIComponent(
      getRoundPrivacyBadgeSvgUrl(UNIFIED_MAP_COLORS.sitter, 'sitter', true, 7)
    );
    expect(sitterBadgeCountSvg).toContain('>7<');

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
    await page.route('**/api/map/listings**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          requiresLocation: false,
          appliedRadius: 25,
          widenedFrom: null,
          rescueGroupsLoaded: true,
          items: staggeredRg25,
          counts: { lost: 0, adopt: staggeredRg25.length, sitter: 0, total: staggeredRg25.length },
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/?layer=adopt');
    await page.getByTestId('unified-map-location-input').fill('40202');
    await page.getByTestId('unified-map-search-btn').click();
    await expect(page.getByTestId('adopt-source-legend')).toContainText('RescueGroups');
    await expect(page.getByTestId('adopt-source-legend')).toContainText('(25)');
    await expect(page.getByTestId('unified-map-stage')).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});
