import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { checkAndRecordOtpRateLimit } from '@/lib/rateLimit';

export async function POST(req: NextRequest) {
  try {
    const verifiedEmail = await getVerifiedSessionEmail(req);
    if (!verifiedEmail) {
      return NextResponse.json({ error: 'Authentication required. Please sign in to report a post.' }, { status: 401 });
    }

    const rate = await checkAndRecordOtpRateLimit({
      request: req,
      routeKey: 'city-board-report',
      email: verifiedEmail,
      maxPerEmail: 20,
      maxPerIp: 40,
    });
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Too many reports. Please try again later.' }, { status: 429 });
    }

    const body = await req.json();
    const { post_id, reason, device_cookie } = body;
    const cleanReason = typeof reason === 'string' ? reason.trim() : '';
    const reporterCookie = typeof device_cookie === 'string' && device_cookie.trim() ? device_cookie.trim() : `user:${verifiedEmail}`;

    if (!post_id || !cleanReason) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }
    if (cleanReason.length > 500) {
      return NextResponse.json({ error: 'Report reason exceeds maximum length (500 characters).' }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin
      .from('city_board_reports')
      .insert({ post_id, reason: cleanReason, device_cookie: reporterCookie })
      .select()
      .single();

    if (error) throw error;

    return NextResponse.json({ success: true, report: data });
  } catch (err: unknown) {
    console.error('[City Board Report POST Error]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Internal server error' }, { status: 500 });
  }
}
