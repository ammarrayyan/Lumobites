export const AI_MODELS = {
  sonnet: 'claude-sonnet-5-5',
} as const;

export const FRIENDLY_SCAN_UNAVAILABLE_MESSAGE =
  'Scanning is temporarily unavailable, try again soon';

export interface AnthropicMessagesOptions {
  apiKey: string;
  messages: Array<{
    role: 'user' | 'assistant';
    content: unknown;
  }>;
  maxTokens?: number;
  temperature?: number;
  model?: string;
  queryString?: string;
  signal?: AbortSignal;
  cache?: RequestCache;
  fetchImpl?: typeof fetch;
}

export interface IngredientScanResult {
  ok: true;
  grade: string;
  dangerous: Array<{ name: string; reason: string }>;
  concerning: Array<{ name: string; reason: string }>;
  safe: Array<{ name: string }>;
  summary: string;
}

export interface IngredientScanError {
  ok: false;
  error: string;
}

/**
 * Shared Anthropic Messages API helper pinned to AI_MODELS.sonnet (`claude-sonnet-5-5`).
 */
export async function callAnthropicMessages(opts: AnthropicMessagesOptions): Promise<Response> {
  const fetcher = opts.fetchImpl || fetch;
  const baseUrl = 'https://api.anthropic.com/v1/messages';
  const url = opts.queryString ? `${baseUrl}?${opts.queryString}` : baseUrl;

  const payload: Record<string, unknown> = {
    model: opts.model || AI_MODELS.sonnet,
    max_tokens: opts.maxTokens ?? 1024,
    messages: opts.messages,
  };
  if (typeof opts.temperature === 'number') {
    payload.temperature = opts.temperature;
  }

  return fetcher(url, {
    method: 'POST',
    ...(opts.cache ? { cache: opts.cache } : {}),
    ...(opts.signal ? { signal: opts.signal } : {}),
    headers: {
      'x-api-key': opts.apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
}

/**
 * Calls Anthropic with AI_MODELS.sonnet for pet food ingredient analysis.
 * Invokes `onFailure` before returning a sanitized user-facing error so failed
 * model calls never count against the user's AI allowance.
 */
export async function analyzeIngredientsWithModel({
  ingredients,
  apiKey,
  uniqueId,
  fetchImpl,
  onFailure,
}: {
  ingredients: string;
  apiKey: string;
  uniqueId?: string;
  fetchImpl?: typeof fetch;
  onFailure?: () => Promise<void> | void;
}): Promise<IngredientScanResult | IngredientScanError> {
  const reqId = uniqueId || Math.random().toString(36).substring(7) + '-' + Date.now();
  try {
    const response = await callAnthropicMessages({
      apiKey,
      model: AI_MODELS.sonnet,
      maxTokens: 2048,
      cache: 'no-store',
      queryString: `requestId=${encodeURIComponent(reqId)}`,
      fetchImpl,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `You are a pet food safety expert. Analyze these ingredients and identify any that are dangerous, concerning, or safe for cats and dogs. For each dangerous ingredient explain why. Respond in JSON only: {grade: A/B/C/D/F, dangerous: [{name, reason}], concerning: [{name, reason}], safe: [{name}], summary: one sentence overview}\n\nIngredients to analyze:\n${ingredients}`,
            },
          ],
        },
      ],
    });

    const data = await response.json().catch(() => null);

    if (!response.ok || !data) {
      console.error(`[Scan API] Claude API Error (${response.status}) for ID ${reqId}:`, data);
      await onFailure?.();
      return { ok: false, error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE };
    }

    const textContent =
      data.content?.find((c: { type?: string; text?: string }) => c.type === 'text')?.text || '';
    const cleanText = textContent.replace(/```json|```/g, '').trim();
    const result = JSON.parse(cleanText);

    return {
      ok: true,
      grade: result.grade || 'C',
      dangerous: result.dangerous || [],
      concerning: result.concerning || [],
      safe: result.safe || [],
      summary: result.summary || 'Ingredients analyzed successfully.',
    };
  } catch (err) {
    console.error(`[Scan API] Unexpected error for ID ${reqId}:`, err);
    await onFailure?.();
    return { ok: false, error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE };
  }
}
