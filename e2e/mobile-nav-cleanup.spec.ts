import { test, expect } from '@playwright/test';
import { bypassTerms } from './helpers/auth';

test.describe('Phone & Mobile Navigation Cleanup', () => {
  test('phone hamburger, bottom bar, food bar, adoption page, and homepage tile match cleaned-up routes', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 390, height: 844 });

    // 1. Phone homepage (classic tiles or mobile one-map view) keeps clean navigation & bottom bar
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    const mobileMain = page.locator('main.lg\\:hidden').first();
    await expect(mobileMain).toBeVisible();
    if ((await page.locator('[data-testid="mobile-classic-home"]').count()) > 0) {
      await expect(mobileMain.locator('a[href="/lost-pets?tab=community"]')).toBeVisible();
      await expect(mobileMain.locator('a[href="/city-board"]')).toHaveCount(0);
    } else {
      await expect(page.getByTestId('mobile-home-report-lost-btn')).toHaveAttribute('href', '/lost-pets/post');
      await expect(page.getByTestId('mobile-home-become-sitter-btn')).toHaveAttribute('href', '/petsitting?tab=sitter');
      await expect(page.locator('a[href="/scan"]:has-text("Pet Food")')).toBeVisible();
    }

    // 2. Hamburger menu removes Find Food, City Board, Pet Twin, Explore Community
    // Open left mobile hamburger via existing Menu icon button inside <nav>
    await page.locator('nav button').first().click();
    await expect(page.locator('nav a[href="/chat"]')).toHaveCount(0);
    await expect(page.locator('nav a[href="/city-board"]')).toHaveCount(0);
    await expect(page.locator('nav a[href="/twin"]')).toHaveCount(0);
    await expect(page.locator('nav a[href="/explore"]')).toHaveCount(0);
    await expect(page.locator('nav a[href="/scan"]:visible')).toBeVisible();
    await expect(page.locator('nav a[href="/lost-pets"]:visible')).toBeVisible();
    await expect(page.locator('nav a[href="/supplies"]:visible')).toBeVisible();
    await page.screenshot({ path: 'C:/Users/user/.gemini/antigravity/brain/0fcaf360-97f8-4450-b67d-9da3bcc2b7aa/commit4_phone_menu_after_390x844.png' });
    await page.locator('nav button').first().click();

    // 3. MobileFoodNav on /supplies removes Find Food (/chat)
    await page.goto('/supplies');
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('a[href="/chat"]')).toHaveCount(0);
    await expect(page.locator('a:has-text("Scan Label")[href="/scan"]')).toBeVisible();
    await expect(page.locator('a:has-text("Pet Supplies")[href="/supplies"]')).toBeVisible();

    // 4. MobileBottomNav on /petsitting uses Sitting, Lost Pets, Home, Adopt, Pet Food
    await page.goto('/petsitting');
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('a[href="/adoption"]:has-text("Adopt")')).toBeVisible();
    await expect(page.locator('a[href="/scan"]:has-text("Pet Food")')).toBeVisible();
    await expect(page.locator('a[href="/city-board"]')).toHaveCount(0);

    // 5. /adoption has no MobileCommunityNav links to /city-board or /twin
    await page.goto('/adoption');
    await page.waitForLoadState('domcontentloaded');
    await expect(page.locator('a[href="/city-board"]')).toHaveCount(0);
    await expect(page.locator('a[href="/twin"]')).toHaveCount(0);
  });
});
