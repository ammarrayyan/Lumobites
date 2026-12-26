import { NextRequest, NextResponse } from 'next/server';
import twilio from 'twilio';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { checkAndRecordOtpRateLimit } from '@/lib/rateLimit';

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
    if (!phone) {
      return NextResponse.json(
        { success: false, error: 'Phone number is required' },
        { status: 400 }
      );
    }

    const rate = await checkAndRecordOtpRateLimit({
      request,
      routeKey: 'phone_send_code',
      email: verifiedEmail,
      maxPerEmail: 5,
      maxPerIp: 15,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many SMS verification requests — please try again later.' },
        { status: 429 }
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

    await client.verify.v2
      .services(process.env.TWILIO_VERIFY_SERVICE_SID)
      .verifications.create({ to: phone, channel: 'sms' });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to send verification code';
    console.error('[Phone Send Code] error:', msg);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
