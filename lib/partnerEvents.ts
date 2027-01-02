import ICAL from 'ical.js';
import dns from 'node:dns/promises';
import net from 'node:net';
import { supabaseAdmin } from '@/lib/supabase';

const MAX_BYTES = 2_000_000;
const WINDOW_DAYS = 90;
const MAX_EVENTS = 200;

export type ParsedEvent = {
  uid: string;
  title: string;
  description: string;
  location_text: string;
  url: string;
  starts_at: string;
  ends_at: string | null;
};

/** webcal:// -> https://, https only. */
export function normalizeCalendarUrl(raw: string): string | null {
  let s = (raw || '').trim();
  if (!s) return null;
  s = s.replace(/^webcal:\/\//i, 'https://');
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 10 || a === 127 || a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  const low = ip.toLowerCase();
  return low === '::1' || low.startsWith('fc') || low.startsWith('fd') || low.startsWith('fe80') || low.startsWith('::ffff:');
}

export async function assertPublicHost(url: string) {
  const host = new URL(url).hostname;
  if (net.isIP(host)) throw new Error('Use a calendar link from a website, not an IP address.');
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) throw new Error('That link is not allowed.');
  const addrs = await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error('That link is not allowed.');
}

async function fetchCalendarText(startUrl: string): Promise<string> {
  let url = startUrl;
  for (let hop = 0; hop < 3; hop += 1) {
    await assertPublicHost(url);
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'text/calendar, text/plain, */*', 'User-Agent': 'LumoBitesCalendarSync/1.0' },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      const next = loc ? normalizeCalendarUrl(new URL(loc, url).toString()) : null;
      if (!next) throw new Error('The calendar link redirected somewhere we cannot use.');
      url = next;
      continue;
    }
    if (!res.ok) throw new Error(`The calendar link answered with an error (${res.status}).`);
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_BYTES) throw new Error('That calendar file is too large.');
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error('That calendar file is too large.');
    return text;
  }
  throw new Error('Too many redirects.');
}

const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

export function parseIcs(text: string, now = new Date()): ParsedEvent[] {
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('That link is not a calendar (.ics) link.');
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents('vtimezone')) {
    try { ICAL.TimezoneService.register(tz); } catch { /* ignore */ }
  }
  const from = now.getTime();
  const until = from + WINDOW_DAYS * 86400000;
  const out: ParsedEvent[] = [];

  for (const vevent of root.getAllSubcomponents('vevent')) {
    if (out.length >= MAX_EVENTS) break;
    try {
      const status = String(vevent.getFirstPropertyValue('status') || '').toUpperCase();
      if (status === 'CANCELLED') continue;
      const ev = new ICAL.Event(vevent);
      if (ev.isRecurrenceException()) continue;
      const base = {
        uid: clip(ev.uid, 200) || `evt-${out.length}`,
        title: clip(ev.summary, 140),
        description: clip(ev.description, 500),
        location_text: clip(ev.location, 200),
        url: clip(String(vevent.getFirstPropertyValue('url') || ''), 300),
      };
      if (!base.title) continue;
      const push = (start: InstanceType<typeof ICAL.Time>, end: InstanceType<typeof ICAL.Time> | null) => {
        const s = start.toJSDate().getTime();
        if (s < from - 3600000 || s > until || out.length >= MAX_EVENTS) return;
        out.push({
          ...base,
          starts_at: new Date(s).toISOString(),
          ends_at: end ? new Date(end.toJSDate().getTime()).toISOString() : null,
        });
      };
      if (ev.isRecurring()) {
        const it = ev.iterator();
        let next = it.next();
        let guard = 0;
        while (next && guard < 400) {
          guard += 1;
          const d = ev.getOccurrenceDetails(next);
          if (d.startDate.toJSDate().getTime() > until) break;
          push(d.startDate, d.endDate);
          next = it.next();
        }
      } else {
        push(ev.startDate, ev.endDate);
      }
    } catch {
      // skip a bad event, keep the rest
    }
  }
  out.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  return out.slice(0, MAX_EVENTS);
}

/** Reads the calendar and replaces this shelter's upcoming events. Returns how many were saved. */
export async function syncShelterCalendar(shelterId: string, icalUrl: string): Promise<{ ok: boolean; count: number; error?: string }> {
  try {
    const url = normalizeCalendarUrl(icalUrl);
    if (!url) throw new Error('Please paste a full https calendar link (.ics).');
    const text = await fetchCalendarText(url);
    const events = parseIcs(text);

    const { error: delErr } = await supabaseAdmin.from('partner_events').delete().eq('shelter_id', shelterId);
    if (delErr) throw new Error('Could not save events right now.');
    if (events.length) {
      const rows = events.map((e) => ({ shelter_id: shelterId, ...e }));
      const { error: insErr } = await supabaseAdmin.from('partner_events').upsert(rows, { onConflict: 'shelter_id,uid,starts_at' });
      if (insErr) throw new Error('Could not save events right now.');
    }
    await supabaseAdmin
      .from('partner_calendars')
      .update({ last_synced_at: new Date().toISOString(), last_status: 'ok', event_count: events.length })
      .eq('shelter_id', shelterId);
    return { ok: true, count: events.length };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Could not read that calendar.';
    await supabaseAdmin
      .from('partner_calendars')
      .update({ last_synced_at: new Date().toISOString(), last_status: msg.slice(0, 200) })
      .eq('shelter_id', shelterId);
    return { ok: false, count: 0, error: msg };
  }
}
