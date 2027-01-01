import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { syncShelterCalendar } from '@/lib/partnerEvents';

export const maxDuration = 60;

// Daily: re-read every connected calendar so events stay current.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { data, error } = await supabaseAdmin.from('partner_calendars').select('shelter_id, ical_url').limit(100);
  if (error) return NextResponse.json({ ok: true, synced: 0, note: 'events table not ready' });
  let okCount = 0;
  let failed = 0;
  for (const c of data || []) {
    const res = await syncShelterCalendar(c.shelter_id, c.ical_url);
    if (res.ok) okCount += 1; else failed += 1;
  }
  return NextResponse.json({ ok: true, synced: okCount, failed });
}
