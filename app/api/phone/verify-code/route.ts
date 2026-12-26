import { NextRequest, NextResponse } from 'next/server';
import twilio from 'twilio';
import { supabaseAdmin } from '@/lib/supabase';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';

export async function POST(request: NextRequest) {
  try {
    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!verifiedEmail) {
      return NextResponse.json(
        { success: false, error: 'Authentication required. Please sign in to verify your phone.' },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const phone = typeof body?.phone === 'string' ? body.phone.trim() : '';
    const code = typeof body?.code === 'string' ? body.code.trim() : String(body?.code ?? '').trim();

    if (!phone || !code) {
      return NextResponse.json(
        { success: false, error: 'Phone number and verification code are required' },
        { status: 400 }
      );
    }

    if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN || !process.env.TWILIO_VERIFY_SERVICE_SID) {
      return NextResponse.json(
        { success: false, error: 'SMS verification service is not configured.' },
        { status: 503 }
      );
    }

    const client = twilio(
      process.env.TWILIO_ACCOUNT_SID,
      process.env.TWILIO_AUTH_TOKEN
    );

    const verification = await client.verify.v2
      .services(process.env.TWILIO_VERIFY_SERVICE_SID)
      .verificationChecks.create({ to: phone, code });

    if (verification.status === 'approved') {
      await supabaseAdmin
        .from('emails')
        .upsert(
          {
            email: verifiedEmail,
            phone_verified: true,
            verified_phone: phone,
          },
          { onConflict: 'email' }
        );

      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: 'Invalid code' }, { status: 400 });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Verification failed';
    console.error('[Phone Verify Code] error:', msg);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
