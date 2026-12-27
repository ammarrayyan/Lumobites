import { test, expect } from '@playwright/test';

const ARTIFACT_DIR = 'C:/Users/user/.gemini/antigravity/brain/0fcaf360-97f8-4450-b67d-9da3bcc2b7aa';

const MOCK_ITEMS = [
  {
    id: 'lost-1',
    layer: 'lost',
    source: 'local',
    title: 'Buddy',
    subtitle: 'Lost cat',
    species: 'cat',
    petType: 'lost',
    city: 'Okolona, KY',
    lat: 38.14,
    lng: -85.68,
    distance: 4.2,
    photo: 'https://placedog.net/400/300?id=1',
    status: 'lost',
    href: '/lost-pets/lost-1',
    ctaLabel: 'I saw this pet',
  },
  {
    id: 'sitter-1',
    layer: 'sitter',
    source: 'local',
    title: 'Jordan T.',
    subtitle: 'ID-checked sitter',
    city: 'Louisville, KY',
    lat: 38.25,
    lng: -85.75,
    distance: 1.5,
    isIdChecked: true,
    photo: 'https://placedog.net/400/300?id=2',
    href: '/petsitting?sitter=sitter-1',
    ctaLabel: 'Request sitter',
  },
  {
    id: 'adopt-1',
    layer: 'adopt',
    source: 'local',
    title: 'Maple',
    species: 'cat',
    age: 'Adult',
    shelterName: 'Riverfront Rescue',
    city: 'Louisville, KY',
    lat: 38.22,
    lng: -85.71,
    distance: 2.3,
    photo: 'https://placedog.net/400/300?id=3',
    href: '/adoption?pet=adopt-1',
    ctaLabel: 'Meet this pet',
  },
  {
    id: 'adopt-g1',
    layer: 'adopt',
    source: 'rescuegroups',
    title: 'Clover',
    species: 'cat',
    age: 'Young',
    shelterName: 'Bluegrass Humane',
    city: 'Louisville, KY',
    lat: 38.29,
    lng: -85.79,
    distance: 5.1,
    photo: 'https://placedog.net/400/300?id=4',
    href: '/adoption?pet=adopt-g1',
    ctaLabel: 'Meet this pet',
  },
  {
    id: 'adopt-g2',
    layer: 'adopt',
    source: 'rescuegroups',
    title: 'Mochi',
    species: 'dog',
    age: 'Adult',
    shelterName: 'Bluegrass Humane',
    city: 'Louisville, KY',
    lat: 38.29,
    lng: -85.79,
    distance: 5.1,
    photo: 'https://placedog.net/400/300?id=5',
    href: '/adoption?pet=adopt-g2',
    ctaLabel: 'Meet this pet',
  },
  {
    id: 'adopt-g3',
    layer: 'adopt',
    source: 'rescuegroups',
    title: 'Biscuit',
    species: 'dog',
    age: 'Senior',
    shelterName: 'Bluegrass Humane',
    city: 'Louisville, KY',
    lat: 38.29,
    lng: -85.79,
    distance: 5.1,
    photo: 'https://placedog.net/400/300?id=6',
    href: '/adoption?pet=adopt-g3',
    ctaLabel: 'Meet this pet',
  },
];

