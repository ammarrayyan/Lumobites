import { test, expect } from '@playwright/test';
import { bypassTerms } from './helpers/auth';

const ARTIFACT_DIR =
  'C:/Users/user/.gemini/antigravity/brain/0fcaf360-97f8-4450-b67d-9da3bcc2b7aa';

test.describe('Video & Scroll Chapters Removal Verification', () => {
  test('phone (390x844) renders no video chapters or scroll assets and keeps working homepage', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 390, height: 844 });

    const scrollAssetRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/scroll/')) {
        scrollAssetRequests.push(req.url());
      }
    });

    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    await expect(page.getByTestId('mobile-home-map-section')).toBeVisible();

    await expect(page.getByTestId('service-chapters-section')).toHaveCount(0);
    await expect(page.getByTestId('service-chapters-skip-btn')).toHaveCount(0);
    await expect(page.getByTestId('lost-pets-scroll-story')).toHaveCount(0);
    await expect(page.getByTestId('desktop-slim-app-strip')).toHaveCount(0);
    expect(scrollAssetRequests).toHaveLength(0);

    await page.screenshot({ path: `${ARTIFACT_DIR}/homepage_no_videos_390x844.png` });
  });

  test('desktop (1440x900) removes ServiceChapters, Skip, and #after-chapters, keeps app strip and logo scroll-to-top, and makes zero /scroll requests', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    const scrollAssetRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/scroll/')) {
        scrollAssetRequests.push(req.url());
      }
    });

    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');

    await expect(page.getByTestId('desktop-home-map-section')).toBeVisible();
    await expect(page.getByTestId('desktop-home-more-row')).toBeVisible();
    await expect(page.getByTestId('desktop-slim-app-strip')).toBeVisible();
    await expect(page.getByTestId('desktop-slim-app-strip')).not.toHaveAttribute('id', 'after-chapters');

    await expect(page.getByTestId('desktop-home-service-chapters-wrapper')).toHaveCount(0);
    await expect(page.getByTestId('service-chapters-section')).toHaveCount(0);
    await expect(page.getByTestId('service-chapters-skip-btn')).toHaveCount(0);
    await expect(page.getByTestId('lost-pets-scroll-story')).toHaveCount(0);
    await expect(page.locator('#after-chapters')).toHaveCount(0);
    expect(scrollAssetRequests).toHaveLength(0);

    await page.screenshot({ path: `${ARTIFACT_DIR}/homepage_no_videos_1440x900.png` });

    // Navbar logo still smoothly scrolls back to top when already on `/`
    await page.evaluate(() => window.scrollTo({ top: 700, behavior: 'instant' }));
    await expect
      .poll(async () => page.evaluate(() => window.scrollY), { timeout: 2000 })
      .toBeGreaterThanOrEqual(400);

    await page.getByTestId('navbar-logo-link').click();
    await expect
      .poll(async () => page.evaluate(() => window.scrollY), { timeout: 5000 })
      .toBeLessThanOrEqual(10);
  });

  test('/how-lost-pets-works redirects to /lost-pets cleanly on desktop and phone without loading /scroll assets', async ({
    page,
  }) => {
    await bypassTerms(page);

    const scrollAssetRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/scroll/')) {
        scrollAssetRequests.push(req.url());
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/how-lost-pets-works');
    await expect(page).toHaveURL(/\/lost-pets(?:\?|$)/);
    await expect(page.getByTestId('lost-pets-scroll-story')).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/how-lost-pets-works');
    await expect(page).toHaveURL(/\/lost-pets(?:\?|$)/);
    await expect(page.getByTestId('lost-pets-scroll-story')).toHaveCount(0);

    expect(scrollAssetRequests).toHaveLength(0);
  });
});
