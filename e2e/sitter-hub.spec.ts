import { test, expect } from '@playwright/test';
import { bypassTerms, injectAuthSession, TEST_USER_EMAIL } from './helpers/auth';

const ARTIFACT_DIR =
  'C:/Users/user/.gemini/antigravity/brain/0fcaf360-97f8-4450-b67d-9da3bcc2b7aa';

test.describe('Commit 2: Unified Sitter Hub', () => {
  test('Non-sitter sees Become a Sitter; existing sitter sees Sitter Dashboard (profile, bookings & requests, status toggle & availability)', async ({
    page,
  }) => {
    await bypassTerms(page);
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    let currentIsSitter = false;
    let sitterStatus: 'approved' | 'pending' = 'approved';
    let sitterAvailable = true;
    const availabilityPosts: Array<Record<string, unknown>> = [];

    await page.route('**/api/account/session', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          signedIn: true,
          email: TEST_USER_EMAIL,
          isSitter: currentIsSitter,
          sitterId: currentIsSitter ? 'sitter-hub-1' : null,
        }),
      });
    });

    await page.route('**/api/petsitting/profile**', async (route) => {
      if (route.request().method() !== 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'sitter-hub-1' }) });
        return;
      }
      if (!currentIsSitter) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'sitter-hub-1',
          email: TEST_USER_EMAIL,
          name: 'Alex Morgan',
          city: 'Louisville, KY',
          bio: 'Experienced neighborhood dog & cat sitter.',
          pet_types: 'both',
          rate_per_night: 45,
          rate_type: 'night',
          availability: sitterAvailable,
          available_days: ['Monday', 'Wednesday', 'Friday'],
          available_times: ['Morning (8am - 12pm)'],
          service_types: ['Home visits', 'Overnight stays'],
          approval_status: sitterStatus,
          completed_bookings: 4,
          has_id_on_file: true,
        }),
      });
    });

    await page.route('**/api/petsitting/request/sitter**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          requests: [
            {
              id: 'req-101',
              booking_number: 'BK-101',
              pet_name: 'Barnaby',
              dates: 'Jan 12, 2027 → Jan 14, 2027',
              status: 'pending',
              created_at: '2026-12-20T12:00:00.000Z',
            },
          ],
        }),
      });
    });

    await page.route('**/api/petsitting/request/owner**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ requests: [] }),
      });
    });

    await page.route('**/api/petsitting/sitter/availability**', async (route) => {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        availabilityPosts.push(body);
        if (typeof body.availability === 'boolean') {
          sitterAvailable = body.availability;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, availability: sitterAvailable }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          blocked_dates: [],
          available_days: ['Monday', 'Wednesday', 'Friday'],
          available_times: ['Morning (8am - 12pm)'],
          accepted_bookings: [],
        }),
      });
    });

    await injectAuthSession(page, TEST_USER_EMAIL);

    // 1. Non-sitter: homepage Sitter button shows Become a Sitter and opens onboarding form
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.getByTestId('desktop-home-become-sitter-btn')).toContainText('Become a Sitter');
    await page.getByTestId('desktop-home-become-sitter-btn').click();
    await expect(page).toHaveURL(/\/petsitting\?tab=sitter/);
    await expect(page.getByRole('heading', { name: 'Join as a Pet Sitter' })).toBeVisible();
    await expect(page.getByTestId('sitter-unified-dashboard')).toHaveCount(0);

    // 2. Pending sitter also opens the ONE unified Sitter Dashboard (not stuck on form)
    currentIsSitter = true;
    sitterStatus = 'pending';
    await page.goto('/petsitting?tab=sitter');
    await expect(page.getByTestId('sitter-unified-dashboard')).toBeVisible();
    await expect(page.getByTestId('sitter-dashboard-status-bar')).toContainText('Pending Review');

    // 3. Approved sitter: homepage button shows Sitter Dashboard; phone bottom bar Sitter -> unified dashboard
    sitterStatus = 'approved';
    await page.goto('/');
    await expect(page.getByTestId('desktop-home-become-sitter-btn')).toContainText('Sitter Dashboard');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('mobile-bottom-nav').locator('a[aria-label="Sitter"]').click();
    await expect(page).toHaveURL(/\/petsitting\?tab=sitter/);
    await expect(page.getByTestId('sitter-unified-dashboard')).toBeVisible();
    await expect(page.getByTestId('sitter-dashboard-status-bar')).toContainText('Active • Accepting Requests');

    // Status toggle updates availability live
    await page.getByTestId('sitter-status-toggle-btn').click();
    await expect.poll(() => availabilityPosts.length).toBeGreaterThanOrEqual(1);
    expect(availabilityPosts[availabilityPosts.length - 1]).toMatchObject({ availability: false });
    await expect(page.getByTestId('sitter-dashboard-status-bar')).toContainText('Paused • Hidden');
    await page.getByTestId('sitter-status-toggle-btn').click();
    await expect(page.getByTestId('sitter-dashboard-status-bar')).toContainText('Active • Accepting Requests');
    await page.waitForTimeout(200);

    // Switch through all 3 unified dashboard tabs on 390x844 and screenshot
    await page.screenshot({ path: `${ARTIFACT_DIR}/sitter_hub_after_390x844.png` });
    await page.getByTestId('sitter-tab-requests').click();
    await expect(page.getByTestId('sitter-bookings-requests-panel')).toBeVisible();
    await expect(page.getByText('BK-101')).toBeVisible();

    await page.getByTestId('sitter-tab-availability').click();
    await expect(page.getByTestId('sitter-availability-panel')).toBeVisible();
    await expect(page.getByText('Monday, Wednesday, Friday')).toBeVisible();

    // Desktop 1440x900 screenshot of Sitter Dashboard
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId('sitter-tab-profile').click();
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${ARTIFACT_DIR}/sitter_hub_after_1440x900.png` });

    // Existing links remain working
    await page.goto('/petsitting?tab=owner');
    await expect(page.locator('#owner-history')).toBeVisible();
    await page.goto('/petsitting?section=sitter-dashboard');
    await expect(page.getByTestId('sitter-unified-dashboard')).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('Signed-out visitor and signed-in non-sitter never see Pending Review / New Sitter / $0 placeholders', async ({
    page,
  }) => {
    await bypassTerms(page);
    await page.setViewportSize({ width: 390, height: 844 });

    let signedIn = false;
    await page.route('**/api/account/session**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          signedIn
            ? { signedIn: true, email: TEST_USER_EMAIL, isSitter: false, sitterId: null }
            : { signedIn: false, email: null, isSitter: false, sitterId: null },
        ),
      });
    });

    // Poison localStorage with stale sitter flags and visit ?tab=sitter&section=sitter-dashboard
    await page.addInitScript(() => {
      localStorage.setItem('lumo_known_sitter', 'true');
      localStorage.setItem('lumo_sitter_id', 'stale-sitter-999');
      localStorage.setItem('lumo_sitter_email', 'stale@example.com');
    });

    await page.goto('/petsitting?tab=sitter&section=sitter-dashboard');
    await expect(page.getByTestId('sitter-signedout-screen')).toBeVisible();
    await expect(page.getByTestId('sitter-signedout-signin-btn')).toBeVisible();
    await expect(page.getByTestId('sitter-signedout-become-btn')).toBeVisible();
    await expect(page.getByTestId('sitter-unified-dashboard')).toHaveCount(0);
    await expect(page.getByText('Pending Review')).toHaveCount(0);
    await expect(page.getByText('$0/night')).toHaveCount(0);
    await page.screenshot({ path: `${ARTIFACT_DIR}/after_sitter_signedout_390x844.png` });

    // Signed-in non-sitter sees Become a Sitter form, never Sitter Dashboard placeholders
    signedIn = true;
    await injectAuthSession(page, TEST_USER_EMAIL);
    await page.goto('/petsitting?tab=sitter&section=sitter-dashboard');
    await expect(page.getByRole('heading', { name: 'Join as a Pet Sitter' })).toBeVisible();
    await expect(page.getByTestId('sitter-unified-dashboard')).toHaveCount(0);
    await expect(page.getByText('Pending Review')).toHaveCount(0);
    await expect(page.getByText('$0/night')).toHaveCount(0);
  });
});
