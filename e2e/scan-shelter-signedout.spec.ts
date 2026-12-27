import { test, expect } from '@playwright/test';
import { bypassTerms } from './helpers/auth';

const ARTIFACT_DIR = 'C:/Users/user/.gemini/antigravity/brain/0fcaf360-97f8-4450-b67d-9da3bcc2b7aa';

test.describe('Signed-out polish: /scan and /adoption/shelter', () => {
  test('/scan signed-out screen shows site header, honest 3-line card, Sign In modal trigger, and Back to Home above bottom nav', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/scan');

    await expect(page.locator('nav.fixed.top-0')).toBeVisible();
    const card = page.getByTestId('scan-signedout-screen');
    await expect(card).toBeVisible();
    await expect(card.getByRole('heading', { name: 'Pet Food Ingredient Scanner' })).toBeVisible();
    await expect(card.getByText('Check ingredients from a photo or barcode')).toBeVisible();
    await expect(card.getByText('See FDA recall notices when available')).toBeVisible();
    await expect(card.getByText('Free to join')).toBeVisible();
    await expect(card.getByTestId('scan-signedout-home-link')).toHaveAttribute('href', '/');

    // Bottom nav must remain visible and unobstructed
    await expect(page.getByTestId('mobile-bottom-nav')).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_scan_signedout_390x844.png` });

    // Clicking "Sign In — It's Free" opens the Sign In modal
    await card.getByTestId('scan-signedout-signin-btn').click();
    await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
  });

  test('/adoption/shelter signed-out screen has icon above title, Back to Home link, and staff guidance line', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/adoption/shelter');

    await expect(page.getByTestId('shelter-back-home-link')).toHaveText(/Back to Home/);
    await expect(page.getByTestId('shelter-back-home-link')).toHaveAttribute('href', '/');
    await expect(page.getByRole('heading', { name: 'Rescue & Shelter Partner Portal' })).toBeVisible();
    await expect(page.getByTestId('shelter-staff-note')).toHaveText(
      'Shelter staff: sign in here with your organization email.',
    );

    // Building icon sits above the heading (not side-by-side)
    const iconAboveTitle = await page.evaluate(() => {
      const h1 = document.querySelector('h1');
      const iconBox = h1?.parentElement?.previousElementSibling as HTMLElement | null;
      if (!h1 || !iconBox) return false;
      return iconBox.getBoundingClientRect().bottom <= h1.getBoundingClientRect().top + 2;
    });
    expect(iconAboveTitle).toBe(true);

    await page.screenshot({ path: `${ARTIFACT_DIR}/after_shelter_signedout_390x844.png` });
  });
});
