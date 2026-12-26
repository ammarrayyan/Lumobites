import { test, expect } from '@playwright/test';
import { bypassTerms } from './helpers/auth';

const ARTIFACT_DIR =
  'C:/Users/user/.gemini/antigravity/brain/0fcaf360-97f8-4450-b67d-9da3bcc2b7aa';

test.describe('Phone & Mobile Navigation Cleanup', () => {
  test('bottom bar uses 5 action tabs with zero clipping at 360px and 390px, and hamburger/desktop More expose Adopt & Partner Shelter', async ({
    page,
  }) => {
    await bypassTerms(page);

    for (const vp of [
      { width: 360, height: 800 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/');
      await page.waitForLoadState('domcontentloaded');

      const bottomNav = page.getByTestId('mobile-bottom-nav');
      await expect(bottomNav).toBeVisible();

      const expectedLinks = [
        { aria: 'Community', href: '/lost-pets' },
        { aria: 'Sitter', href: '/petsitting?tab=sitter' },
        { aria: 'Home', href: '/' },
        { aria: 'Partner Shelter', href: '/adoption/shelter' },
        { aria: 'Pet Food', href: '/scan' },
      ];

      await expect(bottomNav.locator('a[aria-label="Report Lost or Found Pet"]')).toHaveCount(0);

      for (const item of expectedLinks) {
        const link = bottomNav.locator(`a[aria-label="${item.aria}"]`);
        await expect(link).toBeVisible();
        await expect(link).toHaveAttribute('href', item.href);
      }

      // Verify zero horizontal overflow or clipping at 360px and 390px
      const layoutMetrics = await page.evaluate(() => {
        const nav = document.querySelector('[data-testid="mobile-bottom-nav"]');
        if (!nav) return null;
        const navRect = nav.getBoundingClientRect();
        const links = Array.from(nav.querySelectorAll('a'));
        const issues: string[] = [];
        for (const a of links) {
          const r = a.getBoundingClientRect();
          if (r.left < navRect.left - 1 || r.right > navRect.right + 1) {
            issues.push(`Clipped link: ${a.getAttribute('aria-label')}`);
          }
          if (a.scrollWidth > a.clientWidth + 2) {
            issues.push(`Overflow text: ${a.getAttribute('aria-label')} (${a.scrollWidth} > ${a.clientWidth})`);
          }
        }
        return {
          docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          issues,
        };
      });
      expect(layoutMetrics).not.toBeNull();
      expect(layoutMetrics?.docOverflow).toBe(false);
      expect(layoutMetrics?.issues).toEqual([]);

      await page.screenshot({ path: `${ARTIFACT_DIR}/single_map_after_bottom_nav_${vp.width}x${vp.height}.png` });
    }

    // 2. Hamburger menu removes Find Food/City Board/Pet Twin/Explore and exposes Adopt a Pet + Partner Shelter
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const topNav = page.locator('nav').first();
    await topNav.locator('button').first().click();
    await expect(topNav.locator('a[href="/chat"]')).toHaveCount(0);
    await expect(topNav.locator('a[href="/city-board"]')).toHaveCount(0);
    await expect(topNav.locator('a[href="/twin"]')).toHaveCount(0);
    await expect(topNav.locator('a[href="/explore"]')).toHaveCount(0);
    await expect(topNav.locator('a[href="/?layer=adopt"]:visible')).toBeVisible();
    await expect(topNav.locator('a[href="/adoption/shelter"]:visible')).toBeVisible();
    await expect(topNav.locator('a[href="/scan"]:visible')).toBeVisible();
    await expect(topNav.locator('a[href="/lost-pets"]:visible')).toBeVisible();
    await expect(topNav.locator('a[href="/supplies"]:visible')).toBeVisible();
    await topNav.locator('button').first().click();

    // 3. Desktop More menu exposes Adopt a Pet, Lost & Found Map, Pet Sitters Map, Partner Shelter
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.getByTestId('navbar-desktop-more-btn').click();
    const moreMenu = page.getByTestId('navbar-desktop-more-menu');
    await expect(moreMenu.locator('a[href="/?layer=adopt"]')).toBeVisible();
    await expect(moreMenu.locator('a[href="/adoption/shelter"]')).toContainText('Partner Shelter');

    // 4. MobileFoodNav on /supplies removes Find Food (/chat)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/supplies');
    await expect(page.locator('a[href="/chat"]')).toHaveCount(0);
    await expect(page.locator('a:has-text("Scan Label")[href="/scan"]')).toBeVisible();
    await expect(page.locator('a:has-text("Pet Supplies")[href="/supplies"]')).toBeVisible();

    // 5. Bottom nav highlights NOTHING on /adoption, and highlights Partner Shelter only on /adoption/shelter
    await page.goto('/adoption');
    await page.waitForLoadState('domcontentloaded');
    const adoptionNavState = await page.evaluate(() => {
      const nav = document.querySelector('[data-testid="mobile-bottom-nav"]');
      if (!nav) return null;
      const shelterLink = nav.querySelector('a[aria-label="Partner Shelter"] span');
      const homeLink = nav.querySelector('a[aria-label="Home"] span');
      return {
        shelterColor: shelterLink ? getComputedStyle(shelterLink).color : null,
        homeColor: homeLink ? getComputedStyle(homeLink).color : null,
      };
    });
    expect(adoptionNavState?.shelterColor).toBe('rgb(102, 102, 102)');
    expect(adoptionNavState?.homeColor).toBe('rgb(102, 102, 102)');

    await page.goto('/adoption/shelter');
    await page.waitForLoadState('domcontentloaded');
    const shelterActiveColor = await page.evaluate(() => {
      const nav = document.querySelector('[data-testid="mobile-bottom-nav"]');
      const shelterLink = nav?.querySelector('a[aria-label="Partner Shelter"] span');
      return shelterLink ? getComputedStyle(shelterLink).color : null;
    });
    expect(shelterActiveColor).toBe('rgb(25, 25, 25)');
  });
});
