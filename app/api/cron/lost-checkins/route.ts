import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { sendPushNotification } from '@/lib/push';

export const dynamic = 'force-dynamic';

// Daily. For people who posted a lost/found pet:
//   - day 3 and day 14 while the post is still open: "Any update on <pet>?" (max 2 check-ins, then silence)
//   - 1 to 3 days after the post was marked reunited: a gentle "so glad they're home" + Support Our Mission link
// Each message is sent once: the notification link is unique per pet and kind, and is used to avoid repeats.
// The reunited message needs lost_pets.resolved_at; if that column is missing, only check-ins are sent.
const MAX_PER_RUN = 60;
const DAY = 24 * 60 * 60 * 1000;

interface LostRow {
  id: string;
  pet_name: string | null;
  pet_type: string | null;
  contact_email: string | null;
  created_at: string;
}

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    if (process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }

  const now = Date.now();
  let sent = 0;

  const alreadySent = async (email: string, link: string) => {
    const { data } = await supabaseAdmin
      .from('notifications')
      .select('id')
      .eq('recipient_email', email)
      .eq('link', link)
      .limit(1);
    return !!(data && data.length > 0);
  };

  const notify = async (email: string, title: string, message: string, link: string) => {
    await supabaseAdmin.from('notifications').insert({
      recipient_email: email.toLowerCase().trim(),
      type: 'lost_checkin',
      title,
      message,
      link,
      read: false,
    });
    try {
      await sendPushNotification(email.toLowerCase().trim(), title, message, link);
    } catch {
      // the bell alert is already saved
    }
    sent += 1;
  };

  // 1) Check-ins for open posts
  const { data: openRows } = await supabaseAdmin
    .from('lost_pets')
    .select('id, pet_name, pet_type, contact_email, created_at')
    .neq('status', 'resolved')
    .not('contact_email', 'is', null)
    .lt('created_at', new Date(now - 3 * DAY).toISOString())
    .gt('created_at', new Date(now - 60 * DAY).toISOString())
    .order('created_at', { ascending: true })
    .limit(300);

  for (const row of (openRows || []) as LostRow[]) {
    if (sent >= MAX_PER_RUN) break;
    if (!row.contact_email) continue;
    const ageDays = (now - new Date(row.created_at).getTime()) / DAY;
    const kind = ageDays >= 14 ? 'c14' : 'c3';
    const link = `/lost-pets/${row.id}?checkin=${kind}`;
    // If the day-14 check-in is due, skip people who never got the day-3 one only when it is long past (keep it simple: one per run)
    if (await alreadySent(row.contact_email, link)) continue;
    const isFound = row.pet_type === 'found';
    const name = row.pet_name || (isFound ? 'the pet you found' : 'your pet');
    await notify(
      row.contact_email,
      isFound ? 'Any update on the pet you found?' : `Any update on ${name}?`,
      isFound
        ? 'Tap to mark them reunited, or leave the post open if you are still looking for their family.'
        : 'Tap to mark them found, or leave the post open if you are still searching.',
      link
    );
  }

  // 2) Gentle thank-you after a reunion (only if resolved_at exists)
  const { data: doneRows, error: doneErr } = await supabaseAdmin
    .from('lost_pets')
    .select('id, pet_name, pet_type, contact_email, created_at')
    .eq('status', 'resolved')
    .not('contact_email', 'is', null)
    .lt('resolved_at', new Date(now - 1 * DAY).toISOString())
    .gt('resolved_at', new Date(now - 3 * DAY).toISOString())
    .limit(100);

  if (!doneErr) {
    for (const row of (doneRows || []) as LostRow[]) {
      if (sent >= MAX_PER_RUN) break;
      if (!row.contact_email) continue;
      const name = row.pet_name || 'your pet';
      const link = `/lost-pets/support?pet_id=${encodeURIComponent(row.id)}&pet_name=${encodeURIComponent(row.pet_name || '')}`;
      if (await alreadySent(row.contact_email, link)) continue;
      const isFound = row.pet_type === 'found';
      await notify(
        row.contact_email,
        isFound ? 'Thank you for helping a pet get home' : `So glad ${name} is home!`,
        'Lumo Bites lost and found stays free for families. If you would like to help another family, a small contribution keeps it running.',
        link
      );
    }
  }

  return NextResponse.json({ sent });
}
