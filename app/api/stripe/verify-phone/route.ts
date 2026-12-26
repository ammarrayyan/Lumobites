import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import admin from '@/lib/firebase-admin';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { email, phone, firebaseToken } = body;

    if (!email || !phone) {
      return NextResponse.json({ error: 'Email and phone number are required' }, { status: 400 });
    }

    const cleanEmail = email.toLowerCase().trim();
    let verifiedPhone = phone.trim();

    // Fail closed if Firebase Admin is unavailable or Firebase token is missing
    if (admin.apps.length === 0) {
      console.error('[Verify Phone API] Firebase Admin is not initialized; refusing unverified phone update.');
      return NextResponse.json(
        { error: 'Phone verification service is unavailable.' },
        { status: 503 }
      );
    }

    if (!firebaseToken || typeof firebaseToken !== 'string') {
      return NextResponse.json(
        { error: 'Missing Firebase verification token.' },
        { status: 400 }
      );
    }

    try {
      const decodedToken = await admin.auth().verifyIdToken(firebaseToken);
      if (decodedToken.phone_number) {
        verifiedPhone = decodedToken.phone_number;
      } else {
        return NextResponse.json({ error: 'Firebase token does not contain a verified phone number.' }, { status: 400 });
      }
    } catch (tokenErr: unknown) {
      const message = tokenErr instanceof Error ? tokenErr.message : 'Invalid token';
      console.error('[Verify Phone API] Firebase token verification failed:', message);
      return NextResponse.json({ error: `Firebase token verification failed: ${message}` }, { status: 401 });
    }

    // Check if user email record exists in Supabase emails table
    const { data: existingRecord, error: fetchError } = await supabaseAdmin
      .from('emails')
      .select('email, is_pro')
      .eq('email', cleanEmail)
      .maybeSingle();

    if (fetchError) {
      console.error('[Verify Phone API] Fetch error:', fetchError);
    }

    let dbError;
    if (existingRecord) {
      // Update existing record
      const { error } = await supabaseAdmin
        .from('emails')
        .update({
          verified_phone: verifiedPhone,
          phone_verified: true
        })
        .eq('email', cleanEmail);
      dbError = error;
    } else {
      // Insert new record (first-time visitor booking request)
      const { error } = await supabaseAdmin
        .from('emails')
        .insert({
          email: cleanEmail,
          verified_phone: verifiedPhone,
          phone_verified: true,
          is_pro: false,
          source: 'phone_verification',
          created_at: new Date().toISOString()
        });
      dbError = error;
    }

    if (dbError) {
      console.error('[Verify Phone API] Supabase DB write error:', dbError);
      return NextResponse.json({ error: 'Failed to update phone verification status in database' }, { status: 500 });
    }

    console.log(`[Verify Phone API] Successfully verified phone for ${cleanEmail}: ${verifiedPhone}`);
    return NextResponse.json({ success: true, verifiedPhone });

  } catch (err: unknown) {
    console.error('[Verify Phone API] Server error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500 }
    );
  }
}
