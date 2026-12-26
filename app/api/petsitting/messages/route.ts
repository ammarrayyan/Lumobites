import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { sendPushNotification } from '@/lib/push';
import { formatSitterName } from '@/lib/email-template';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { isAuthorizedAdmin } from '@/lib/adminAuth';

async function isAuthorizedBookingParticipant(bookingId: string, verifiedEmail: string): Promise<boolean> {
  const clean = verifiedEmail.toLowerCase().trim();
  const { data: sr } = await supabaseAdmin
    .from('sitting_requests')
    .select('owner_email, sitter_id, sitters(email)')
    .eq('id', bookingId)
    .maybeSingle();

  if (sr) {
    const owner = (sr.owner_email || '').toLowerCase().trim();
    const sitterObj = Array.isArray(sr.sitters) ? sr.sitters[0] : (sr.sitters as { email?: string } | null);
    const sitterEmail = (sitterObj?.email || '').toLowerCase().trim();
    return clean === owner || (!!sitterEmail && clean === sitterEmail);
  }

  const { data: vetInq } = await supabaseAdmin
    .from('vet_inquiries')
    .select('owner_email, vet_clinics(email)')
    .eq('id', bookingId)
    .maybeSingle();
  if (vetInq) {
    const owner = (vetInq.owner_email || '').toLowerCase().trim();
    const clinicObj = Array.isArray(vetInq.vet_clinics) ? vetInq.vet_clinics[0] : (vetInq.vet_clinics as { email?: string } | null);
    const clinicEmail = (clinicObj?.email || '').toLowerCase().trim();
    return clean === owner || (!!clinicEmail && clean === clinicEmail);
  }

  const { data: dayInq } = await supabaseAdmin
    .from('daycare_inquiries')
    .select('owner_email, pet_daycares(email)')
    .eq('id', bookingId)
    .maybeSingle();
  if (dayInq) {
    const owner = (dayInq.owner_email || '').toLowerCase().trim();
    const dayObj = Array.isArray(dayInq.pet_daycares) ? dayInq.pet_daycares[0] : (dayInq.pet_daycares as { email?: string } | null);
    const dayEmail = (dayObj?.email || '').toLowerCase().trim();
    return clean === owner || (!!dayEmail && clean === dayEmail);
  }

  return false;
}

export async function GET(request: NextRequest) {
  try {
    const isAdmin = isAuthorizedAdmin(request);
    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!isAdmin && !verifiedEmail) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const booking_id = searchParams.get('booking_id');

    if (!booking_id) {
      return NextResponse.json({ error: 'Missing booking_id' }, { status: 400 });
    }

    if (!isAdmin && verifiedEmail) {
      const allowed = await isAuthorizedBookingParticipant(booking_id, verifiedEmail);
      if (!allowed) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const { data: messages, error } = await supabaseAdmin
      .from('messages')
      .select('*')
      .eq('booking_id', booking_id)
      .order('created_at', { ascending: true });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Mark as read only for the verified caller
    if (verifiedEmail) {
      await supabaseAdmin
        .from('messages')
        .update({ read: true })
        .eq('booking_id', booking_id)
        .eq('receiver_email', verifiedEmail)
        .eq('read', false);
    }

    return NextResponse.json(
      { messages },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' } }
    );
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!verifiedEmail) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = await request.json();
    const { booking_id, message } = body;
    const rawSender = typeof body?.sender_email === 'string' ? body.sender_email.toLowerCase().trim() : '';
    if (rawSender && rawSender !== verifiedEmail) {
      return NextResponse.json({ error: 'Forbidden: sender mismatch' }, { status: 403 });
    }
    const sender_email = verifiedEmail;
    let { receiver_email } = body;

    if (!booking_id || !message) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const allowed = await isAuthorizedBookingParticipant(String(booking_id), verifiedEmail);
    if (!allowed) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Fetch booking request details
    const { data: booking } = await supabaseAdmin
      .from('sitting_requests')
      .select('owner_email, owner_name, sitter_id, pet_name, status, sitters(name)')
      .eq('id', booking_id)
      .single();

    if (booking && (booking.status === 'cancelled' || booking.status === 'completed')) {
      return NextResponse.json({ error: `Cannot send messages for a ${booking.status} booking` }, { status: 400 });
    }

    if (!receiver_email && booking) {
      if (sender_email === booking.owner_email) {
        // Sender is owner, receiver is sitter
        const { data: sitter } = await supabaseAdmin.from('sitters').select('email').eq('id', booking.sitter_id).single();
        if (sitter) receiver_email = sitter.email;
      } else {
        // Sender is sitter, receiver is owner
        receiver_email = booking.owner_email;
      }
    }

    if (!receiver_email) {
      return NextResponse.json({ error: 'Could not determine receiver email' }, { status: 400 });
    }

    // 1. Save to messages table
    const { data: newMessage, error: insertError } = await supabaseAdmin
      .from('messages')
      .insert({
        booking_id,
        sender_email,
        receiver_email,
        message,
        read: false
      })
      .select('*')
      .single();

    if (insertError) {
      console.error('[Messages API] Supabase insert error:', insertError);
      return NextResponse.json({ error: insertError.message }, { status: 500 });
    }

    console.log('[Messages API] Message inserted successfully:', newMessage.id);

    // Automatically un-archive parent inquiry thread if it was archived
    try {
      await supabaseAdmin.from('vet_inquiries').update({ archived: false }).eq('id', booking_id);
      await supabaseAdmin.from('daycare_inquiries').update({ archived: false }).eq('id', booking_id);
    } catch (unarchiveErr) {
      console.error('[Messages API] Error un-archiving parent inquiry:', unarchiveErr);
    }

    // 2. Create notification for receiver
    let senderName = 'User';
    const petName = booking?.pet_name || 'your pet';
    
    if (booking) {
      if (sender_email.toLowerCase().trim() === booking.owner_email.toLowerCase().trim()) {
        senderName = booking.owner_name ? formatSitterName(booking.owner_name) : 'Owner';
      } else {
        senderName = booking.sitters?.name ? formatSitterName(booking.sitters.name) : 'Sitter';
      }
    } else {
      const { data: sitterData } = await supabaseAdmin.from('sitters').select('name').eq('email', sender_email).single();
      if (sitterData && sitterData.name) {
        senderName = formatSitterName(sitterData.name);
      }
    }

    const { data: notification, error: notifError } = await supabaseAdmin
      .from('notifications')
      .insert({
        recipient_email: receiver_email,
        type: 'new_message',
        title: `New message from ${senderName}`,
        message: `New message about ${petName}'s booking`,
        link: `/petsitting/messages/${booking_id}`,
        read: false
      });

    try {
      await sendPushNotification(
        receiver_email,
        `New message from ${senderName}`,
        `New message about ${petName}'s booking`,
        `/petsitting/messages/${booking_id}`
      );
    } catch (err) {
      console.error('[Messages API] Push notification error:', err);
    }


    return NextResponse.json({ message: newMessage });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal server error' },
      { status: 500 }
    );
  }
}
