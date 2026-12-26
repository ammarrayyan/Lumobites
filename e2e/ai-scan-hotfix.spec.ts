import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import {
  AI_MODELS,
  FRIENDLY_SCAN_UNAVAILABLE_MESSAGE,
  analyzeIngredientsWithModel,
} from '../lib/aiModels';
import { bypassTerms, injectAuthSession, TEST_USER_EMAIL } from './helpers/auth';

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

test.describe('Urgent Claude Scan Hotfix (claude-sonnet-5-5)', () => {
  test('repo contains zero retired/4.x/3.x Claude model IDs and centralizes claude-sonnet-5-5 in lib/aiModels.ts', () => {
    expect(AI_MODELS.sonnet).toBe('claude-sonnet-5-5');

    const root = process.cwd();
    const files = [
      ...collectSourceFiles(path.join(root, 'app')),
      ...collectSourceFiles(path.join(root, 'components')),
      ...collectSourceFiles(path.join(root, 'lib')),
    ];

    const retiredPattern = /claude-(sonnet-4-5|sonnet-4-6|haiku-4-5|opus-4-5|3-[a-z0-9-]+)/i;
    const offending: string[] = [];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      if (retiredPattern.test(content)) {
        offending.push(path.relative(root, file));
      }
    }

    expect(offending).toEqual([]);

    // Confirm updated cost config in lib/aiLimiter.ts
    const limiterSrc = fs.readFileSync(path.join(root, 'lib', 'aiLimiter.ts'), 'utf8');
    expect(limiterSrc).toContain('ingredient_scanner: { estimatedCostPerCall: 0.002 }');
    expect(limiterSrc).toContain('vision_scanner:     { estimatedCostPerCall: 0.007 }');
    expect(limiterSrc).toContain('export async function refundAiUsage');
  });

  test('analyzeIngredientsWithModel sends claude-sonnet-5-5, parses valid response, and sanitizes errors + refunds allowance on failure', async () => {
    let sentModel = '';
    const okFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body || '{}'));
      sentModel = parsed.model;
      return new Response(
        JSON.stringify({
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                grade: 'A',
                dangerous: [],
                concerning: [],
                safe: [{ name: 'Deboned Chicken' }, { name: 'Brown Rice' }],
                summary: 'Simple, wholesome recipe with no risky ingredients.',
              }),
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    let refundCount = 0;
    const success = await analyzeIngredientsWithModel({
      ingredients: 'Deboned Chicken, Brown Rice',
      apiKey: 'test-key',
      fetchImpl: okFetch,
      onFailure: () => {
        refundCount += 1;
      },
    });

    expect(sentModel).toBe('claude-sonnet-5-5');
    expect(refundCount).toBe(0);
    expect(success.ok).toBe(true);
    if (success.ok) {
      expect(success.grade).toBe('A');
      expect(success.safe).toHaveLength(2);
    }

    // 404 model retired / not found -> must NEVER leak raw Anthropic message & MUST refund
    const retiredFetch = (async () =>
      new Response(
        JSON.stringify({
          type: 'error',
          error: {
            type: 'not_found_error',
            message: "The model 'claude-sonnet-4-5' was not found or retired",
          },
        }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const failed = await analyzeIngredientsWithModel({
      ingredients: 'Deboned Chicken',
      apiKey: 'test-key',
      fetchImpl: retiredFetch,
      onFailure: () => {
        refundCount += 1;
      },
    });

    expect(refundCount).toBe(1);
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.error).toBe(FRIENDLY_SCAN_UNAVAILABLE_MESSAGE);
      expect(failed.error).not.toContain('not_found_error');
      expect(failed.error).not.toContain('claude-sonnet-4-5');
    }

    // Network throw -> must NEVER leak raw exception & MUST refund
    const throwingFetch = (async () => {
      throw new Error('ECONNRESET internal upstream socket failure');
    }) as typeof fetch;

    const threw = await analyzeIngredientsWithModel({
      ingredients: 'Deboned Chicken',
      apiKey: 'test-key',
      fetchImpl: throwingFetch,
      onFailure: () => {
        refundCount += 1;
      },
    });

    expect(refundCount).toBe(2);
    expect(threw.ok).toBe(false);
    if (!threw.ok) {
      expect(threw.error).toBe(FRIENDLY_SCAN_UNAVAILABLE_MESSAGE);
      expect(threw.error).not.toContain('ECONNRESET');
    }
  });

  test('/scan UI renders mocked model analysis cleanly and handles 503 failure with friendly error + scan-count rollback', async ({
    page,
    request,
  }) => {
    // 1. Live route boundary checks
    const missingIngredients = await request.post('/api/scan', {
      data: { ingredients: '   ' },
    });
    expect(missingIngredients.status()).toBe(400);

    const signedOutRes = await request.post('/api/scan', {
      data: { ingredients: 'Chicken, Rice' },
    });
    expect(signedOutRes.status()).toBe(429);

    // 2. UI flow with mocked /api/scan success then 503 unavailable
    await bypassTerms(page);
    await injectAuthSession(page, TEST_USER_EMAIL);

    let mode: 'success' | 'error' = 'success';
    await page.route('**/api/scan', async (route) => {
      if (mode === 'success') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            grade: 'A',
            dangerous: [],
            concerning: [],
            safe: [{ name: 'Chicken Meal' }, { name: 'Oatmeal' }],
            summary: 'Wholesome pet-safe ingredients.',
          }),
        });
      } else {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE,
          }),
        });
      }
    });

    await page.goto('/scan');
    await page.getByRole('button', { name: 'Manual Entry' }).click();
    const textarea = page.locator('textarea[placeholder*="Chicken"]');
    await textarea.fill('Chicken Meal, Oatmeal');
    await page.getByRole('button', { name: 'Analyze Ingredients' }).click();

    await expect(page.getByText('Wholesome pet-safe ingredients.')).toBeVisible();
    await expect(page.getByText('Chicken Meal').first()).toBeVisible();

    // Now simulate model error on fresh /scan visit with local count 0 -> stays 0 after failed scan
    mode = 'error';
    await page.goto('/scan');
    await page.evaluate(() => {
      localStorage.setItem('lumo_scan_count', '0');
    });
    await page.getByRole('button', { name: 'Manual Entry' }).click();
    await page.locator('textarea[placeholder*="Chicken"]').fill('Chicken Meal, Oats');
    await page.getByRole('button', { name: 'Analyze Ingredients' }).click();

    await expect(page.getByText(FRIENDLY_SCAN_UNAVAILABLE_MESSAGE)).toBeVisible();
    const afterCount = await page.evaluate(() => localStorage.getItem('lumo_scan_count'));
    expect(afterCount).toBe('0');
  });
});
