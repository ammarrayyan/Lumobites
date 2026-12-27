import { NextRequest, NextResponse } from 'next/server';
import { Resend } from 'resend';
import { supabaseAdmin } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

// Daily: for open lost/found reports older than 60 days, send the poster ONE
// "Is this pet still missing?" email with their private manage link.
// Needs the column lost_pets.followup_sent_at (see SQL given to the owner).
// If the column does not exist yet, the query fails and nothing is sent.
const MAX_PER_RUN = 25;

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    if (process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }
  if (!process.env.RESEND_API_KEY) {
    return NextResponse.json({ sent: 0, note: 'email not configured' });
  }

  const sixtyDaysAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
  const { data: rows, error } = await supabaseAdmin
    .from('lost_pets')
    .select('id, pet_name, pet_type, species, contact_email, edit_token')
    .neq('status', 'resolved')
    .is('followup_sent_at', null)
    .lt('created_at', sixtyDaysAgo)
    .not('contact_email', 'is', null)
    .limit(MAX_PER_RUN);

  if (error) {
    console.warn('[Cron Lost Pet Followup] query skipped');
    return NextResponse.json({ sent: 0 });
  }

  let siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://lumobites.net';
  if (!siteUrl.startsWith('http')) siteUrl = `https://${siteUrl}`;
  const resend = new Resend(process.env.RESEND_API_KEY);

  let sent = 0;
  for (const row of rows || []) {
    if (!row.contact_email || !row.edit_token) continue;
    const isFound = row.pet_type === 'found';
    const name = row.pet_name || (isFound ? 'the pet you found' : 'your pet');
    const manageUrl = `${siteUrl}/lost-pets/manage?id=${row.id}&token=${row.edit_token}`;
    try {
      await resend.emails.send({
        from: 'Lumo Bites Pet <no-reply@lumobites.net>',
        to: row.contact_email,
        subject: isFound ? 'Is this pet still waiting for their family?' : `Is ${name} still missing?`,
        text:
          `Your Lumo Bites post for ${name} has been up for over 60 days.\n\n` +
          `If ${isFound ? 'the pet has found their family' : 'they are home safe'}, please mark the post as resolved so neighbors know:\n${manageUrl}\n\n` +
          `If ${isFound ? 'you are still looking for the owner' : 'you are still searching'}, you do not need to do anything. Your post stays up.\n\n` +
          `This is the only reminder we will send. Please keep this link private.`,
      });
      await supabaseAdmin
        .from('lost_pets')
        .update({ followup_sent_at: new Date().toISOString() })
        .eq('id', row.id);
      sent += 1;
    } catch {
      // try again tomorrow
    }
  }

  return NextResponse.json({ sent });
}
