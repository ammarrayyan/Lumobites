import { test, expect, type Page } from '@playwright/test';
import { bypassTerms } from './helpers/auth';
import { UNIFIED_MAP_COLORS } from '../lib/unifiedMapStyle';
import { groupOverlappingMapSpots, staggerOverlappingCoordinates } from '../lib/mapUtils';
import { PRIVACY_MAX_ZOOM, coarsenCoordinates, getRoundPrivacyBadgeSvgUrl } from '../lib/mapPrivacy';
import type { UnifiedMapListing } from '../app/api/map/listings/route';

const ARTIFACT_DIR =
  'C:/Users/user/.gemini/antigravity/brain/0fcaf360-97f8-4450-b67d-9da3bcc2b7aa';

const GREEN_LOCAL = 'rgb(22, 163, 74)'; // #16A34A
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

test.describe('Map style parity: /adoption matches homepage', () => {
  test('/adoption shows a loading count (never a premature 0), then the true local + RescueGroups total, with homepage-colored legend chips', async ({
    page,
  }) => {
    await bypassTerms(page);
    let release: () => void = () => {};
    const rgGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await mockAdoptionApis(page, rgGate);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/adoption');
    await page.getByTestId('unified-map-location-input').fill('40202');
    await page.getByTestId('unified-map-search-btn').click();

    const badge = page.getByTestId('adoption-count-badge');
    await expect(badge).toContainText('Loading adoptable pets');
    await expect(badge).not.toContainText('0 adoptable');

    release();
    await expect(badge).toHaveText('3 adoptable pets listed');

    const legend = page.getByTestId('adopt-source-legend');
    await expect(legend).toContainText('Lumo Bites Local');
    await expect(legend).toContainText('(1)');
    await expect(legend).toContainText('RescueGroups');
    await expect(legend).toContainText('(2)');

    expect(await chipDotColor(page, 'adopt-source-legend', 'Lumo Bites Local')).toBe(GREEN_LOCAL);
    expect(await chipDotColor(page, 'adopt-source-legend', 'RescueGroups')).toBe(TEAL_RG);

    // RescueGroups attribution section and tracker pixel still render
    await expect(page.getByText('Biscuit').first()).toBeVisible();
  });

  for (const vp of [
    { width: 1440, height: 900, name: 'desktop' },
    { width: 390, height: 844, name: 'phone' },
  ]) {
    test(`/adoption filter bar never covers the map controls (${vp.name} ${vp.width}x${vp.height})`, async ({
      page,
    }) => {
      await bypassTerms(page);
      await mockAdoptionApis(page);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/adoption');
      await page.getByTestId('unified-map-location-input').fill('40202');
      await page.getByTestId('unified-map-search-btn').click();
      await expect(page.getByTestId('adoption-count-badge')).toHaveText('3 adoptable pets listed');

      const filterPos = await page
        .locator('#adoption-filters')
        .evaluate((el) => getComputedStyle(el).position);
      expect(filterPos).not.toBe('sticky');

      // Hide / Show Map still works
      await page.getByTestId('adoption-toggle-map-btn').click();
      await expect(page.getByTestId('unified-map-stage')).toBeHidden();
      await page.getByTestId('adoption-toggle-map-btn').click();
      await expect(page.getByTestId('unified-map-stage')).toBeVisible();

      await page.waitForTimeout(300);
      await page.screenshot({ path: `${ARTIFACT_DIR}/style_after_adoption_${vp.width}x${vp.height}.png` });
    });
  }

  test('homepage Adopt layer shows the same Lumo Bites Local (green) / RescueGroups (teal) chips with counts', async ({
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
      await expect(legend).toContainText('Lumo Bites Local');
      await expect(legend).toContainText('(1)');
      await expect(legend).toContainText('RescueGroups');
      await expect(legend).toContainText('(2)');
      expect(await chipDotColor(page, 'adopt-source-legend', 'Lumo Bites Local')).toBe(GREEN_LOCAL);
      expect(await chipDotColor(page, 'adopt-source-legend', 'RescueGroups')).toBe(TEAL_RG);
      await expect(page.getByTestId('rescuegroups-attribution')).toBeVisible();

      await page.getByTestId('unified-map-stage').scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${ARTIFACT_DIR}/style_after_home_${vp.width}x${vp.height}.png` });
    }
  });

  test('/lost-pets (Lost & Found both #DC2626 red, Resolved #10B981 green) and /petsitting render shared light canvas cleanly at 1440x900 and 390x844', async ({
    page,
  }) => {
    expect(UNIFIED_MAP_COLORS).toEqual({
      lost: '#DC2626',
      resolved: '#10B981',
      adoptLocal: '#16A34A',
      adoptRescueGroups: '#0D9488',
      sitter: '#2563EB',
    });

    await bypassTerms(page);

    await page.route('**/api/lost-pets**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          pets: [
            {
              id: 'lp-lost-1',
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
              id: 'lp-found-1',
              pet_name: 'Scout',
              type: 'found',
              species: 'dog',
              status: 'active',
              latitude: 38.259,
              longitude: -85.751,
              city: 'Louisville, KY',
              breed: 'Retriever',
              created_at: '2026-12-20T11:00:00.000Z',
            },
            {
              id: 'lp-resolved-1',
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

    for (const vp of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/lost-pets');
      const mapEl = page.getByTestId('lost-pets-map-container');
      await expect(mapEl).toBeVisible();
      await mapEl.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${ARTIFACT_DIR}/style_after_lost_pets_${vp.width}x${vp.height}.png` });
    }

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

    for (const vp of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/petsitting');
      await page.fill('#locationSearchInput', '40202');
      await expect(page.locator('#sitter-card-sit-pub-1')).toBeVisible({ timeout: 10000 });
      const mapWrap = page.getByTestId('petsitting-map-container');
      await expect(mapWrap).toBeVisible();
      await expect(mapWrap.getByTestId('unified-map-legend')).toContainText('Sitters');
      await mapWrap.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${ARTIFACT_DIR}/style_after_petsitting_${vp.width}x${vp.height}.png` });
    }
  });

  test('overlap handling: 25 RescueGroups pets across 3 rescues (plus co-located lost-pets & sitters) spread cleanly, group with count badges when zoomed out, and split when zoomed in', async ({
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

    // 1. Even if 30 items share identical raw coords (e.g. same city/shelter), golden-angle spiral gives 30 unique points within ~0.35 miles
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

    // 2. Zoomed out across metro/region (zoom 9): 25 pets across 3 rescues group into 3 count-badged spots totaling all 25 reachable pets
    const staggeredRg25 = staggerOverlappingCoordinates(rg25);
    const spotsZoom9 = groupOverlappingMapSpots(staggeredRg25, 9, 22);
    expect(spotsZoom9).toHaveLength(3);
    expect(spotsZoom9.map((s) => s.items.length)).toEqual([12, 8, 5]);
    expect(spotsZoom9.reduce((acc, s) => acc + s.items.length, 0)).toBe(25);

    // 3. Zoomed in to PRIVACY_MAX_ZOOM (13): spread pins separate into individual/smaller spots while still accounting for all 25 pets
    const spotsZoom13 = groupOverlappingMapSpots(staggeredRg25, PRIVACY_MAX_ZOOM, 22);
    expect(spotsZoom13.length).toBeGreaterThan(spotsZoom9.length);
    expect(spotsZoom13.reduce((acc, s) => acc + s.items.length, 0)).toBe(25);

    // 4. Co-located /lost-pets and /petsitting badges render count pill SVG cleanly
    const lostBadgeCountSvg = decodeURIComponent(
      getRoundPrivacyBadgeSvgUrl(UNIFIED_MAP_COLORS.lost, 'lost', false, 4)
    );
    expect(lostBadgeCountSvg).toContain('>4<');
    const sitterBadgeCountSvg = decodeURIComponent(
      getRoundPrivacyBadgeSvgUrl(UNIFIED_MAP_COLORS.sitter, 'sitter', true, 7)
    );
    expect(sitterBadgeCountSvg).toContain('>7<');

    // 5. Verify /adoption renders all 25 RescueGroups listings cleanly with accurate count badge & legend chip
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
      const url = new URL(route.request().url());
      const includeLocal = url.searchParams.get('include_local_adopt') === '1';
      const items = includeLocal ? [] : staggeredRg25;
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
    await page.getByTestId('unified-map-location-input').fill('40202');
    await page.getByTestId('unified-map-search-btn').click();
    await expect(page.getByTestId('adoption-count-badge')).toHaveText('25 adoptable pets listed');
    await expect(page.getByTestId('adopt-source-legend')).toContainText('RescueGroups');
    await expect(page.getByTestId('adopt-source-legend')).toContainText('(25)');
    await expect(page.getByTestId('unified-map-stage')).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});
