import { AI_MODELS } from '@/lib/aiModels';
import { US_STATES, normalizeUsState } from '@/lib/usStates';

/**
 * "Events found online" — the AI searches the web for pet events in one city and the
 * result is saved for a week so everyone in that city shares it.
 * Every event must carry a link that appeared in the search results (no invented links).
 */

/** Open to every US city (and only US cities). Other countries are not searched yet. */
export function canSearchCity(city: string, state?: string | null): boolean {
  return !!city.trim() && normalizeUsState(state) !== null;
}

export const EVENT_LIST_FRESH_DAYS = 7;
/** An empty list may be retried soon so people are not stuck with a blank page (the daily limit still applies). */
export const EVENT_EMPTY_RETRY_MINUTES = 15;
/** Anyone can tap "Update this list" anytime, but a city just updated is not searched again within this time. */
export const EVENT_FORCE_COOLDOWN_MINUTES = 60;

export type FoundEvent = {
  title: string;
  /** ISO date or date-time as found online */
  startsAt: string;
  location: string;
  url: string;
  summary: string;
};

export function makeCityKey(city: string, state?: string | null): string {
  const c = city.toLowerCase().replace(/[^a-z\s-]/g, '').trim().replace(/\s+/g, '-');
  const abbr = normalizeUsState(state);
  const s = (abbr || (state || '').toLowerCase().replace(/[^a-z\s]/g, '').trim()).toLowerCase().replace(/\s+/g, '-');
  return s ? `${c}-${s}` : c;
}

export function isCityFresh(row: { refreshed_at: string; last_attempt_at?: string | null; events: unknown }): boolean {
  const events = Array.isArray(row.events) ? row.events : [];
  const refreshed = new Date(row.refreshed_at).getTime();
  const ageMs = Date.now() - refreshed;
  if (events.length === 0) {
    const attempted = new Date(row.last_attempt_at || row.refreshed_at).getTime();
    return Date.now() - attempted < EVENT_EMPTY_RETRY_MINUTES * 60 * 1000;
  }
  return ageMs < EVENT_LIST_FRESH_DAYS * 24 * 3600 * 1000;
}

/** Drops events whose date already passed. Date-only values count until the end of that day. */
export function upcomingOnly(events: FoundEvent[]): FoundEvent[] {
  const now = Date.now();
  return events.filter((e) => {
    const t = Date.parse(e.startsAt);
    if (Number.isNaN(t)) return false;
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(e.startsAt.trim());
    return (dateOnly ? t + 24 * 3600 * 1000 : t) >= now;
  });
}

function norm(t: string): string {
  return t.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}

function sameEvent(a: FoundEvent, b: FoundEvent): boolean {
  if (a.startsAt.slice(0, 10) !== b.startsAt.slice(0, 10)) return false;
  if (a.url && a.url === b.url) return true;
  const ta = norm(a.title);
  const tb = norm(b.title);
  return !!ta && (ta === tb || ta.includes(tb) || tb.includes(ta));
}

/** A refresh adds new events and updates ones it found again, but never loses upcoming events the last list had. */
export function mergeEvents(previous: FoundEvent[], fresh: FoundEvent[], max = 40): FoundEvent[] {
  const merged: FoundEvent[] = [...fresh];
  for (const old of upcomingOnly(previous)) {
    if (!merged.some((e) => sameEvent(e, old))) merged.push(old);
  }
  return merged
    .sort((x, y) => Date.parse(x.startsAt) - Date.parse(y.startsAt))
    .slice(0, max);
}

