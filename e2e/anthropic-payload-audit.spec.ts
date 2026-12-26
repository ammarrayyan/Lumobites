import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import {
  AI_MODELS,
  UNSUPPORTED_SONNET_5_5_PARAMS,
  buildAnthropicMessagesPayload,
  callAnthropicMessages,
  extractAnthropicText,
  parseJsonArrayWithRecovery,
} from '../lib/aiModels';
import { executeMapAiSearch } from '../lib/mapAiSearch';

const AUDIT_CALLERS = [
  'app/api/scan/route.ts',
  'lib/mapAiSearch.ts',
  'app/api/petsitting/ai-search/route.ts',
  'app/api/vision/route.ts',
  'app/api/vision-food/route.ts',
  'app/api/twin/route.ts',
  'app/api/adoption/ai-match/route.ts',
  'app/api/adoption/visual-match/route.ts',
  'app/api/lost-pets/search-by-photo/route.ts',
  'app/api/lost-pets/route.ts',
  'app/api/petsitting/request/route.ts',
  'app/api/admin/backfill-pets/route.ts',
  'app/api/admin/integrations-extended/route.ts',
  'app/api/admin/run-pet-matches/route.ts',
];

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

test.describe('Anthropic claude-sonnet-5-5 Payload & Route Audit', () => {
  test('all 14 AI routes centralize through lib/aiModels.ts and omit unsupported params', () => {
    const root = process.cwd();
    const allFiles = [
      ...collectTsFiles(path.join(root, 'app')),
      ...collectTsFiles(path.join(root, 'lib')),
    ];

    // Zero direct fetch('https://api.anthropic.com...') calls outside lib/aiModels.ts
    const directFetchers: string[] = [];
    for (const file of allFiles) {
      const rel = path.relative(root, file).replace(/\\/g, '/');
      if (rel === 'lib/aiModels.ts') continue;
      const src = fs.readFileSync(file, 'utf8');
      if (src.includes('api.anthropic.com')) {
        directFetchers.push(rel);
      }
    }
    expect(directFetchers).toEqual([]);

    // Every audited caller invokes callAnthropicMessages or analyzeIngredientsWithModel cleanly
    for (const rel of AUDIT_CALLERS) {
      const full = path.join(root, rel);
      expect(fs.existsSync(full)).toBe(true);
      const src = fs.readFileSync(full, 'utf8');
      const usesSharedHelper =
        src.includes('callAnthropicMessages') || src.includes('analyzeIngredientsWithModel');
      expect(usesSharedHelper).toBe(true);

      for (const badParam of UNSUPPORTED_SONNET_5_5_PARAMS) {
        const paramRegex = new RegExp(`\\b${badParam}\\s*:`);
        expect(paramRegex.test(src)).toBe(false);
      }
    }
  });

  test('callAnthropicMessages strips unsupported params and sends clean claude-sonnet-5-5 body', async () => {
    let capturedBody: Record<string, unknown> = {};
    let capturedHeaders: Record<string, string> = {};

    const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body || '{}'));
      capturedHeaders = (init?.headers || {}) as Record<string, string>;
      return new Response(
        JSON.stringify({ content: [{ type: 'text', text: '{"ok":true}' }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const unsafeOpts = {
      apiKey: 'fake-key',
      model: AI_MODELS.sonnet,
      maxTokens: 1024,
      messages: [{ role: 'user' as const, content: 'hello' }],
      temperature: 0.1,
      top_p: 0.9,
      top_k: 40,
      thinking: { type: 'enabled' },
      response_format: { type: 'json_object' },
      fetchImpl: mockFetch,
    };

    const payload = buildAnthropicMessagesPayload(unsafeOpts);
    expect(Object.keys(payload).sort()).toEqual(['max_tokens', 'messages', 'model']);

    await callAnthropicMessages(unsafeOpts);
    expect(capturedBody.model).toBe('claude-sonnet-5-5');
    expect(capturedBody.max_tokens).toBe(1024);
    for (const badParam of UNSUPPORTED_SONNET_5_5_PARAMS) {
      expect(capturedBody[badParam]).toBeUndefined();
    }
    expect(capturedHeaders['anthropic-version']).toBe('2023-06-01');
  });

  test('executeMapAiSearch sends valid claude-sonnet-5-5 body with no temperature and returns Claude matchedIds without refund', async () => {
    let sentBody: Record<string, unknown> = {};
    const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      sentBody = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                layer: 'adopt',
                locationQuery: '40202',
                filterPatch: { adoptSpecies: 'cat', adoptAge: 'senior' },
                matchedIds: ['rg-senior-cat-1'],
                summary: 'Showing senior cats near 40202',
              }),
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    let refundedCalled = false;
    const res = await executeMapAiSearch({
      verifiedEmail: 'qa@example.com',
      body: {
        query: 'calm senior cat to adopt near 40202',
        currentLocation: '40202',
        items: [
          {
            id: 'rg-senior-cat-1',
            layer: 'adopt',
            title: 'Whiskers',
            subtitle: 'Domestic Short Hair',
            species: 'cat',
            age: 'senior',
            city: 'Louisville, KY',
            distance: 2.1,
          },
        ],
      },
      request: new Request('https://lumobites.net/api/map/ai-search', { method: 'POST' }),
      apiKeyOverride: 'fake-key',
      fetchImpl: mockFetch,
      checkUsageFn: async () => ({
        allowed: true,
        isPro: false,
        usageLogId: 'log-1',
      }),
      refundUsageFn: async () => {
        refundedCalled = true;
      },
    });

    expect(sentBody.model).toBe('claude-sonnet-5-5');
    expect(sentBody.temperature).toBeUndefined();
    expect(sentBody.max_tokens).toBe(1024);
    expect(res.status).toBe(200);
    expect(refundedCalled).toBe(false);
    expect(res.payload.refunded).toBeUndefined();
    expect(res.payload.matchedIds).toEqual(['rg-senior-cat-1']);
    expect(res.payload.summary).toBe('Showing senior cats near 40202');
  });

  test('parseJsonArrayWithRecovery recovers complete rankings when Anthropic JSON array truncates mid-string', () => {
    const truncated = `[
      {"id":"s1","type":"sitter","score":95,"reason":"Great match for two large dogs."},
      {"id":"s2","type":"sitter","score":88,"reason":"Experienced overnight walker with`;
    const recovered = parseJsonArrayWithRecovery<{ id: string; score: number }>(truncated);
    expect(recovered).toHaveLength(1);
    expect(recovered[0].id).toBe('s1');
    expect(recovered[0].score).toBe(95);

    const ext = extractAnthropicText({
      content: [
        { type: 'thinking', text: 'internal' } as unknown as { type?: string; text?: string },
        { type: 'text', text: '[{"id":"s1"}]' },
      ],
    });
    expect(ext).toBe('[{"id":"s1"}]');
  });
});
