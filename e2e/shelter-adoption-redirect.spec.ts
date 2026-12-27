import { test, expect } from '@playwright/test';
import { bypassTerms, injectAuthSession, TEST_USER_EMAIL } from './helpers/auth';

const ARTIFACT_DIR = 'C:/Users/user/.gemini/antigravity/brain/0fcaf360-97f8-4450-b67d-9da3bcc2b7aa';

test.describe('Shelter Sign-In Landing, /adoption Redirects, Old Deep Links & AI Lifestyle Matcher', () => {
  test('sign-in from /adoption/shelter uses "Continue with email" and lands back in portal (new) or dashboard (approved)', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 390, height: 844 });

    let shelterStatus: 'none' | 'approved' = 'none';
    let sessionSignedIn = false;

    await page.route('**/api/account/session**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          sessionSignedIn
            ? { signedIn: true, email: TEST_USER_EMAIL, isSitter: false, sitterId: null }
            : { signedIn: false, email: null, isSitter: false, sitterId: null },
        ),
      });
    });

    await page.route('**/api/partnerships/check-email**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ valid: true }) });
    });

    await page.route('**/api/adoption/shelter**', async (route) => {
      if (route.request().method() === 'GET') {
        if (shelterStatus === 'approved') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              shelter: {
                id: 'sh-approved-1',
                email: TEST_USER_EMAIL,
                org_name: 'Riverfront Animal Shelter',
                city: 'Louisville, KY',
                status: 'approved',
                subscription_status: 'active',
              },
            }),
          });
          return;
        }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ shelter: null }) });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ shelter: null }) });
    });

    await page.route('**/api/adoption/pets**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ pets: [] }) });
    });
    await page.route('**/api/adoption/messages**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ messages: [] }) });
    });
    await page.route('**/api/adoption/shelter-reviews**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reviews: [] }) });
    });

    await page.route('**/api/petsitting/auth/send-code', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
    });
    await page.route('**/api/petsitting/auth/verify-code', async (route) => {
      sessionSignedIn = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, sessionToken: 'mock-shelter-token', existed: true }),
      });
    });

    await page.goto('/adoption/shelter');
    await expect(page.getByRole('heading', { name: 'Partner Shelter sign-in' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continue with email' })).toBeVisible();
    await expect(page.getByText(/Sign In \/ Register/i)).toHaveCount(0);
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_shelter_portal_390x844.png` });

    // Sign in as new shelter -> stays on /adoption/shelter and shows registration form
    await page.getByPlaceholder('contact@shelter.org').fill(TEST_USER_EMAIL);
    await page.getByRole('button', { name: 'Continue with email' }).click();
    await page.getByPlaceholder('123456').fill('123456');
    await page.getByRole('button', { name: 'Verify Code' }).click();

    await expect(page).toHaveURL(/\/adoption\/shelter$/);
    await expect(page.getByRole('heading', { name: 'Organization Details' })).toBeVisible();
    await expect(page.getByText(/Applications stay hidden until approved/i)).toBeVisible();

    // Approved shelter signs in -> lands in /adoption/shelter/dashboard
    shelterStatus = 'approved';
    await page.reload();
    await expect(page).toHaveURL(/\/adoption\/shelter\/dashboard/);
  });

  test('/adoption redirects to /?layer=adopt and legacy tabs still redirect; Adopt layer shows AI Match pill', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto('/adoption');
    await expect(page).toHaveURL(/\/\?layer=adopt/);
    await expect(page.getByTestId('adopt-ai-match-pill')).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_adoption_redirect_390x844.png` });
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_adopt_ai_match_390x844.png` });

    // Clicking AI Match opens extracted AdoptionLifestyleModal
    await page.getByTestId('adopt-ai-match-pill').click();
    await expect(page.getByTestId('adoption-lifestyle-modal')).toBeVisible();
    await page.getByTestId('adoption-lifestyle-close').click();

    // Legacy ?tab=visual & ?tab=photo redirect to /?photo=adopt
    await page.goto('/adoption?tab=visual');
    await expect(page).toHaveURL(/\/\?photo=adopt/);

    await page.goto('/adoption?tab=photo');
    await expect(page).toHaveURL(/\/\?photo=adopt/);

    // Legacy ?matcher=lifestyle redirects to /?layer=adopt&lifestyle=1 and opens modal
    await page.goto('/adoption?matcher=lifestyle');
    await expect(page).toHaveURL(/\/\?layer=adopt&lifestyle=1/);
    await expect(page.getByTestId('adoption-lifestyle-modal')).toBeVisible();
  });

  test('old deep links (?pet=, ?pet_id=&confirm_adopter=true, ?review_shelter=) keep working on /adoption without redirecting', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 390, height: 844 });

    await page.route('**/api/adoption/pets**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          pets: [
            {
              id: 'ad-deep-1',
              name: 'Sunny',
              species: 'dog',
              breed: 'Golden Mix',
              age: 'Young',
              size: 'Medium',
              sex: 'Female',
              shelter_id: 'sh-1',
              description: 'Friendly retriever mix.',
              shelters: { id: 'sh-1', org_name: 'Riverfront Animal Shelter', city: 'Louisville, KY' },
            },
          ],
        }),
      });
    });

    await page.route('**/api/adoption/shelter-reviews**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reviews: [] }) });
    });

    // 1. ?pet=<id>
    await page.goto('/adoption?pet=ad-deep-1');
    await expect(page).toHaveURL(/\/adoption\?pet=ad-deep-1/);
    await expect(page.getByTestId('adoption-deeplink-pet-card')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sunny' })).toBeVisible();
    await expect(page.getByText(/verified local shelters|verified shelters/i)).toHaveCount(0);

    // 2. ?review_shelter=<id>&pet_id=<id>&confirm_adopter=true
    await injectAuthSession(page, TEST_USER_EMAIL);
    await page.goto('/adoption?review_shelter=sh-1&pet_id=ad-deep-1&confirm_adopter=true');
    await expect(page).toHaveURL(/\/adoption\?review_shelter=sh-1&pet_id=ad-deep-1&confirm_adopter=true/);
    await expect(page.getByText(/Did you adopt/i)).toBeVisible();

    // 3. ?review_shelter=<id>
    await page.goto('/adoption?review_shelter=sh-1');
    await expect(page).toHaveURL(/\/adoption\?review_shelter=sh-1/);
    await expect(page.getByText(/Rescue Partner/i).first()).toBeVisible();
  });

  test('Navbar sign-in stays on Community (/lost-pets) and Sitter (/petsitting) when no lumo_redirect_after_login is set', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 390, height: 844 });

    let navSignedIn = false;

    await page.route('**/api/stripe/send-code', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
    });
    await page.route('**/api/stripe/verify-code', async (route) => {
      navSignedIn = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, sessionToken: 'mock-nav-token', existed: true }),
      });
    });
    await page.route('**/api/stripe/status', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ isPro: false }) });
    });
    await page.route('**/api/account/session**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          navSignedIn
            ? { signedIn: true, email: TEST_USER_EMAIL, isSitter: false, sitterId: null }
            : { signedIn: false, email: null, isSitter: false, sitterId: null },
        ),
      });
    });

    page.on('dialog', (d) => d.accept());

    // Community "Sign in to post" -> stays on /lost-pets
    await page.goto('/lost-pets');
    await page.getByTestId('city-board-signin-to-post-btn').click();
    await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
    const emailInput = page.getByPlaceholder('name@example.com');
    await emailInput.fill(TEST_USER_EMAIL);
    await emailInput.press('Enter');
    await page.getByPlaceholder('••••••').fill('123456');
    await page.getByRole('button', { name: 'Verify & Sign In' }).click();
    await expect(page).toHaveURL(/\/lost-pets/);

    // Sitter booking sign-in -> stays on /petsitting
    navSignedIn = false;
    await page.evaluate(() => localStorage.clear());
    await page.evaluate(() => localStorage.setItem('lumo_terms_accepted', 'true'));
    await page.goto('/petsitting');
    await page.locator('nav.fixed.top-0').getByRole('button', { name: /Sign In/i }).click();
    await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
    const sitterEmailInput = page.getByPlaceholder('name@example.com');
    await sitterEmailInput.fill(TEST_USER_EMAIL);
    await sitterEmailInput.press('Enter');
    await page.getByPlaceholder('••••••').fill('123456');
    await page.getByRole('button', { name: 'Verify & Sign In' }).click();
    await expect(page).toHaveURL(/\/petsitting/);
  });
});
