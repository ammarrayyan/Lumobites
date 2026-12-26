import { test, expect } from '@playwright/test';
import {
  AI_LIMIT_CONFIG,
  SHARED_MONTHLY_GLOBAL_CAP,
  MAP_AI_SEARCH_FREE_DAILY_LIMIT,
  MAP_AI_SEARCH_FREE_IP_DAILY_LIMIT,
  MAP_AI_SEARCH_PRO_DAILY_LIMIT,
  MAP_AI_SEARCH_FREE_LIMIT_MESSAGE,
  checkAndTrackAiUsage,
  refundAiUsage,
  type AiLimiterDeps,
  type ProStatusDetails,
} from '../lib/aiLimiter';
import {
  checkAndRecordOtpRateLimit,
  rollbackRateLimitAttempt,
} from '../lib/rateLimit';
import { executeMapAiSearch, heuristicParseMapQuery } from '../lib/mapAiSearch';
import { bypassTerms, injectAuthSession, TEST_USER_EMAIL } from './helpers/auth';

interface LogRow {
  id: string;
  feature: string;
  user_identifier: string;
  estimated_cost: number;
  created_at: string;
}

interface OtpLogRow {
  id: string;
  email: string;
  created_at: string;
}

function createInMemoryAiDb(initialRows: LogRow[] = []) {
  const rows: LogRow[] = [...initialRows];
  const otpRows: OtpLogRow[] = [];
  let seq = 1;

  const db = {
    from(table: string) {
      if (table === 'otp_requests_log') {
        const filters: Array<{ type: 'eq' | 'gte'; col: keyof OtpLogRow; val: string }> = [];
        let desc = false;
        let limitNum: number | null = null;

        const matchOtp = () => {
          const out = otpRows.filter((r) =>
            filters.every((f) => {
              const rv = String(r[f.col]);
              return f.type === 'eq' ? rv === f.val : rv >= f.val;
            })
          );
          if (desc) {
            out.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
          }
          return limitNum !== null ? out.slice(0, limitNum) : out;
        };

        const otpBuilder: Record<string, unknown> = {
          select() {
            return otpBuilder;
          },
          eq(col: keyof OtpLogRow, val: string) {
            filters.push({ type: 'eq', col, val });
            return otpBuilder;
          },
          gte(col: keyof OtpLogRow, val: string) {
            filters.push({ type: 'gte', col, val });
            return otpBuilder;
          },
          order(_col: keyof OtpLogRow, opts?: { ascending?: boolean }) {
            desc = opts?.ascending === false;
            return otpBuilder;
          },
          limit(n: number) {
            limitNum = n;
            return otpBuilder;
          },
          async maybeSingle() {
            const matched = matchOtp();
            return { data: matched[0] || null, error: null };
          },
          then(resolve: (val: unknown) => void) {
            const matched = matchOtp();
            resolve({ data: matched, count: matched.length, error: null });
          },
          async insert(payload: Array<{ email: string }> | { email: string }) {
            const arr = Array.isArray(payload) ? payload : [payload];
            for (const item of arr) {
              otpRows.push({
                id: `otp-${seq++}`,
                email: item.email,
                created_at: new Date().toISOString(),
              });
            }
            return { error: null };
          },
          delete() {
            return {
              async eq(col: keyof OtpLogRow, val: string) {
                const idx = otpRows.findIndex((r) => String(r[col]) === val);
                if (idx !== -1) otpRows.splice(idx, 1);
                return { error: null };
              },
            };
          },
        };

        return otpBuilder;
      }

      if (table !== 'ai_usage_logs') {
        throw new Error(`Unexpected table in test DB: ${table}`);
      }
      const filters: Array<{ type: 'eq' | 'neq' | 'gte'; col: keyof LogRow; val: string }> = [];

      const applyFilters = () =>
        rows.filter((r) =>
          filters.every((f) => {
            const rv = String(r[f.col]);
            if (f.type === 'eq') return rv === f.val;
            if (f.type === 'neq') return rv !== f.val;
            return rv >= f.val;
          })
        );

      const builder: Record<string, unknown> = {
        select() {
          return builder;
        },
        eq(col: keyof LogRow, val: string) {
          filters.push({ type: 'eq', col, val });
          return builder;
        },
        neq(col: keyof LogRow, val: string) {
          filters.push({ type: 'neq', col, val });
          return builder;
        },
        gte(col: keyof LogRow, val: string) {
          filters.push({ type: 'gte', col, val });
          return builder;
        },
        then(resolve: (val: unknown) => void) {
          const matched = applyFilters();
          resolve({
            data: matched.map((r) => ({ estimated_cost: r.estimated_cost })),
            count: matched.length,
            error: null,
          });
        },
        insert(payload: Omit<LogRow, 'id'>) {
          const row: LogRow = {
            id: `log-${seq++}`,
            ...payload,
          };
          rows.push(row);
          return {
            select() {
              return {
                async single() {
                  return { data: { id: row.id }, error: null };
                },
              };
            },
          };
        },
        delete() {
          return {
            async eq(col: keyof LogRow, val: string) {
              const idx = rows.findIndex((r) => String(r[col]) === val);
              if (idx !== -1) rows.splice(idx, 1);
              return { error: null };
            },
          };
        },
      };

      return builder;
    },
  };

  return {
    rows,
    otpRows,
    db: db as unknown as NonNullable<AiLimiterDeps['db']>,
  };
}

