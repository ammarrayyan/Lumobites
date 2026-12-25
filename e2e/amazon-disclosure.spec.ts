import { test, expect } from '@playwright/test';

const DISCLOSURE = 'As an Amazon Associate I earn from qualifying purchases.';

test.describe('Amazon Associate Disclosure', () => {
  test('/supplies displays the required Amazon Associates disclosure beside each section', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lumo_terms_accepted', 'true');
    });

    await page.goto('/supplies');
    await page.waitForLoadState('domcontentloaded');

    const matches = page.getByText(DISCLOSURE, { exact: true });
    await expect(matches).toHaveCount(3);
  });
});
