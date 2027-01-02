'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, ExternalLink, Loader2, PawPrint } from 'lucide-react';
import { getSessionAuthHeaders } from '@/lib/authHelper';

type FoundEvent = { title: string; startsAt: string; location: string; url: string; summary: string; image?: string };

type CityData = {
  events: FoundEvent[];
  refreshedAt: string | null;
  fresh: boolean;
  canSearch: boolean;
  stats?: { sources: number; found: number; kept: number; withPhotos?: number };
};

/** "Sat, Jan 10 · 11:00 AM" — date-only values show just the day (no time-zone shift). */
function formatFoundWhen(startsAt: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(startsAt.trim());
  if (!m) return '';
  const hasTime = m[4] !== undefined;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hasTime ? Number(m[4]) : 12, hasTime ? Number(m[5]) : 0);
  if (Number.isNaN(d.getTime())) return '';
  const day = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  if (!hasTime) return day;
  return `${day} · ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'source';
  }
}

/** The event page's own picture when it has one; otherwise (or if it fails to load) a simple paw banner. */
function EventPicture({ image, host }: { image?: string; host: string }) {
  const [failed, setFailed] = useState(false);
  if (image && !failed) {
    return (
      <div className="relative w-full h-36 bg-[#FAF3EC]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={image}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
        <span className="absolute bottom-1 right-1 bg-black/55 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded">
          Photo: {host}
        </span>
      </div>
    );
  }
  return (
    <div className="w-full h-12 bg-[#FAF3EC] flex items-center justify-center text-[#C4622A]" aria-hidden="true">
      <PawPrint className="w-5 h-5" />
    </div>
  );
}

/** Pet events for one city, found online by AI and saved so everyone in that city shares one list. */
export default function CityEventsPanel({
  locationLabel,
  onCount,
}: {
  locationLabel: string;
  onCount?: (n: number) => void;
}) {
  const [city, state] = locationLabel.split(',').map((p) => p.trim());
  const [data, setData] = useState<CityData | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!city) return;
    let cancelled = false;
    (async () => {
      try {
        const qs = new URLSearchParams({ city, state: state || '' });
        const res = await fetch(`/api/events/city?${qs.toString()}`, { cache: 'no-store' });
        if (res.ok && !cancelled) {
          const json = await res.json();
          setData(json);
          onCount?.(Array.isArray(json.events) ? json.events.length : 0);
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [city, state, onCount]);

  const search = useCallback(async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/events/city', {
        method: 'POST',
        headers: await getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ city, state: state || '', force: (data?.events?.length ?? 0) > 0 }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setMsg('Sign in to search for events.');
        if (typeof window !== 'undefined') window.dispatchEvent(new Event('lumo-open-signin'));
      } else if (!res.ok) {
        setMsg(json.error || 'Event search is unavailable right now. Try again soon.');
      } else {
        setData(json);
        onCount?.(Array.isArray(json.events) ? json.events.length : 0);
        if (json.reused) setMsg('This list was just updated, so you already have the newest events.');
      }
    } catch {
      setMsg('Event search is unavailable right now. Try again soon.');
    } finally {
      setBusy(false);
    }
  }, [city, state, onCount, data]);

  if (!city) {
    return (
      <div className="bg-white border border-[#E8DDD4] rounded-[20px] p-4 text-xs text-[#6B5646]" data-testid="city-events-panel">
        Enter a city above to see pet events nearby.
      </div>
    );
  }

  const events = data?.events ?? [];
  const canSearch = !!data?.canSearch;
  const updated = data?.refreshedAt
    ? new Date(data.refreshedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : null;

  return (
    <div className="bg-white border border-[#E8DDD4] rounded-[20px] p-4 space-y-3" data-testid="city-events-panel">
      <div className="flex items-start gap-2">
        <CalendarDays className="w-4 h-4 text-orange-700 mt-0.5 shrink-0" />
        <div className="min-w-0">
          <h3 className="text-sm font-extrabold text-brand-espresso">Pet events near {city}</h3>
          <p className="text-[11px] text-[#6B5646] leading-snug">
            Found online{updated ? ` · updated ${updated}` : ''}. Dates can change, so check the link before you go.
          </p>
        </div>
      </div>

      {events.length > 0 && (
        <ul className="space-y-2" data-testid="city-events-list">
          {events.map((e) => (
            <li key={`${e.url}|${e.startsAt}|${e.title}`} className="border border-[#EFE4D9] rounded-2xl overflow-hidden">
              <EventPicture image={e.image} host={hostOf(e.url)} />
              <div className="p-3 space-y-1">
              <p className="text-[11px] font-extrabold text-orange-800">{formatFoundWhen(e.startsAt)}</p>
              <p className="text-sm font-bold text-brand-espresso leading-snug">{e.title}</p>
              {e.location && <p className="text-[11px] text-[#5E4B3C]">{e.location}</p>}
              {e.summary && <p className="text-xs text-[#6B5646] leading-snug">{e.summary}</p>}
              <a
                href={e.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#8B5E3C] hover:underline"
              >
                View on {hostOf(e.url)} <ExternalLink className="w-3 h-3" />
              </a>
              </div>
            </li>
          ))}
        </ul>
      )}

      {data && events.length === 0 && (
        <p className="text-xs text-[#6B5646]" data-testid="city-events-empty">
          {canSearch
            ? data.stats
              ? `Searched ${data.stats.sources} web pages and found ${data.stats.kept} upcoming pet events with a date and link. Try again in a few minutes.`
              : 'No events saved for this city yet.'
            : 'Event search is only available for US cities for now.'}
        </p>
      )}

      {canSearch && (
        <button
          type="button"
          data-testid="city-events-search"
          onClick={search}
          disabled={busy}
          className="bg-[#C4622A] hover:bg-[#A85020] text-white font-bold text-xs px-4 py-2 rounded-full cursor-pointer border-none disabled:opacity-60 inline-flex items-center gap-1.5"
        >
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {busy ? 'Searching the web… about 30 seconds' : events.length > 0 ? 'Update this list' : `Find events in ${city}`}
        </button>
      )}
      {data?.stats && typeof data.stats.withPhotos === 'number' && events.length > 0 && (
        <p className="text-[11px] text-[#6B5646] leading-snug" data-testid="city-events-photo-note">
          Photos found for {data.stats.withPhotos} of {events.length} events.
        </p>
      )}
      {canSearch && events.length > 0 && (
        <p className="text-[11px] text-[#6B5646] leading-snug">
          Updating uses 1 of your daily event searches. The new list is saved for everyone.
        </p>
      )}
      {msg && <p className="text-xs font-semibold text-[#8B5E3C]">{msg}</p>}
    </div>
  );
}
