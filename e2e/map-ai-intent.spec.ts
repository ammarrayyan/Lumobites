import { test, expect } from '@playwright/test';
import { filterMatchedByIntent, type SafeItemSummary } from '../lib/mapAiSearch';

const items: SafeItemSummary[] = [
  { id: 'lost-cat', layer: 'lost', title: 'Buddy', subtitle: 'Lost cat', species: 'cat', city: 'Okolona, KY', distance: 9.8 },
  { id: 'lost-dog', layer: 'lost', title: 'Rex', subtitle: 'Lost dog', species: 'dog', city: 'Middletown, KY', distance: 11.9 },
  { id: 'adopt-cat', layer: 'adopt', title: 'Maple', subtitle: 'Senior cat', species: 'cat', age: 'senior', city: 'Louisville, KY', distance: 3 },
  { id: 'sitter-1', layer: 'sitter', title: 'Aula S.', subtitle: 'ID-checked Sitter', city: 'Douglass Hills, KY', distance: 0.5 },
  { id: 'sitter-2', layer: 'sitter', title: 'Sam P.', subtitle: 'ID-checked Sitter', city: 'Louisville, KY', distance: 2 },
];
const all = items.map((i) => i.id);

test.describe('Map AI search: matches must fit the query', () => {
  test('"cat black" keeps only cats and never sitters', () => {
    expect(filterMatchedByIntent('cat black', all, items)).toEqual(['lost-cat', 'adopt-cat']);
  });

  test('"sitter for two dogs" keeps only sitters', () => {
    expect(filterMatchedByIntent('sitter for two dogs', all, items)).toEqual(['sitter-1', 'sitter-2']);
  });

  test('"calm senior cat to adopt" never keeps sitters or dogs', () => {
    const out = filterMatchedByIntent('calm senior cat to adopt', all, items);
    expect(out).not.toContain('sitter-1');
    expect(out).not.toContain('lost-dog');
    expect(out).toContain('adopt-cat');
  });

  test('no match returns an empty list (no AI Match badges)', () => {
    expect(filterMatchedByIntent('purple elephant', [], items)).toEqual([]);
  });

  test('unknown ids from the model are dropped', () => {
    expect(filterMatchedByIntent('cat black', ['made-up-id', 'lost-cat'], items)).toEqual(['lost-cat']);
  });

  test('UI: "cat black" near Louisville with All chip scopes list, badges, and count, and Clear AI search restores all', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lumo_terms_accepted', 'true');
      localStorage.setItem('lumo_age_verified', 'true');
      localStorage.setItem('lumo_pro_email', 'ai-test@lumobites.net');
      localStorage.setItem('lumo_session_token', 'mock-token');
    });

    await page.route('**/api/account/session**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ signedIn: true, email: 'ai-test@lumobites.net', isSitter: false, sitterId: null }),
      });
    });

    await page.route('**/api/messages/inbox**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ counts: { totalUnread: 0 }, threads: [] }),
      });
    });

    await page.route('**/api/map/listings**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          center: { lat: 38.2527, lng: -85.7585, label: 'Louisville, KY' },
          radiusUsed: 25,
          widened: false,
          items: [
            {
              id: 'lost-cat',
              layer: 'lost',
              source: 'local',
              title: 'Shadow',
              subtitle: 'Lost cat • Black',
              city: 'Louisville, KY',
              lat: 38.25,
              lng: -85.75,
              distance: 1.2,
              species: 'cat',
              status: 'Lost',
              href: '/lost-pets/lost-cat',
              ctaLabel: 'I saw this pet',
            },
            {
              id: 'lost-dog',
              layer: 'lost',
              source: 'local',
              title: 'Rex',
              subtitle: 'Lost dog',
              city: 'Louisville, KY',
              lat: 38.24,
              lng: -85.74,
              distance: 2.1,
              species: 'dog',
              status: 'Lost',
              href: '/lost-pets/lost-dog',
              ctaLabel: 'I saw this pet',
            },
            {
              id: 'adopt-cat',
              layer: 'adopt',
              source: 'local',
              title: 'Maple',
              subtitle: 'Domestic Shorthair cat',
              city: 'Louisville, KY',
              lat: 38.26,
              lng: -85.76,
              distance: 3.0,
              species: 'cat',
              age: 'Adult',
              href: '/adoption?pet=adopt-cat',
              ctaLabel: 'Meet this pet',
            },
            {
              id: 'sitter-1',
              layer: 'sitter',
              source: 'local',
              title: 'Aula S.',
              subtitle: 'ID-checked Sitter',
              city: 'Louisville, KY',
              lat: 38.27,
              lng: -85.77,
              distance: 0.9,
              rating: 5,
              href: '/petsitting?sitter=sitter-1',
              ctaLabel: 'Request sitter',
            },
          ],
        }),
      });
    });

    await page.route('**/api/map/ai-search', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          layer: 'all',
          filterPatch: {},
          locationQuery: 'Louisville, KY',
          matchedIds: ['lost-cat', 'adopt-cat'],
          summary: 'Showing matching cats near Louisville, KY',
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page.getByRole('button', { name: 'I am 18 or older' }).click({ timeout: 4000 }).catch(() => {});
    await page.getByTestId('unified-map-location-input').fill('40202');
    await page.getByTestId('unified-map-search-btn').click();

    // Full list shows 3 pets and 1 sitter initially
    await expect(page.getByTestId('unified-map-count-line')).toContainText('3 pets and 1 sitter');
    await expect(page.getByTestId('unified-map-card-sitter-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-lost-dog')).toBeVisible();

    // Ask AI "cat black" with All chip on: only matched cats remain, with badges and updated count
    await page.getByTestId('unified-ai-search-input').fill('cat black');
    await page.getByTestId('unified-ai-search-btn').click();

    await expect(page.getByTestId('unified-map-card-lost-cat')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-adopt-cat')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-lost-dog')).toHaveCount(0);
    await expect(page.getByTestId('unified-map-card-sitter-1')).toHaveCount(0);
    await expect(page.getByTestId('unified-map-count-line')).toContainText('2 pets and 0 sitters');
    await expect(page.getByTestId('unified-map-list').getByText('AI Match')).toHaveCount(2);

    // Clear AI search restores the full list
    await page.getByRole('button', { name: 'Clear AI search' }).click();
    await expect(page.getByTestId('unified-map-count-line')).toContainText('3 pets and 1 sitter');
    await expect(page.getByTestId('unified-map-card-lost-dog')).toBeVisible();
    await expect(page.getByTestId('unified-map-card-sitter-1')).toBeVisible();
    await expect(page.getByTestId('unified-map-list').getByText('AI Match')).toHaveCount(0);
  });

  test('Ask AI "dog" with no matching dogs shows "No dogs found near <place>" and never shows sitters or all listings', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lumo_terms_accepted', 'true');
      localStorage.setItem('lumo_pro_email', 'ai-dog-tester@example.com');
      localStorage.setItem('lumo_account_session_token', 'mock-token');
    });
    await page.setViewportSize({ width: 390, height: 844 });

    await page.route('**/api/account/session**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ signedIn: true, email: 'ai-dog-tester@example.com', isSitter: false, sitterId: null }),
      });
    });

    await page.route('**/api/map/listings**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          center: { lat: 38.2527, lng: -85.7585, label: 'Louisville, KY' },
          radiusUsed: 25,
          widened: false,
          items: [
            {
              id: 'lost-cat-only',
              layer: 'lost',
              source: 'local',
              title: 'Shadow',
              subtitle: 'Lost cat • Black',
              city: 'Louisville, KY',
              lat: 38.25,
              lng: -85.75,
              distance: 1.2,
              species: 'cat',
              status: 'Lost',
              href: '/lost-pets/lost-cat-only',
              ctaLabel: 'I saw this pet',
            },
            {
              id: 'sitter-only-1',
              layer: 'sitter',
              source: 'local',
              title: 'Aula S.',
              subtitle: 'ID-checked Sitter',
              city: 'Louisville, KY',
              lat: 38.27,
              lng: -85.77,
              distance: 0.9,
              rating: 5,
              href: '/petsitting?sitter=sitter-only-1',
              ctaLabel: 'Request sitter',
            },
          ],
        }),
      });
    });

    await page.route('**/api/map/ai-search', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          layer: 'all',
          filterPatch: { lostSpecies: 'dog', adoptSpecies: 'dog' },
          matchedIds: [],
          summary: 'Showing dogs near Louisville, KY',
        }),
      });
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'I am 18 or older' }).click({ timeout: 4000 }).catch(() => {});
    await page.getByTestId('unified-map-location-input').fill('40202');
    await page.getByTestId('unified-map-search-btn').click();
    await expect(page.getByTestId('unified-map-list')).toContainText('Aula S.');

    await page.getByTestId('unified-ai-search-input').fill('dog');
    await page.getByTestId('unified-ai-search-btn').click();

    await expect(page.getByTestId('unified-map-empty-state')).toBeVisible();
    await expect(page.getByTestId('unified-map-empty-state')).toContainText('No dogs found near 40202');
    await expect(page.getByTestId('unified-map-card-sitter-only-1')).toHaveCount(0);
    await expect(page.getByTestId('unified-map-card-lost-cat-only')).toHaveCount(0);
    await expect(page.getByText('Aula S.')).toHaveCount(0);
  });
});
