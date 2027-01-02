import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { checkAndTrackAiUsage, refundAiUsage } from '@/lib/aiLimiter';
import {
  EVENT_FORCE_COOLDOWN_MINUTES,
  canSearchCity,
  type FoundEvent,
  isCityFresh,
  makeCityKey,
  mergeEvents,
  searchCityEvents,
  upcomingOnly,
} from '@/lib/cityEvents';

// Web search can take a while.
export const maxDuration = 60;

type ListRow = {
  city_key: string;
  city: string;
  state: string | null;
  events: unknown;
  refreshed_at: string;
  last_attempt_at: string | null;
  last_status: string | null;
};

function readInput(city: unknown, state: unknown) {
  const c = typeof city === 'string' ? city.trim().slice(0, 80) : '';
  const s = typeof state === 'string' ? state.trim().slice(0, 40) : '';
  return { city: c, state: s, key: c ? makeCityKey(c, s) : '' };
}

function shape(row: ListRow | null) {
  const events = row && Array.isArray(row.events) ? upcomingOnly(row.events as FoundEvent[]) : [];
  return {
    events,
    refreshedAt: row?.refreshed_at ?? null,
    fresh: row ? isCityFresh(row) : false,
  };
}

async function loadRow(key: string): Promise<{ row: ListRow | null; tableMissing: boolean }> {
  const { data, error } = await supabaseAdmin.from('city_event_lists').select('*').eq('city_key', key).maybeSingle();
  if (error) {
    // Table not created yet: behave as "no saved list".
    return { row: null, tableMissing: true };
  }
  return { row: (data as ListRow | null) ?? null, tableMissing: false };
}

/** Saved list for a city. Never calls the AI, so anyone (even signed out) can read it. */
export async function GET(request: NextRequest) {
  const { city, state, key } = readInput(
    request.nextUrl.searchParams.get('city'),
    request.nextUrl.searchParams.get('state')
  );
  if (!key) return NextResponse.json({ error: 'City required.' }, { status: 400 });

  const { row } = await loadRow(key);
  return NextResponse.json({
    city,
    state,
    cityKey: key,
    canSearch: canSearchCity(city, state),
    ...shape(row),
  });
}

/** Refresh a city's list. Signed-in only; uses the AI allowance; skipped while the saved list is fresh. */
export async function POST(request: NextRequest) {
  let usageLogId: string | null | undefined = null;
  let key = '';
  let previousAttempt: string | null = null;
  let hadRow = false;
  // A failed search must not leave a blank "fresh" list behind.
  const restoreAfterFailure = async () => {
    if (!key) return;
    if (hadRow) {
      await supabaseAdmin
        .from('city_event_lists')
        .update({ last_status: 'failed', ...(previousAttempt ? { last_attempt_at: previousAttempt } : {}) })
        .eq('city_key', key);
    } else if (usageLogId !== null) {
      await supabaseAdmin.from('city_event_lists').delete().eq('city_key', key);
    }
  };
  try {
    const body = await request.json().catch(() => ({}));
    const input = readInput(body?.city, body?.state);
    key = input.key;
    if (!key) return NextResponse.json({ error: 'City required.' }, { status: 400 });

    if (!canSearchCity(input.city, input.state)) {
      return NextResponse.json(
        { error: 'Event search is only available for US cities right now.' },
        { status: 403 }
      );
    }

    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!verifiedEmail) {
      return NextResponse.json({ error: 'Please sign in to search for events.' }, { status: 401 });
    }

    const { row, tableMissing } = await loadRow(key);
    if (tableMissing) {
      return NextResponse.json({ error: 'Events are not set up yet.' }, { status: 503 });
    }

    const force = body?.force === true;
    const justUpdated =
      !!row &&
      row.last_status?.startsWith('ok') === true &&
      Date.now() - new Date(row.refreshed_at).getTime() < EVENT_FORCE_COOLDOWN_MINUTES * 60 * 1000;

    // Saved list is still fresh (or was just updated by someone else): share it, no AI cost.
    // "Update this list" (force) skips the 7-day wait, but not the short cooldown right after an update.
    if (row && (force ? justUpdated : isCityFresh(row))) {
      return NextResponse.json({ city: input.city, state: input.state, cityKey: key, canSearch: true, ...shape(row), reused: true });
    }

    // Someone else is already refreshing this city.
    if (
      row?.last_status === 'searching' &&
      row.last_attempt_at &&
      Date.now() - new Date(row.last_attempt_at).getTime() < 3 * 60 * 1000
    ) {
      return NextResponse.json({ city: input.city, state: input.state, cityKey: key, canSearch: true, ...shape(row), reused: true });
    }

    const limitCheck = await checkAndTrackAiUsage({
      feature: 'event_search',
      verifiedEmail,
      request,
    });
    if (!limitCheck.allowed) {
      return NextResponse.json({ error: limitCheck.reason, isPro: limitCheck.isPro }, { status: 429 });
    }
    usageLogId = limitCheck.usageLogId;

    previousAttempt = row?.last_attempt_at ?? null;
    hadRow = !!row;
    await supabaseAdmin.from('city_event_lists').upsert(
      {
        city_key: key,
        city: input.city,
        state: input.state || null,
        events: row?.events ?? [],
        refreshed_at: row?.refreshed_at ?? new Date().toISOString(),
        last_attempt_at: new Date().toISOString(),
        last_status: 'searching',
      },
      { onConflict: 'city_key' }
    );

    const result = await searchCityEvents(input.city, input.state);
    if (!result.ok) {
      await refundAiUsage(usageLogId);
      await restoreAfterFailure();
      return NextResponse.json({ error: 'Event search is unavailable right now. Try again soon.' }, { status: 503 });
    }

    const nowIso = new Date().toISOString();
    const { data: saved, error: saveErr } = await supabaseAdmin
      .from('city_event_lists')
      .upsert(
        {
          city_key: key,
          city: input.city,
          state: input.state || null,
          events: mergeEvents(Array.isArray(row?.events) ? (row.events as FoundEvent[]) : [], result.events),
          refreshed_at: nowIso,
          last_attempt_at: nowIso,
          last_status: `ok: ${result.stats.sources} pages, ${result.stats.found} found, ${result.stats.kept} kept`,
        },
        { onConflict: 'city_key' }
      )
      .select('*')
      .single();
    if (saveErr) {
      console.error('[events/city] save failed', saveErr);
      await refundAiUsage(usageLogId);
      return NextResponse.json({ error: 'Event search is unavailable right now. Try again soon.' }, { status: 503 });
    }

    return NextResponse.json({ city: input.city, state: input.state, cityKey: key, canSearch: true, ...shape(saved as ListRow), stats: result.stats });
  } catch (err) {
    console.error('[events/city] error', err);
    await refundAiUsage(usageLogId);
    await restoreAfterFailure();
    return NextResponse.json({ error: 'Event search is unavailable right now. Try again soon.' }, { status: 503 });
  }
}