function cleanText(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

export type CitySearchStats = { sources: number; found: number; kept: number };

export type CitySearchResult =
  | { ok: true; events: FoundEvent[]; stats: CitySearchStats }
  | { ok: false; error: string };

/** Compares links loosely: ignores http/https, www, query, hash and a trailing slash. */
function looseKey(u: string): string {
  try {
    const x = new URL(u);
    return `${x.hostname.replace(/^www\./, '')}${x.pathname}`.replace(/\/$/, '').toLowerCase();
  } catch {
    return '';
  }
}

function hostKey(u: string): string {
  try {
    return new URL(u).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

export async function searchCityEvents(city: string, state: string): Promise<CitySearchResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return { ok: false, error: 'not_configured' };

  const today = new Date().toISOString().slice(0, 10);
  const abbr = normalizeUsState(state);
  if (!abbr) return { ok: false, error: 'us_only' };
  const place = `${city}, ${abbr}`;

  const prompt = `Today is ${today}. Find pet-related events happening in or very near ${place} in the next 60 days.
Include: adoption events, pet-friendly festivals and markets, dog walks and runs, vaccination or low-cost clinics, pet expos, shelter fundraisers, and dog-friendly meetups.
Exclude: anything already past, events with no specific date, and online-only events.

Search the web, then reply with ONLY a JSON array (no other text). Each item:
{"title": string, "startsAt": "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM" (local time), "location": string (venue and city), "url": string (the exact page you found it on), "summary": string (one short sentence, facts only)}
Only include an event if a web page you found states its date. Never guess a date. If you find nothing reliable, reply with [].`;

  const messages: Array<{ role: 'user' | 'assistant'; content: unknown }> = [{ role: 'user', content: prompt }];
  const seenUrls: string[] = [];
  let finalText = '';

  try {
    // pause_turn means the search is still running: send the paused message back to continue (max 3 times).
    for (let round = 0; round < 3; round += 1) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal: AbortSignal.timeout(50000),
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: AI_MODELS.sonnet,
          max_tokens: 4096,
          messages,
          tools: [
            {
              type: 'web_search_20250305',
              name: 'web_search',
              max_uses: 4,
              user_location: { type: 'approximate', city, region: US_STATES[abbr], country: 'US' },
            },
          ],
        }),
      });
      if (!res.ok) {
        console.error('[cityEvents] Anthropic error', res.status);
        return { ok: false, error: 'ai_unavailable' };
      }
      const data = (await res.json()) as {
        stop_reason?: string;
        content?: Array<Record<string, unknown>>;
      };
      const blocks = Array.isArray(data.content) ? data.content : [];

      for (const b of blocks) {
        if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
          for (const r of b.content as Array<{ url?: string }>) {
            if (r?.url) seenUrls.push(r.url);
          }
        }
        // Pages the model cited also count as found pages.
        if (b.type === 'text' && Array.isArray(b.citations)) {
          for (const c of b.citations as Array<{ url?: string }>) {
            if (c?.url) seenUrls.push(c.url);
          }
        }
      }

      if (data.stop_reason === 'pause_turn') {
        messages.push({ role: 'assistant', content: blocks });
        continue;
      }
      finalText = blocks
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text as string)
        .join('\n');
      break;
    }
  } catch (err) {
    console.error('[cityEvents] search failed', err);
    return { ok: false, error: 'ai_unavailable' };
  }

  const looseSet = new Set(seenUrls.map(looseKey).filter(Boolean));
  const sourceCount = looseSet.size;
  const zeroStats: CitySearchStats = { sources: sourceCount, found: 0, kept: 0 };

  // The model may write a sentence before the list, so start at the first "[{" (or an empty "[]").
  const startMatch = /\[\s*\{/.exec(finalText);
  const end = finalText.lastIndexOf(']');
  if (!startMatch || end <= startMatch.index) return { ok: true, events: [], stats: zeroStats };

  let raw: unknown;
  try {
    raw = JSON.parse(finalText.slice(startMatch.index, end + 1));
  } catch {
    return { ok: false, error: 'bad_format' };
  }
  if (!Array.isArray(raw)) return { ok: true, events: [], stats: zeroStats };

  const events: FoundEvent[] = [];
  const seenTitles = new Set<string>();
  for (const item of raw as Array<Record<string, unknown>>) {
    const title = cleanText(item.title, 140);
    const startsAt = cleanText(item.startsAt, 25);
    let url = typeof item.url === 'string' ? item.url.trim() : '';
    if (!title || !startsAt || !/^https?:\/\//i.test(url)) continue;
    // Only real links: the exact page found in the search, or else another page found on the same site.
    if (!looseSet.has(looseKey(url))) {
      const sameSite = seenUrls.find((u) => hostKey(u) === hostKey(url));
      if (!sameSite) continue;
      url = sameSite;
    }
    const key = `${title.toLowerCase()}|${startsAt.slice(0, 10)}`;
    if (seenTitles.has(key)) continue;
    seenTitles.add(key);
    events.push({
      title,
      startsAt,
      location: cleanText(item.location, 160),
      url,
      summary: cleanText(item.summary, 220),
    });
  }

  const upcoming = upcomingOnly(events).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  return {
    ok: true,
    events: upcoming.slice(0, 25),
    stats: { sources: sourceCount, found: (raw as unknown[]).length, kept: Math.min(upcoming.length, 25) },
  };
}