function makeDeps(db: NonNullable<AiLimiterDeps['db']>, proEmails: string[] = []): AiLimiterDeps {
  const proSet = new Set(proEmails.map((e) => e.toLowerCase()));
  return {
    db,
    getProStatus: async (email?: string | null): Promise<ProStatusDetails> => {
      const clean = (email || '').toLowerCase();
      if (proSet.has(clean)) {
        return {
          isPro: true,
          proSource: 'ai_member',
          rawSubscriptionStatus: 'active',
          billingHealthLabel: 'Active Member ($4.99/mo)',
        };
      }
      return {
        isPro: false,
        proSource: 'none',
        rawSubscriptionStatus: 'none',
        billingHealthLabel: 'N/A',
      };
    },
    checkIpRateLimit: (opts) => checkAndRecordOtpRateLimit({ ...opts, db }),
    rollbackIpRateLimit: (opts) => rollbackRateLimitAttempt({ ...opts, db }),
  };
}

function makeRequest(ip: string): Request {
  return new Request('https://lumobites.net/api/map/ai-search', {
    method: 'POST',
    headers: { 'x-forwarded-for': ip },
  });
}

test.describe('Map AI Search Allowance (map_ai_search)', () => {
  test('config sets map_ai_search cost to 0.005 and retains $100 monthly global cap', () => {
    expect(AI_LIMIT_CONFIG.map_ai_search.estimatedCostPerCall).toBe(0.005);
    expect(SHARED_MONTHLY_GLOBAL_CAP).toBe(100);
    expect(MAP_AI_SEARCH_FREE_DAILY_LIMIT).toBe(5);
    expect(MAP_AI_SEARCH_FREE_IP_DAILY_LIMIT).toBe(20);
    expect(MAP_AI_SEARCH_PRO_DAILY_LIMIT).toBe(15);
  });

  test('Free user: 5/day map_ai_search allowed, 6th blocked, separate from 2 lifetime scan/twin checks', async () => {
    const { rows, db } = createInMemoryAiDb();
    const deps = makeDeps(db, []);
    const email = 'free-bucket-user@example.com';

    for (let i = 1; i <= 5; i += 1) {
      const res = await checkAndTrackAiUsage({
        feature: 'map_ai_search',
        verifiedEmail: email,
        request: makeRequest(`198.51.100.${10 + (Date.now() % 10)}`),
        deps,
      });
      expect(res.allowed).toBe(true);
      expect(res.isPro).toBe(false);
    }

    expect(rows.filter((r) => r.feature === 'map_ai_search')).toHaveLength(5);
    expect(rows[0].estimated_cost).toBe(0.005);

    const sixth = await checkAndTrackAiUsage({
      feature: 'map_ai_search',
      verifiedEmail: email,
      request: makeRequest('198.51.100.11'),
      deps,
    });
    expect(sixth.allowed).toBe(false);
    expect(sixth.isPro).toBe(false);
    expect(sixth.used).toBe(5);
    expect(sixth.limit).toBe(5);
    expect(sixth.reason).toBe(MAP_AI_SEARCH_FREE_LIMIT_MESSAGE);

    const scan1 = await checkAndTrackAiUsage({
      feature: 'ingredient_scanner',
      verifiedEmail: email,
      deps,
    });
    const twin1 = await checkAndTrackAiUsage({
      feature: 'pet_twin',
      verifiedEmail: email,
      deps,
    });
    const scan3 = await checkAndTrackAiUsage({
      feature: 'vision_scanner',
      verifiedEmail: email,
      deps,
    });
    expect(scan1.allowed).toBe(true);
    expect(twin1.allowed).toBe(true);
    expect(scan3.allowed).toBe(false);
    expect(scan3.reason).toContain('both of your free AI checks');
  });

  test('Pro / Membership: 15/day on map_ai_search, completely separate from 5/day scan/twin/photo checks', async () => {
    const { rows, db } = createInMemoryAiDb();
    const proEmail = 'member-pro-user@example.com';
    const deps = makeDeps(db, [proEmail]);

    for (let i = 1; i <= 15; i += 1) {
      const res = await checkAndTrackAiUsage({
        feature: 'map_ai_search',
        verifiedEmail: proEmail,
        request: makeRequest('198.51.100.20'),
        deps,
      });
      expect(res.allowed).toBe(true);
      expect(res.isPro).toBe(true);
    }

    const sixteenth = await checkAndTrackAiUsage({
      feature: 'map_ai_search',
      verifiedEmail: proEmail,
      request: makeRequest('198.51.100.20'),
      deps,
    });
    expect(sixteenth.allowed).toBe(false);
    expect(sixteenth.isPro).toBe(true);
    expect(sixteenth.used).toBe(15);
    expect(sixteenth.limit).toBe(15);

    for (let i = 1; i <= 5; i += 1) {
      const scanRes = await checkAndTrackAiUsage({
        feature: 'ingredient_scanner',
        verifiedEmail: proEmail,
        deps,
      });
      expect(scanRes.allowed).toBe(true);
    }
    const sixthScan = await checkAndTrackAiUsage({
      feature: 'pet_twin',
      verifiedEmail: proEmail,
      deps,
    });
    expect(sixthScan.allowed).toBe(false);
    expect(rows.filter((r) => r.feature === 'map_ai_search')).toHaveLength(15);
    expect(rows.filter((r) => r.feature !== 'map_ai_search')).toHaveLength(5);
  });

  test('Per-IP 20/day sliding cap blocks 21st request on shared IP while permitting another IP', async () => {
    const { db, otpRows } = createInMemoryAiDb();
    const sharedIp = '198.51.100.77';
    const otherIp = '203.0.113.88';
    const deps = makeDeps(db, []);

    for (let u = 1; u <= 4; u += 1) {
      const email = `shared-ip-user-${u}@example.com`;
      for (let call = 1; call <= 5; call += 1) {
        const res = await checkAndTrackAiUsage({
          feature: 'map_ai_search',
          verifiedEmail: email,
          request: makeRequest(sharedIp),
          deps,
        });
        expect(res.allowed).toBe(true);
      }
    }

    expect(otpRows).toHaveLength(20);

    const blockedByIp = await checkAndTrackAiUsage({
      feature: 'map_ai_search',
      verifiedEmail: 'shared-ip-user-5@example.com',
      request: makeRequest(sharedIp),
      deps,
    });
    expect(blockedByIp.allowed).toBe(false);
    expect(blockedByIp.limit).toBe(20);
    expect(blockedByIp.reason).toContain('network today');

    const allowedOtherIp = await checkAndTrackAiUsage({
      feature: 'map_ai_search',
      verifiedEmail: 'shared-ip-user-5@example.com',
      request: makeRequest(otherIp),
      deps,
    });
    expect(allowedOtherIp.allowed).toBe(true);
  });

  test('Failed Anthropic fetch throw & non-OK error call refundAiUsage (zero user & IP count consumed)', async () => {
    const { rows, otpRows, db } = createInMemoryAiDb();
    const deps = makeDeps(db, []);
    const testIp = '198.51.100.99';
    const email = 'refund-check@example.com';

    const throwingFetch = (async () => {
      throw new Error('ECONNRESET network timeout');
    }) as typeof fetch;

    const nonOkFetch = (async () =>
      new Response('upstream error', { status: 502 })) as typeof fetch;

    const resThrow = await executeMapAiSearch({
      verifiedEmail: email,
      body: { query: 'calm senior cat near 40202', currentLocation: '40202', items: [] },
      request: makeRequest(testIp),
      apiKeyOverride: 'test-key',
      fetchImpl: throwingFetch,
      checkUsageFn: (args) => checkAndTrackAiUsage({ ...args, deps }),
      refundUsageFn: (id) => refundAiUsage(id, { db }),
    });

    expect(resThrow.status).toBe(200);
    expect(resThrow.payload.refunded).toBe(true);
    expect(resThrow.payload.summary).toBe('Showing senior cats near 40202');
    expect(rows).toHaveLength(0);
    expect(otpRows).toHaveLength(0);

    const resNonOk = await executeMapAiSearch({
      verifiedEmail: email,
      body: { query: 'lost dog near Louisville', currentLocation: 'Louisville', items: [] },
      request: makeRequest(testIp),
      apiKeyOverride: 'test-key',
      fetchImpl: nonOkFetch,
      checkUsageFn: (args) => checkAndTrackAiUsage({ ...args, deps }),
      refundUsageFn: (id) => refundAiUsage(id, { db }),
    });

    expect(resNonOk.status).toBe(200);
    expect(resNonOk.payload.refunded).toBe(true);
    expect(resNonOk.payload.summary).toBe('Showing lost dogs near Louisville');
    expect(rows).toHaveLength(0);
    expect(otpRows).toHaveLength(0);

    for (let i = 1; i <= 5; i += 1) {
      const okRes = await checkAndTrackAiUsage({
        feature: 'map_ai_search',
        verifiedEmail: email,
        request: makeRequest(testIp),
        deps,
      });
      expect(okRes.allowed).toBe(true);
    }
    expect(rows).toHaveLength(5);
    expect(otpRows).toHaveLength(5);
  });

  test('$100 monthly global cap still blocks map_ai_search when reached', async () => {
    const nowIso = new Date().toISOString();
    const { rows, db } = createInMemoryAiDb([
      {
        id: 'seed-cap',
        feature: 'pet_twin',
        user_identifier: 'other@example.com',
        estimated_cost: 100,
        created_at: nowIso,
      },
    ]);
    const res = await checkAndTrackAiUsage({
      feature: 'map_ai_search',
      verifiedEmail: 'cap-user@example.com',
      request: makeRequest('198.51.100.123'),
      deps: makeDeps(db, []),
    });
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain('high demand');
    expect(rows).toHaveLength(1);
  });

  test('Specific AI summary formatting & UI 5-per-day free limit modal on homepage', async ({ page }) => {
    expect(heuristicParseMapQuery('calm senior cat to adopt near 40202').summary).toBe(
      'Showing senior cats near 40202'
    );
    expect(heuristicParseMapQuery('overnight sitter near 40202').summary).toBe(
      'Showing overnight pet sitters near 40202'
    );

    await bypassTerms(page);
    await injectAuthSession(page, TEST_USER_EMAIL);

    let aiCallCount = 0;
    await page.route('**/api/petsitting/geocode**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ lat: 38.2527, lng: -85.7585, city: 'Louisville', state: 'KY' }),
      });
    });
    await page.route('**/api/map/listings**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          requiresLocation: false,
          appliedRadius: 25,
          widenedFrom: null,
          items: [],
          counts: { lost: 0, adopt: 0, sitter: 0, total: 0 },
        }),
      });
    });
    await page.route('**/api/map/ai-search', async (route) => {
      aiCallCount += 1;
      if (aiCallCount >= 2) {
        await route.fulfill({
          status: 429,
          contentType: 'application/json',
          body: JSON.stringify({
            error: MAP_AI_SEARCH_FREE_LIMIT_MESSAGE,
            isPro: false,
            used: 5,
            limit: 5,
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          layer: 'adopt',
          locationQuery: '40202',
          filterPatch: { adoptSpecies: 'cat', adoptAge: 'senior' },
          matchedIds: [],
          summary: 'Showing senior cats near 40202',
          featureUsed: 'map_ai_search',
        }),
      });
    });

    await page.goto('/');
    await page.getByTestId('unified-ai-search-input').fill('calm senior cat to adopt near 40202');
    await page.getByTestId('unified-ai-search-btn').click();
    await expect(page.getByTestId('unified-ai-summary')).toContainText(
      'Showing senior cats near 40202'
    );

    await page.getByTestId('unified-ai-search-input').fill('lost dog near 40202');
    await page.getByTestId('unified-ai-search-btn').click();
    await expect(page.getByText(MAP_AI_SEARCH_FREE_LIMIT_MESSAGE)).toBeVisible();
  });
});