test.describe('Item A: Map Popups, Grouped Sheet, and Adopt Chip Count', () => {
  test('lost/adopt/sitter single popups + grouped sheet match pin counts and open detail pages', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lumo_terms_accepted', 'true');
    });

    await page.route('**/api/map/listings**', async (route) => {
      const url = new URL(route.request().url());
      const includeRg = url.searchParams.get('include_rg') === '1';
      const items = includeRg
        ? MOCK_ITEMS
        : MOCK_ITEMS.filter((i) => i.source !== 'rescuegroups');
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          center: { lat: 38.2527, lng: -85.7585, label: 'Louisville, KY' },
          radiusUsed: 25,
          widened: false,
          items,
        }),
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: 'I am 18 or older' }).click({ timeout: 4000 }).catch(() => {});

    await page.getByTestId('unified-map-location-input').fill('40202');
    await page.getByTestId('unified-map-search-btn').click();

    // Adopt filter chip shows its real count just like Lost and Sitters
    await expect(page.getByTestId('unified-map-layer-lost')).toContainText('(1)');
    await expect(page.getByTestId('unified-map-layer-adopt')).toContainText('(1)');
    await expect(page.getByTestId('unified-map-layer-sitter')).toContainText('(1)');

    // 1. Click Lost pin -> clean popup -> close >= 44px -> View details opens /lost-pets/lost-1
    await page.getByTestId('map-pin-spot-lost-1').evaluate((el: HTMLElement) => el.click());
    const lostPopup = page.getByTestId('unified-map-single-popup');
    await expect(lostPopup).toBeVisible();
    await expect(lostPopup).toContainText('LOST PET');
    await expect(lostPopup).toContainText('Buddy');
    await expect(lostPopup).toContainText('Lost cat · Okolona, KY');
    const closeBox = await page.getByTestId('unified-map-popup-close').boundingBox();
    expect(closeBox?.width).toBeGreaterThanOrEqual(44);
    expect(closeBox?.height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: `${ARTIFACT_DIR}/popup_lost_390x844.png` });
    await page.getByTestId('unified-map-popup-cta').click();
    await expect(page).toHaveURL(/\/lost-pets\/lost-1/);

    // 2. Return home, search again, click Sitter pin -> View details opens /petsitting/sitter-1
    await page.goto('/');
    await page.getByTestId('unified-map-location-input').fill('40202');
    await page.getByTestId('unified-map-search-btn').click();
    await page.getByTestId('map-pin-spot-sitter-1').evaluate((el: HTMLElement) => el.click());
    const sitterPopup = page.getByTestId('unified-map-single-popup');
    await expect(sitterPopup).toBeVisible();
    await expect(sitterPopup).toContainText('SITTER');
    await expect(sitterPopup).toContainText('Jordan T.');
    await page.screenshot({ path: `${ARTIFACT_DIR}/popup_sitter_390x844.png` });
    await page.getByTestId('unified-map-popup-cta').click();
    await expect(page).toHaveURL(/\/petsitting\?sitter=sitter-1|\/petsitting\/sitter-1/);

    // 3. Return home, switch to Adopt layer -> check single Adopt pin + grouped pin (3 pets)
    await page.goto('/');
    await page.getByTestId('unified-map-location-input').fill('40202');
    await page.getByTestId('unified-map-search-btn').click();
    await expect(page.getByTestId('unified-map-layer-adopt')).toContainText('(1)');
    await page.getByTestId('unified-map-layer-adopt').click();
    await expect(page.getByTestId('unified-map-layer-adopt')).toContainText('(4)');

    // Single adopt pin
    await page.getByTestId('map-pin-spot-adopt-1').evaluate((el: HTMLElement) => el.click());
    const adoptPopup = page.getByTestId('unified-map-single-popup');
    await expect(adoptPopup).toBeVisible();
    await expect(adoptPopup).toContainText('ADOPT');
    await expect(adoptPopup).toContainText('Maple');
    await page.screenshot({ path: `${ARTIFACT_DIR}/popup_adopt_390x844.png` });
    await page.getByTestId('unified-map-popup-close').click();

    // Grouped pin (3 adoptable pets at Bluegrass Humane)
    const groupedPin = page.getByTestId('map-pin-spot-adopt-g1');
    await expect(groupedPin).toHaveAttribute('data-pin-count', '3');
    await groupedPin.evaluate((el: HTMLElement) => el.click());

    const sheet = page.getByTestId('unified-map-grouped-sheet');
    await expect(sheet).toBeVisible();
    await expect(page.getByTestId('unified-map-grouped-header')).toHaveText('3 adoptable pets here');
    await expect(page.getByTestId('unified-map-grouped-list').locator('[data-testid^="unified-map-spot-item-"]')).toHaveCount(3);
    await expect(page.getByTestId('unified-map-spot-prev')).toHaveCount(0);
    await page.screenshot({ path: `${ARTIFACT_DIR}/popup_grouped_390x844.png` });

    // Tapping a card inside the grouped sheet opens that pet's adoption page
    await page.getByTestId('unified-map-spot-item-adopt-g2').click();
    await expect(page).toHaveURL(/\/adoption\?pet=adopt-g2/);
  });

  test('phone top band stays opaque and covers scrolled content at 390x844', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lumo_terms_accepted', 'true');
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: 'I am 18 or older' }).click({ timeout: 4000 }).catch(() => {});
    await page.waitForLoadState('domcontentloaded');

    await page.evaluate(() => window.scrollTo(0, 220));
    await page.waitForTimeout(250);

    const navMetrics = await page.evaluate(() => {
      const nav = document.querySelector('nav.fixed.top-0') as HTMLElement | null;
      if (!nav) return null;
      const style = window.getComputedStyle(nav);
      const rect = nav.getBoundingClientRect();
      const topEl = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {
        bg: style.backgroundColor,
        top: rect.top,
        bottom: rect.bottom,
        coveredByNav: topEl ? nav.contains(topEl) : false,
      };
    });

    expect(navMetrics).not.toBeNull();
    // The nav wrapper is transparent; the floating glass bar inside it carries the look.
    expect(navMetrics?.bg).toBe('rgba(0, 0, 0, 0)');
    expect(navMetrics?.coveredByNav).toBe(true);
    await expect(page.getByTestId('floating-top-bar')).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_top_band_scrolled_390x844.png` });

    // Simulated iPhone 59px safe-area-inset-top: status strip must be solid 59px above nav
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--lumo-safe-top', '59px');
    });
    await page.waitForTimeout(150);

    const safeAreaMetrics = await page.evaluate(() => {
      const strip = document.querySelector('[data-testid="status-bar-safe-area-strip"]') as HTMLElement | null;
      const nav = document.querySelector('nav.fixed.top-0') as HTMLElement | null;
      if (!strip || !nav) return null;
      const stripStyle = window.getComputedStyle(strip);
      const navStyle = window.getComputedStyle(nav);
      return {
        stripHeight: Math.round(strip.getBoundingClientRect().height),
        stripBg: stripStyle.backgroundColor,
        stripZ: stripStyle.zIndex,
        navPaddingTop: navStyle.paddingTop,
        navBg: navStyle.backgroundColor,
      };
    });

    expect(safeAreaMetrics).toEqual({
      stripHeight: 59,
      stripBg: 'rgb(251, 248, 244)',
      stripZ: '999999',
      navPaddingTop: '59px',
      navBg: 'rgba(0, 0, 0, 0)',
    });
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_iphone_59px_safearea_390x844.png` });
  });

  test('homepage headline uses Plus Jakarta Sans weight 800 and body uses Inter at 390x844', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lumo_terms_accepted', 'true');
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: 'I am 18 or older' }).click({ timeout: 4000 }).catch(() => {});

    const typography = await page.evaluate(() => {
      const h1 = document.querySelector('h1.font-display-serif') as HTMLElement | null;
      const bodyStyle = window.getComputedStyle(document.body);
      const h1Style = h1 ? window.getComputedStyle(h1) : null;
      return {
        h1Font: h1Style?.fontFamily.toLowerCase() ?? '',
        h1Weight: h1Style?.fontWeight ?? '',
        bodyFont: bodyStyle.fontFamily.toLowerCase(),
      };
    });

    expect(typography.h1Font).toContain('plus jakarta sans');
    expect(typography.h1Weight).toBe('800');
    expect(typography.bodyFont).toContain('inter');
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_headline_390x844.png` });
  });
});
