import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { checkAndRecordOtpRateLimit } from '@/lib/rateLimit';

export async function POST(req: NextRequest) {
  try {
    const verifiedEmail = await getVerifiedSessionEmail(req);
    if (!verifiedEmail) {
      return NextResponse.json({ error: 'Authentication required. Please sign in to react.' }, { status: 401 });
    }

    const rate = await checkAndRecordOtpRateLimit({
      request: req,
      routeKey: 'city-board-helpful',
      email: verifiedEmail,
      maxPerEmail: 120,
      maxPerIp: 240,
    });
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Too many requests. Please try again later.' }, { status: 429 });
    }

    const body = await req.json();
    const { post_id, device_cookie } = body;
    const voterCookie = typeof device_cookie === 'string' && device_cookie.trim() ? device_cookie.trim() : `user:${verifiedEmail}`;

    if (!post_id) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Check if already voted
    const { data: existing } = await supabaseAdmin
      .from('city_board_helpful')
      .select('id')
      .eq('post_id', post_id)
      .eq('device_cookie', voterCookie)
      .maybeSingle();

    if (existing) {
      return NextResponse.json({ success: true, alreadyVoted: true });
    }

    // Insert vote
    const { error: insertError } = await supabaseAdmin
      .from('city_board_helpful')
      .insert({ post_id, device_cookie: voterCookie });

    if (insertError) {
      // If concurrent insert occurred, return success
      return NextResponse.json({ success: true, alreadyVoted: true });
    }

    // Get current post's helpful_count
    const { data: post } = await supabaseAdmin
      .from('city_board_posts')
      .select('helpful_count')
      .eq('post_id', post_id)
      .maybeSingle();

    if (!post) {
      return NextResponse.json({ success: true });
    }

    const newCount = (post?.helpful_count || 0) + 1;

    // Update count
    await supabaseAdmin
      .from('city_board_posts')
      .update({ helpful_count: newCount })
      .eq('post_id', post_id);

    return NextResponse.json({ success: true, helpful_count: newCount });
  } catch (err: unknown) {
    console.error('[City Board Helpful POST Error]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const verifiedEmail = await getVerifiedSessionEmail(req);
    if (!verifiedEmail) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const body = await req.json();
    const { post_id, device_cookie } = body;
    const voterCookie = typeof device_cookie === 'string' && device_cookie.trim() ? device_cookie.trim() : `user:${verifiedEmail}`;

    if (!post_id) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    // Delete vote
    await supabaseAdmin
      .from('city_board_helpful')
      .delete()
      .eq('post_id', post_id)
      .eq('device_cookie', voterCookie);

    // Get current post's helpful_count
    const { data: post } = await supabaseAdmin
      .from('city_board_posts')
      .select('helpful_count')
      .eq('post_id', post_id)
      .single();

    const newCount = Math.max(0, (post?.helpful_count || 1) - 1);

    // Update count
    await supabaseAdmin
      .from('city_board_posts')
      .update({ helpful_count: newCount })
      .eq('post_id', post_id);

    return NextResponse.json({ success: true, helpful_count: newCount });
  } catch (err: unknown) {
    console.error('[City Board Helpful DELETE Error]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Internal server error' }, { status: 500 });
  }
}
