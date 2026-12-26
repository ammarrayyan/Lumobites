import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getUserProStatusDetails } from '@/lib/aiLimiter';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { isAuthorizedAdmin } from '@/lib/adminAuth';

async function checkStatus(email: string) {
  const cleanEmail = email.toLowerCase().trim();

  const proDetails = await getUserProStatusDetails(cleanEmail);

  const { data } = await supabaseAdmin
    .from('emails')
    .select('session_invalidated_at, phone_verified')
    .eq('email', cleanEmail)
    .maybeSingle();

  return {
    isPro: proDetails.isPro,
    proSource: proDetails.proSource,
    session_invalidated_at: data?.session_invalidated_at || null,
    phone_verified: !!data?.phone_verified,
  };
}

async function authorizeAndCheck(request: NextRequest, requestedEmail: string | null | undefined) {
  const cleanRequested = (requestedEmail || '').toLowerCase().trim();
  if (!cleanRequested) {
    return NextResponse.json({ error: 'Email is required' }, { status: 400 });
  }

  const isAdmin = isAuthorizedAdmin(request);
  const verifiedEmail = await getVerifiedSessionEmail(request);

  if (!isAdmin && (!verifiedEmail || verifiedEmail !== cleanRequested)) {
    return NextResponse.json(
      {
        error: 'Authentication required',
        isPro: false,
        proSource: 'none',
        session_invalidated_at: null,
        phone_verified: false,
      },
      { status: verifiedEmail ? 403 : 401 }
    );
  }

  const result = await checkStatus(cleanRequested);
  return NextResponse.json(result);
}

export async function GET(request: NextRequest) {
  try {
    const email = request.nextUrl.searchParams.get('email');
    return await authorizeAndCheck(request, email);
  } catch (err: unknown) {
    console.error('[Stripe Status GET API] Server error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    return await authorizeAndCheck(request, body?.email);
  } catch (err: unknown) {
    console.error('[Stripe Status POST API] Server error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500 }
    );
  }
}
