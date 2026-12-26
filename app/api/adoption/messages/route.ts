import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { sendPushNotification } from '@/lib/push';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { isAuthorizedAdmin } from '@/lib/adminAuth';

export async function GET(request: NextRequest) {
  try {
    const isAdmin = isAuthorizedAdmin(request);
    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!isAdmin && !verifiedEmail) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const pet_id = searchParams.get('pet_id');
    const user_email = searchParams.get('user_email');
    const shelter_email = searchParams.get('shelter_email');
    const shelter_id = searchParams.get('shelter_id');

    if (!pet_id && !shelter_id && !shelter_email) {
      return NextResponse.json({ error: 'Missing required query parameter (pet_id, shelter_id, or shelter_email)' }, { status: 400 });
    }

    const cleanUser = user_email ? user_email.toLowerCase().trim() : '';
    const cleanShelter = shelter_email ? shelter_email.toLowerCase().trim() : '';

    // Verify shelter dashboard or adopter participant access
    if (!isAdmin && verifiedEmail) {
      if (!pet_id) {
        let resolvedShelterEmail = cleanShelter;
        if (shelter_id) {
          const { data: sRow } = await supabaseAdmin
            .from('shelters')
            .select('email')
            .eq('id', shelter_id)
            .maybeSingle();
          resolvedShelterEmail = (sRow?.email || '').toLowerCase().trim();
        }
        if (
          resolvedShelterEmail !== verifiedEmail &&
          cleanUser !== verifiedEmail
        ) {
          return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }
      }
    }

    let query = supabaseAdmin.from('adoption_messages').select('*, adoption_pets(name, photo_urls, species, status)');

    if (!isAdmin && verifiedEmail) {
      if (pet_id) {
        query = query
          .eq('pet_id', pet_id)
          .or(`sender_email.eq.${verifiedEmail},receiver_email.eq.${verifiedEmail}`);
        if (cleanUser && cleanUser !== verifiedEmail && cleanShelter === verifiedEmail) {
          query = query.or(
            `and(sender_email.eq.${cleanUser},receiver_email.eq.${verifiedEmail}),and(sender_email.eq.${verifiedEmail},receiver_email.eq.${cleanUser})`
          );
        }
      } else {
        if (shelter_id) query = query.eq('shelter_id', shelter_id);
        query = query.or(`receiver_email.eq.${verifiedEmail},sender_email.eq.${verifiedEmail}`);
      }
    } else if (pet_id && cleanUser && cleanShelter) {
      query = query
        .eq('pet_id', pet_id)
        .or(`and(sender_email.eq.${cleanUser},receiver_email.eq.${cleanShelter}),and(sender_email.eq.${cleanShelter},receiver_email.eq.${cleanUser})`);
    } else {
      if (pet_id) query = query.eq('pet_id', pet_id);
      if (shelter_id) query = query.eq('shelter_id', shelter_id);
      else if (cleanShelter) query = query.or(`receiver_email.eq.${cleanShelter},sender_email.eq.${cleanShelter}`);
      if (cleanUser) query = query.or(`sender_email.eq.${cleanUser},receiver_email.eq.${cleanUser}`);
    }

    // Sort ascending for thread view (pet_id present), descending for inbox list
    query = query.order('created_at', { ascending: !!pet_id });

    const { data: messages, error } = await query;

    if (error) {
      console.error('[Adoption Messages API] GET error:', error);
      return NextResponse.json({ messages: [] }, { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' } });
    }

    // Mark unread messages as read for the verified caller only
    if (pet_id && verifiedEmail) {
      await supabaseAdmin
        .from('adoption_messages')
        .update({ read: true })
        .eq('pet_id', pet_id)
        .eq('receiver_email', verifiedEmail)
        .eq('read', false);
    }

    // Filter out internal review records from chat messages
    const chatMessages = (messages || []).filter(
      (m: { message?: string }) => !m.message?.startsWith('<!-- LUMO_SHELTER_REVIEW:')
    );

    let petData = null;
    if (pet_id) {
      const { data: pet } = await supabaseAdmin
        .from('adoption_pets')
        .select('id, name, status, photo_urls, species, shelter_id, shelters(id, org_name, email, phone)')
        .eq('id', pet_id)
        .maybeSingle();
      petData = pet;
    }

    return NextResponse.json(
      { messages: chatMessages, pet: petData },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' } }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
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
    const { pet_id, shelter_id, sender_email, receiver_email, message } = body;

    const rawSender = (sender_email || '').toLowerCase().trim();
    if (rawSender && rawSender !== verifiedEmail) {
      return NextResponse.json({ error: 'Forbidden: sender mismatch' }, { status: 403 });
    }
    const cleanSender = verifiedEmail;
    const cleanMessage = (message || '').trim();

    if (!pet_id || !cleanMessage) {
      return NextResponse.json({ error: 'Missing required fields (pet_id, message)' }, { status: 400 });
    }

    // 1. Check pet status — if adopted, reject posting new messages
    const { data: pet } = await supabaseAdmin
      .from('adoption_pets')
      .select('status, name, shelter_id, shelters(email, org_name)')
      .eq('id', pet_id)
      .single();

    if (pet && pet.status === 'adopted') {
      return NextResponse.json({ error: 'This pet has been adopted. Messaging is closed.' }, { status: 400 });
    }

    let targetReceiver = receiver_email;
    const petShelterObj = pet?.shelters
      ? (Array.isArray(pet.shelters) ? pet.shelters[0] : (pet.shelters as { email?: string }))
      : null;
    const shelterEmailStr = (petShelterObj?.email || '').toLowerCase().trim();
    if (!targetReceiver && shelterEmailStr) {
      if (cleanSender === shelterEmailStr) {
        // Sender is shelter, receiver is user — find latest message sender
        const { data: lastMsg } = await supabaseAdmin
          .from('adoption_messages')
          .select('sender_email')
          .eq('pet_id', pet_id)
          .neq('sender_email', shelterEmailStr)
          .order('created_at', { ascending: false })
          .limit(1)
          .single();

        targetReceiver = lastMsg ? lastMsg.sender_email : '';
      } else {
        // Sender is user, receiver is shelter
        targetReceiver = shelterEmailStr;
      }
    }

    const cleanReceiver = (targetReceiver || '').toLowerCase().trim();

    // 2. Prevent self-inquiries (owner cannot message their own shelter listing)
    const shelterEmail = shelterEmailStr;
    if (cleanSender && ((shelterEmail && cleanSender === shelterEmail && (!cleanReceiver || cleanReceiver === shelterEmail)) || (cleanReceiver && cleanSender === cleanReceiver))) {
      return NextResponse.json({ error: 'You cannot send an inquiry to your own shelter listing.' }, { status: 400 });
    }

    // 3. Check if this is the first message in this conversation thread
    let isFirstMessage = true;
    if (cleanReceiver) {
      const { count } = await supabaseAdmin
        .from('adoption_messages')
        .select('id', { count: 'exact', head: true })
        .eq('pet_id', pet_id)
        .or(`sender_email.eq.${cleanSender},receiver_email.eq.${cleanSender}`);

      if (count && count > 0) {
        isFirstMessage = false;
      }
    }

    // 3. Save to adoption_messages
    const { data: newMsg, error } = await supabaseAdmin
      .from('adoption_messages')
      .insert({
        pet_id,
        shelter_id: shelter_id || pet?.shelter_id,
        sender_email: cleanSender,
        receiver_email: cleanReceiver,
        message: cleanMessage,
        read: false
      })
      .select('*')
      .single();

    if (error) {
      console.error('[Adoption Messages API] POST error:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Automatically un-archive adoption thread if it was archived
    try {
      await supabaseAdmin
        .from('messages')
        .update({ archived: false })
        .eq('booking_id', pet_id)
        .or(`sender_email.eq.${cleanSender},receiver_email.eq.${cleanSender}`);
    } catch (unarchiveErr) {
      console.error('[Adoption Messages API] Error un-archiving thread:', unarchiveErr);
    }

    if (cleanReceiver) {
      // 4. Always insert in-app notification (triggers bell icon & unread badge)
      const petName = pet?.name || 'Pet';
      const senderLabel = cleanSender.split('@')[0];
      const notifTitle = `New message regarding ${petName}`;
      const notifMsg = `New message from ${senderLabel}: "${cleanMessage.slice(0, 80)}"`;
      
      const isReceiverShelter = (pet?.shelters?.email || '').toLowerCase().trim() === cleanReceiver;
      const notifLink = isReceiverShelter
        ? `/adoption/shelter/dashboard?inquiry=${pet_id}&adopter=${encodeURIComponent(cleanSender)}`
        : `/adoption/messages/${pet_id}`;

      await supabaseAdmin.from('notifications').insert({
        recipient_email: cleanReceiver,
        type: 'new_message',
        title: notifTitle,
        message: notifMsg,
        link: notifLink,
        read: false
      });

      // 6. Always send push notification
      try {
        await sendPushNotification(cleanReceiver, notifTitle, notifMsg, notifLink);
      } catch (err) {
        console.error('[Adoption Messages API] Push notification error:', err);
      }
    }

    return NextResponse.json({ message: newMsg });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500 }
    );
  }
}

// ─── PATCH /api/adoption/messages — Archive or restore inquiry thread ──────────
export async function PATCH(request: NextRequest) {
  try {
    const isAdmin = isAuthorizedAdmin(request);
    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!isAdmin && !verifiedEmail) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = await request.json();
    const { pet_id, adopter_email, archived } = body;

    if (!pet_id || !adopter_email || typeof archived !== 'boolean') {
      return NextResponse.json({ error: 'Missing pet_id, adopter_email, or archived status' }, { status: 400 });
    }

    const cleanAdopter = adopter_email.trim().toLowerCase();

    if (!isAdmin && verifiedEmail && verifiedEmail !== cleanAdopter) {
      const { data: pet } = await supabaseAdmin
        .from('adoption_pets')
        .select('shelters(email)')
        .eq('id', pet_id)
        .maybeSingle();
      const sObj = Array.isArray(pet?.shelters)
        ? pet?.shelters[0]
        : (pet?.shelters as { email?: string } | null);
      const shelterEmail = (sObj?.email || '').toLowerCase().trim();
      if (!shelterEmail || shelterEmail !== verifiedEmail) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    // Update all messages in this thread with archived state
    const { data: updated, error } = await supabaseAdmin
      .from('adoption_messages')
      .update({ archived })
      .eq('pet_id', pet_id)
      .or(`sender_email.eq.${cleanAdopter},receiver_email.eq.${cleanAdopter}`)
      .select('*');

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, count: updated?.length || 0 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500 }
    );
  }
}

