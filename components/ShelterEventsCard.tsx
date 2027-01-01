'use client';

import { useEffect, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { getSessionAuthHeaders } from '@/lib/authHelper';

type CalendarState = {
  connected: boolean;
  calendar: { ical_url: string; last_synced_at: string | null; last_status: string | null; event_count: number | null } | null;
};

/** Shelter dashboard: paste one public calendar link and upcoming events show on the Lumo Bites map. */
export default function ShelterEventsCard() {
  const [state, setState] = useState<CalendarState | null>(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);

  const load = async () => {
    try {
      const res = await fetch('/api/events/calendar', { headers: await getSessionAuthHeaders() });
      if (res.ok) setState(await res.json());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/events/calendar', { headers: await getSessionAuthHeaders() });
        if (res.ok && !cancelled) setState(await res.json());
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const connect = async () => {
    setMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/events/calendar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await getSessionAuthHeaders()) },
        body: JSON.stringify({ url }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ text: data?.error || 'Could not connect that calendar.', error: true });
      } else {
        setMsg({
          text: data.count > 0
            ? `Connected. ${data.count} upcoming event${data.count === 1 ? '' : 's'} found. They now show on the map.`
            : 'Connected, but no upcoming events were found yet. Add events to your calendar and they will appear.',
          error: false,
        });
        setUrl('');
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      await fetch('/api/events/calendar', { method: 'DELETE', headers: await getSessionAuthHeaders() });
      setMsg({ text: 'Calendar disconnected. Your events were removed from the map.', error: false });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const cal = state?.calendar;

  return (
    <div data-testid="shelter-events-card" className="bg-white p-6 rounded-3xl border border-[#E8DDD4] space-y-3">
      <div className="flex items-center gap-2">
        <CalendarDays className="w-5 h-5 text-orange-600" />
        <h3 className="font-extrabold text-[#2E2419] text-base">Events on the map</h3>
      </div>
      <p className="text-xs text-gray-600 leading-relaxed">
        Paste the public link to your calendar once. Adoption days, clinics and other events will show on the Lumo Bites
        map and update automatically. In Google Calendar, use the &quot;Secret address in iCal format&quot; or the public
        calendar link (it ends in .ics).
      </p>

      {cal ? (
        <div className="bg-[#FAF6F2] border border-[#E2D5C8] rounded-xl p-3 text-xs text-[#4A3E3D] space-y-1">
          <p className="font-bold text-emerald-700">Connected · {cal.event_count ?? 0} upcoming event{cal.event_count === 1 ? '' : 's'}</p>
          {cal.last_synced_at && <p>Last updated {new Date(cal.last_synced_at).toLocaleString()}</p>}
          {cal.last_status && cal.last_status !== 'ok' && <p className="text-red-700">Last update problem: {cal.last_status}</p>}
          <button
            type="button"
            onClick={disconnect}
            disabled={busy}
            className="mt-1 text-xs font-bold text-red-700 underline bg-transparent border-none p-0 cursor-pointer disabled:opacity-50"
          >
            Disconnect calendar
          </button>
        </div>
      ) : null}

      <div className="flex flex-col sm:flex-row gap-2">
        <input
          data-testid="shelter-events-url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://calendar.google.com/calendar/ical/.../basic.ics"
          className="flex-1 bg-[#FAF6F2] border border-[#E2D5C8] rounded-xl px-3.5 py-2.5 text-[#2E2419] text-base focus:outline-none focus:border-[#8B5E3C]"
        />
        <button
          type="button"
          data-testid="shelter-events-connect"
          onClick={connect}
          disabled={busy || url.trim().length < 10}
          className="bg-[#8B5E3C] text-white font-bold text-sm px-4 py-2.5 rounded-xl disabled:opacity-50 cursor-pointer"
        >
          {busy ? 'Reading...' : cal ? 'Replace link' : 'Connect'}
        </button>
      </div>
      {msg && (
        <p data-testid="shelter-events-msg" className={`text-xs font-bold ${msg.error ? 'text-red-700' : 'text-emerald-700'}`}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
