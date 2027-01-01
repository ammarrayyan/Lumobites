import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { normalizeCalendarUrl, syncShelterCalendar } from '@/lib/partnerEvents';

// A Partner Shelter connects (or disconnects) its public calendar link.
async function getMyShelter(request: NextRequest) {
  const email = await getVerifiedSessionEmail(request);
  if (!email) return { error: NextResponse.json({ error: 'Please sign in.' }, { status: 401 }) };
  const { data: shelter } = await supabaseAdmin
    .from('shelters')
    .select('id, status, org_name')
    .eq('email', email)
    .maybeSingle();
  if (!shelter) return { error: NextResponse.json({ error: 'Only Partner Shelters can add events.' }, { status: 403 }) };
  return { shelter };
}

export async function GET(request: NextRequest) {
  const r = await getMyShelter(request);
  if (r.error) return r.error;
  const { data } = await supabaseAdmin
    .from('partner_calendars')
    .select('ical_url, last_synced_at, last_status, event_count')
    .eq('shelter_id', r.shelter!.id)
    .maybeSingle();
  return NextResponse.json({ connected: Boolean(data), calendar: data || null });
}

export async function POST(request: NextRequest) {
  const r = await getMyShelter(request);
  if (r.error) return r.error;
  const body = await request.json().catch(() => ({}));
  const url = normalizeCalendarUrl(String(body?.url || ''));
  if (!url) {
    return NextResponse.json({ error: 'Please paste a full calendar link that starts with https:// or webcal://' }, { status: 400 });
  }
  const { error } = await supabaseAdmin
    .from('partner_calendars')
    .upsert({ shelter_id: r.shelter!.id, ical_url: url }, { onConflict: 'shelter_id' });
  if (error) {
    return NextResponse.json({ error: 'Events are not set up yet. Please try again later.' }, { status: 503 });
  }
  const result = await syncShelterCalendar(r.shelter!.id, url);
  if (!result.ok) {
    return NextResponse.json({ error: result.error || 'Could not read that calendar.' }, { status: 422 });
  }
  return NextResponse.json({ ok: true, count: result.count });
}

export async function DELETE(request: NextRequest) {
  const r = await getMyShelter(request);
  if (r.error) return r.error;
  await supabaseAdmin.from('partner_events').delete().eq('shelter_id', r.shelter!.id);
  await supabaseAdmin.from('partner_calendars').delete().eq('shelter_id', r.shelter!.id);
  return NextResponse.json({ ok: true });
}
