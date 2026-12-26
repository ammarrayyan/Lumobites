export const AI_MODELS = {
  sonnet: 'claude-sonnet-5-5',
} as const;

export const FRIENDLY_SCAN_UNAVAILABLE_MESSAGE =
  'Scanning is temporarily unavailable, try again soon';

export const UNSUPPORTED_SONNET_5_5_PARAMS = [
  'temperature',
  'top_p',
  'top_k',
  'response_format',
  'thinking',
] as const;

export interface AnthropicMessagesOptions {
  apiKey: string;
  messages: Array<{
    role: 'user' | 'assistant';
    content: unknown;
  }>;
  maxTokens?: number;
  model?: string;
  system?: string;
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
 * Builds an Anthropic Messages API request body containing ONLY parameters
 * accepted by `claude-sonnet-5-5` (explicitly excluding `temperature`, `top_p`,
 * `top_k`, `response_format`, and `thinking`).
 */
export function buildAnthropicMessagesPayload(
  opts: Pick<AnthropicMessagesOptions, 'messages' | 'maxTokens' | 'model' | 'system'>
): {
  model: string;
  max_tokens: number;
  messages: Array<{ role: 'user' | 'assistant'; content: unknown }>;
  system?: string;
} {
  const payload: {
    model: string;
    max_tokens: number;
    messages: Array<{ role: 'user' | 'assistant'; content: unknown }>;
    system?: string;
  } = {
    model: opts.model || AI_MODELS.sonnet,
    max_tokens: opts.maxTokens ?? 1024,
    messages: opts.messages,
  };
  if (typeof opts.system === 'string' && opts.system.trim()) {
    payload.system = opts.system;
  }
  return payload;
}

/**
 * Extracts concatenated text blocks from an Anthropic Messages response payload.
 */
export function extractAnthropicText(data: unknown): string {
  const blocks = (data as { content?: Array<{ type?: string; text?: string }> } | null)?.content;
  if (!Array.isArray(blocks)) return '';
  const textBlock = blocks.find((c) => c?.type === 'text' && typeof c.text === 'string');
  if (textBlock?.text) return textBlock.text;
  return typeof blocks[0]?.text === 'string' ? blocks[0].text : '';
}

/**
 * Strips ```json / ``` markdown fences and trims text for JSON parsing.
 */
export function stripMarkdownJsonFences(raw: string): string {
  return raw.replace(/```json|```/gi, '').trim();
}

/**
 * Recovers complete JSON objects from a partially truncated JSON array string
 * (e.g. if an AI list hits max_tokens mid-item).
 */
export function parseJsonArrayWithRecovery<T = unknown>(rawText: string): T[] {
  const cleaned = stripMarkdownJsonFences(rawText);
  const start = cleaned.indexOf('[');
  if (start === -1) {
    return [];
  }
  const end = cleaned.lastIndexOf(']');
  if (end > start) {
    try {
      const parsed = JSON.parse(cleaned.slice(start, end + 1));
      if (Array.isArray(parsed)) return parsed as T[];
    } catch {
      // Fall through to object-by-object recovery
    }
  }

  const recovered: T[] = [];
  let inString = false;
  let escape = false;
  let depth = 0;
  let objStart = -1;

  for (let i = start + 1; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0 && objStart !== -1) {
        try {
          recovered.push(JSON.parse(cleaned.slice(objStart, i + 1)) as T);
        } catch {
          // Skip malformed fragment
        }
        objStart = -1;
      }
    }
  }
  return recovered;
}

/**
 * Shared Anthropic Messages API helper pinned to AI_MODELS.sonnet (`claude-sonnet-5-5`).
 * Sends identical parameter shape across every route (`/api/scan`, search, matching, vision, etc.).
 */
export async function callAnthropicMessages(opts: AnthropicMessagesOptions): Promise<Response> {
  const fetcher = opts.fetchImpl || fetch;
  const baseUrl = 'https://api.anthropic.com/v1/messages';
  const url = opts.queryString ? `${baseUrl}?${opts.queryString}` : baseUrl;

  const payload = buildAnthropicMessagesPayload({
    model: opts.model,
    maxTokens: opts.maxTokens,
    messages: opts.messages,
    system: opts.system,
  });

  return fetcher(url, {
    method: 'POST',
    ...(opts.cache ? { cache: opts.cache } : {}),
    signal: opts.signal ?? AbortSignal.timeout(25000),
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

    const textContent = extractAnthropicText(data);
    const cleanText = stripMarkdownJsonFences(textContent);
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
