import { test, expect } from '@playwright/test';
import { bypassTerms } from './helpers/auth';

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
    subtitle: 'Beagle • Bluegrass Rescue',
    species: 'dog',
    status: 'available',
    city: 'Lexington, KY',
    lat: 38.055,
    lng: -84.492,
    distance: 3.1,
    photo: '',
    href: '/adoption/messages/adopt-1',
    actionLabel: 'Meet this pet',
    updatedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    isApproximateLocation: true,
    shelterName: 'Bluegrass Rescue',
    shelterId: 'shelter-1',
    source: 'lumo_bites',
  },
  {
    id: 'sitter-1',
    layer: 'sitter',
    title: 'Maya R.',
    subtitle: 'ID-checked Sitter • Lexington, KY',
    species: 'dog',
    status: 'available',
    city: 'Lexington, KY',
    lat: 38.031,
    lng: -84.515,
    distance: 1.8,
    photo: '',
    href: '/petsitting?sitter=sitter-1',
    actionLabel: 'Request sitter',
    updatedAt: null,
    createdAt: null,
    isApproximateLocation: true,
    isIdChecked: true,
    pricePerNight: 40,
    rating: 4.9,
    serviceTypes: ['boarding', 'dropins'],
    blockedDates: [],
  },
];

test.describe('Phone & App One-Map Homepage (mobileHomepageMap ON)', () => {
  test('390x844 shows compact hero, search, 3 stacked CTAs above lazy-loaded map, then layer pills & list without horizontal overflow', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 390, height: 844 });

    const mapsJsRequests: string[] = [];
    const mapApiRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('maps.googleapis.com')) mapsJsRequests.push(url);
      if (url.includes('/api/map/listings')) mapApiRequests.push(url);
    });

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

    await expect(page.getByTestId('mobile-home-map-section')).toBeVisible();
    await expect(page.getByTestId('desktop-home-map-section')).toHaveCount(0);
    await expect(page.getByTestId('mobile-back-to-map-pill')).toHaveCount(0);

    // Zero Google Maps or /api/map/listings requests on initial un-scrolled load
    expect(mapsJsRequests).toHaveLength(0);
    expect(mapApiRequests).toHaveLength(0);
    await expect(page.getByTestId('mobile-load-live-map-btn')).toBeVisible();

    // Check vertical order, inline round location-target button, & above-fold chips + map visibility at 390x844
    await expect(page.getByRole('button', { name: 'Use my location' })).toBeVisible();
    const geometry = await page.evaluate(() => {
      const h1 = document.querySelector('[data-testid="mobile-home-map-section"] h1') as HTMLElement;
      const input = document.querySelector('[data-testid="unified-map-location-input"]') as HTMLElement;
      const locateBtn = document.querySelector('[data-testid="unified-map-locate-btn"]') as HTMLElement;
      const searchBtn = document.querySelector('[data-testid="unified-map-search-btn"]') as HTMLElement;
      const aiInput = document.querySelector('[data-testid="unified-ai-search-input"]') as HTMLElement;
      const actions = document.querySelector('[data-testid="mobile-home-action-buttons"]') as HTMLElement;
      const reportBtn = document.querySelector('[data-testid="mobile-home-report-lost-btn"]') as HTMLElement;
      const sitterBtn = document.querySelector('[data-testid="mobile-home-become-sitter-btn"]') as HTMLElement;
      const joinBtn = document.querySelector('[data-testid="mobile-home-join-free-btn"]') as HTMLElement;
      const mapStage = document.querySelector('[data-testid="unified-map-stage"]') as HTMLElement;
      const layers = document.querySelector('[aria-label="Map layers"]') as HTMLElement;
      const scanLink = document.querySelector('[data-testid="mobile-map-scan-food-link"]') as HTMLElement;
      return {
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        h1Top: h1.getBoundingClientRect().top,
        inputTop: input.getBoundingClientRect().top,
        locateTop: locateBtn.getBoundingClientRect().top,
        locateWidth: Math.round(locateBtn.getBoundingClientRect().width),
        locateHeight: Math.round(locateBtn.getBoundingClientRect().height),
        searchBtnTop: searchBtn.getBoundingClientRect().top,
        aiInputTop: aiInput.getBoundingClientRect().top,
        actionsTop: actions.getBoundingClientRect().top,
        reportHeight: Math.round(reportBtn.getBoundingClientRect().height),
        reportWidth: Math.round(reportBtn.getBoundingClientRect().width),
        reportBg: window.getComputedStyle(reportBtn).backgroundColor,
        reportBgImage: window.getComputedStyle(reportBtn).backgroundImage,
        sitterTop: Math.round(sitterBtn.getBoundingClientRect().top),
        joinTop: Math.round(joinBtn.getBoundingClientRect().top),
        sitterWidth: Math.round(sitterBtn.getBoundingClientRect().width),
        joinWidth: Math.round(joinBtn.getBoundingClientRect().width),
        mapTop: Math.round(mapStage.getBoundingClientRect().top),
        layersTop: layers.getBoundingClientRect().top,
        layersBottom: Math.round(layers.getBoundingClientRect().bottom),
        scanLinkTop: scanLink.getBoundingClientRect().top,
        scanLinkHeight: Math.round(scanLink.getBoundingClientRect().height),
      };
    });

    expect(geometry.overflowX).toBe(false);
    expect(geometry.h1Top).toBeLessThan(geometry.inputTop);
    expect(geometry.inputTop).toBeLessThan(geometry.aiInputTop);
    expect(geometry.aiInputTop).toBeLessThan(geometry.actionsTop);
    expect(geometry.actionsTop).toBeLessThan(geometry.layersTop);
    expect(geometry.layersTop).toBeLessThan(geometry.mapTop);
    expect(geometry.mapTop).toBeLessThan(geometry.scanLinkTop);
    // Round target icon sits in the exact same row beside Search
    expect(Math.abs(geometry.locateTop - geometry.searchBtnTop)).toBeLessThanOrEqual(4);
    expect(geometry.locateWidth).toBeLessThanOrEqual(42);
    expect(geometry.locateHeight).toBeLessThanOrEqual(42);
    // Layer chips AND top of map both fit above the fold (before bottom bar) at 390x844
    expect(geometry.layersBottom).toBeLessThan(700);
    expect(geometry.mapTop).toBeLessThan(700);
    // Primary button height & side-by-side secondary pills below
    expect(geometry.reportHeight).toBeGreaterThanOrEqual(32);
    expect(geometry.reportHeight).toBeLessThanOrEqual(52);
    expect(geometry.reportWidth).toBeGreaterThanOrEqual(340);
    expect(Math.abs(geometry.sitterTop - geometry.joinTop)).toBeLessThanOrEqual(2);
    expect(Math.abs(geometry.sitterWidth - geometry.joinWidth)).toBeLessThanOrEqual(2);
    // Slim Scan Food quick-link row under map
    expect(geometry.scanLinkHeight).toBeLessThanOrEqual(44);
    await expect(page.getByTestId('mobile-map-scan-food-link')).toHaveAttribute('href', '/scan');

    // Buttons link cleanly & Scan Food is 1 tap away in MobileBottomNav
    expect(
      geometry.reportBg === 'rgb(220, 38, 38)' || geometry.reportBgImage.includes('linear-gradient')
    ).toBe(true);
    await expect(page.getByTestId('mobile-home-report-lost-btn')).toHaveText(/Report Lost\/Found/);
    await expect(page.getByTestId('mobile-home-report-lost-btn')).toHaveAttribute('href', '/lost-pets/post');
    await expect(page.getByTestId('mobile-home-become-sitter-btn')).toHaveAttribute('href', '/petsitting?tab=sitter');
    await expect(page.getByTestId('mobile-home-join-free-btn')).toBeVisible();
    await expect(page.locator('a[href="/scan"]:has-text("Pet Food")')).toBeVisible();

    // Screenshot 390x844 with flag ON (initial above-fold view)
    await page.screenshot({ path: `${ARTIFACT_DIR}/mobile_map_on_390x844.png` });

    // Search ZIP triggers map load, /api/map/listings call, and renders list under layer strip
    await page.getByTestId('unified-map-location-input').fill('40507');
    await page.getByTestId('unified-map-search-btn').click();

    await expect(page.getByTestId('unified-map-count-line')).toContainText('2 pets and 1 sitter');
    await expect(page.getByTestId('unified-map-list')).toBeVisible();
    await expect(page.getByTestId('mobile-load-live-map-btn')).toHaveCount(0);

    // Layer filtering works on mobile too
    await page.getByTestId('unified-map-layer-sitter').click();
    await expect(page.getByTestId('unified-map-card-sitter-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-lost-1')).toHaveCount(0);

    await page.getByTestId('unified-map-layer-all').click();
    await page.getByTestId('mobile-map-scan-food-link').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${ARTIFACT_DIR}/mobile_map_results_390x844.png` });

    // Scrolling past the map shows floating "↑ Map" pill strictly above MobileBottomNav without covering it
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight - window.innerHeight, behavior: 'instant' }));
    const backToMapPill = page.getByTestId('mobile-back-to-map-pill');
    await expect(backToMapPill).toBeVisible();
    await expect(backToMapPill).toContainText('↑ Map');

    const clearance = await page.evaluate(() => {
      const pill = document.querySelector('[data-testid="mobile-back-to-map-pill"]') as HTMLElement;
      const homeTab = document.querySelector('a[aria-label="Home"]') as HTMLElement;
      const homeCircle = homeTab.querySelector('div') as HTMLElement;
      return {
        pillBottom: Math.round(pill.getBoundingClientRect().bottom),
        navRaisedTop: Math.round(homeCircle.getBoundingClientRect().top),
        navContainerTop: Math.round((homeTab.parentElement as HTMLElement).getBoundingClientRect().top),
      };
    });
    expect(clearance.pillBottom).toBeLessThan(clearance.navContainerTop);
    expect(clearance.pillBottom).toBeLessThan(clearance.navRaisedTop);

    await page.screenshot({ path: `${ARTIFACT_DIR}/mobile_map_pill_390x844.png` });

    await backToMapPill.click();
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const mapStage = document.querySelector('[data-testid="unified-map-stage"]') as HTMLElement;
            const r = mapStage.getBoundingClientRect();
            return r.top >= 68 && r.top <= 140;
          }),
        { timeout: 5000 }
      )
      .toBe(true);
    await expect(backToMapPill).toHaveCount(0);
  });
});
