import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { checkAndRecordOtpRateLimit } from '@/lib/rateLimit';
import { isAuthorizedAdmin } from '@/lib/adminAuth';

const ADMIN_EMAILS = ['ammar-rayyan@hotmail.com'];

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const lost_pet_id = searchParams.get('lost_pet_id');

    if (!lost_pet_id) {
      return NextResponse.json({ error: 'lost_pet_id is required' }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin
      .from('lost_pet_comments')
      .select('*')
      .eq('lost_pet_id', lost_pet_id)
      .order('created_at', { ascending: true });

    if (error) throw error;

    return NextResponse.json({ comments: data });
  } catch (err: any) {
    console.error('[Lost Pets Comments GET]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!verifiedEmail) {
      return NextResponse.json({ error: 'Authentication required. Please sign in to comment.' }, { status: 401 });
    }

    const rate = await checkAndRecordOtpRateLimit({
      request,
      routeKey: 'lost-pets-comment',
      email: verifiedEmail,
      maxPerEmail: 30,
      maxPerIp: 60,
    });
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Too many comments. Please try again later.' }, { status: 429 });
    }

    const body = await request.json();
    const { lost_pet_id, author_name, comment_text, photo_url } = body;
    const cleanName = typeof author_name === 'string' ? author_name.trim() : '';
    const cleanComment = typeof comment_text === 'string' ? comment_text.trim() : '';

    if (!lost_pet_id || !cleanName || !cleanComment) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }
    if (cleanName.length > 80 || cleanComment.length > 1000) {
      return NextResponse.json({ error: 'Comment exceeds maximum allowed length (1,000 characters).' }, { status: 400 });
    }

    const insertPayload: Record<string, any> = {
      lost_pet_id,
      author_name: cleanName,
      comment_text: cleanComment,
      author_email: verifiedEmail,
    };
    if (photo_url) insertPayload.photo_url = photo_url;

    // First try inserting full payload with author_email & photo_url
    let { data, error } = await supabaseAdmin
      .from('lost_pet_comments')
      .insert(insertPayload)
      .select()
      .single();

    // If author_email or photo_url columns do not exist in DB yet, fallback to base columns
    if (error && error.code === 'PGRST204') {
      console.warn('[Lost Pets Comments POST] Schema column fallback:', error.message);
      const fallbackRes = await supabaseAdmin
        .from('lost_pet_comments')
        .insert({ lost_pet_id, author_name, comment_text })
        .select()
        .single();
      data = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (error) throw error;

    // ── Send In-App Bell Notification to Pet Owner ───────────────
    try {
      const { data: pet, error: petQueryErr } = await supabaseAdmin
        .from('lost_pets')
        .select('contact_email, pet_name, species')
        .eq('id', lost_pet_id)
        .single();

      if (petQueryErr) {
        console.error('[Lost Pets Comments POST] Pet lookup error:', petQueryErr);
      }

      if (pet && pet.contact_email) {
        const ownerEmail = pet.contact_email.toLowerCase().trim();
        const commenterEmail = verifiedEmail;

        // Do not notify if owner is commenting on their own post
        if (ownerEmail !== commenterEmail) {
          const petLabel = pet.pet_name || pet.species || 'pet';
          const notifTitle = `New update on ${petLabel} 🐾`;
          const notifBody = `${author_name}: "${comment_text.slice(0, 80)}"`;
          const notifLink = `/lost-pets/${lost_pet_id}`;

          // In-App Bell Notification Only
          const { error: notifInsertErr } = await supabaseAdmin.from('notifications').insert({
            recipient_email: ownerEmail,
            type: 'lost_pet_update',
            title: notifTitle,
            message: notifBody,
            link: notifLink,
            read: false
          });

          if (notifInsertErr) {
            console.error('[Lost Pets Comments POST] In-App notif error:', notifInsertErr);
          } else {
            console.log('[Lost Pets Comments POST] In-app notification created for:', ownerEmail);
          }
        }
      }
    } catch (notifErr) {
      console.error('[Lost Pets Comments POST] Notification trigger error:', notifErr);
    }

    return NextResponse.json({ comment: data });
  } catch (err: any) {
    console.error('[Lost Pets Comments POST]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json();
    const { comment_id } = body;

    if (!comment_id) {
      return NextResponse.json({ error: 'comment_id is required' }, { status: 400 });
    }

    const verifiedEmail = await getVerifiedSessionEmail(request);
    const isAdmin = isAuthorizedAdmin(request) || (!!verifiedEmail && ADMIN_EMAILS.includes(verifiedEmail));

    if (!isAdmin && !verifiedEmail) {
      return NextResponse.json({ error: 'Unauthorized — please sign in.' }, { status: 401 });
    }

    const { data: existingComment, error: fetchErr } = await supabaseAdmin
      .from('lost_pet_comments')
      .select('*')
      .eq('id', comment_id)
      .single();

    if (fetchErr || !existingComment) {
      return NextResponse.json({ error: 'Comment not found' }, { status: 404 });
    }

    const normalizedAuthorEmail = (existingComment.author_email || '').toLowerCase().trim();

    if (!isAdmin && (!normalizedAuthorEmail || normalizedAuthorEmail !== verifiedEmail)) {
      return NextResponse.json({ error: 'You can only delete your own comments.' }, { status: 403 });
    }

    const { error: deleteErr } = await supabaseAdmin
      .from('lost_pet_comments')
      .delete()
      .eq('id', comment_id);

    if (deleteErr) throw deleteErr;

    return NextResponse.json({ success: true, deleted_id: comment_id });
  } catch (err: any) {
    console.error('[Lost Pets Comments DELETE]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
