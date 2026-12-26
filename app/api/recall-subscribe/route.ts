import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { Resend } from 'resend';
import { brandedEmail, emailStyles } from '@/lib/email-template';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';

const resend = new Resend(process.env.RESEND_API_KEY || 're_dummy');

export async function POST(request: NextRequest) {
  try {
    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!verifiedEmail) {
      return NextResponse.json(
        { error: 'Authentication required. Please sign in to manage recall alerts.' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { email, pet_type, product_names } = body;

    if (!pet_type) {
      return NextResponse.json({ error: 'Pet type is required' }, { status: 400 });
    }

    const requestedEmail = typeof email === 'string' ? email.toLowerCase().trim() : '';
    if (requestedEmail && requestedEmail !== verifiedEmail) {
      return NextResponse.json({ error: 'Forbidden: email mismatch' }, { status: 403 });
    }

    const cleanEmail = verifiedEmail;

    // 1. Verify PRO Status
    if (cleanEmail !== 'premierpetnutritionllc@gmail.com' && cleanEmail !== 'reviewer@lumobites.net') {
      const { data: proData, error: proError } = await supabaseAdmin
        .from('emails')
        .select('is_pro')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (proError || !proData || !proData.is_pro) {
        return NextResponse.json({ error: 'This is a PRO feature. Please upgrade to subscribe.' }, { status: 403 });
      }
    }

    // 2. Check if subscription already exists
    const { data: existingSub, error: checkError } = await supabaseAdmin
      .from('recall_subscriptions')
      .select('email')
      .eq('email', cleanEmail)
      .maybeSingle();

    if (checkError) {
      console.error('Supabase check error:', checkError);
    }

    if (existingSub) {
      // Update preferences on existing subscription without sending another welcome email
      const { error: updateError } = await supabaseAdmin
        .from('recall_subscriptions')
        .update({
          pet_type: pet_type || 'both',
          product_names: product_names || [],
        })
        .eq('email', cleanEmail);

      if (updateError) {
        console.error('Supabase update error:', updateError);
        return NextResponse.json({ error: updateError.message || 'Database update error' }, { status: 500 });
      }

      return NextResponse.json({ 
        success: true, 
        message: 'You are already subscribed to the FDA recall alerts service.' 
      });
    }

    // Insert new subscription
    const { error: dbError } = await supabaseAdmin
      .from('recall_subscriptions')
      .insert({
        email: cleanEmail,
        pet_type: pet_type || 'both',
        product_names: product_names || [],
        created_at: new Date().toISOString(),
      });

    if (dbError) {
      console.error('Supabase error:', dbError);
      return NextResponse.json({ error: dbError.message || 'Database error' }, { status: 500 });
    }

    // Send confirmation email - Don't block the response on email failure
    try {
      // Use a safer fallback if the domain isn't verified yet
      const fromEmail = process.env.RESEND_FROM_EMAIL || 'Lumo Bites <no-reply@lumobites.net>';
      
      const emailResponse = await resend.emails.send({
        from: fromEmail,
        to: email,
        subject: `🐾 You're subscribed to FDA pet food recall alerts`,
        html: brandedEmail({
          subject: `🐾 You're subscribed to FDA pet food recall alerts`,
          preheader: `We'll notify you the moment a new recall is issued.`,
          body: `
    <h1 style="${emailStyles.h1}">You're Subscribed! ✅</h1>
    <p style="${emailStyles.p}">You will now receive an alert whenever the FDA issues a new pet food recall — so you can protect your pet fast.</p>
    ${emailStyles.infoBox(`
      <p style="margin:0 0 8px 0;font-size:13px;color:#6B5040;"><strong style="color:#3B2410;">Monitoring:</strong> ${pet_type || 'All'} pet food recalls</p>
      ${product_names?.length ? `<p style="margin:0;font-size:13px;color:#6B5040;"><strong style="color:#3B2410;">Watching Products:</strong> ${product_names.join(', ')}</p>` : ''}
    `)}
    ${emailStyles.button('https://lumobites.net/recalls', 'View Latest Recalls')}
    ${emailStyles.divider}
    ${emailStyles.signoff}
  `
        })
      });

      if (emailResponse.error) {
        console.error('[Recall Subscribe API] Resend SDK returned an error:', emailResponse.error);
      } else {
        console.log(`[Recall Subscribe API] Recall subscription email successfully sent to: ${email}`);
      }
    } catch (emailErr) {
      console.error('[Recall Subscribe API] Email send error exception:', emailErr);
    }

    return NextResponse.json({ success: true, message: 'Successfully subscribed to recall alerts!' });
  } catch (err: unknown) {
    console.error('Subscription error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!verifiedEmail) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const email = searchParams.get('email');
    if (email && email.toLowerCase().trim() !== verifiedEmail) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { data: existingSub, error } = await supabaseAdmin
      .from('recall_subscriptions')
      .select('email')
      .eq('email', verifiedEmail)
      .maybeSingle();

    if (error) {
      console.error('Supabase check error:', error);
      return NextResponse.json({ error: 'Database error' }, { status: 500 });
    }

    return NextResponse.json({ subscribed: !!existingSub });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!verifiedEmail) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const email = searchParams.get('email');
    if (email && email.toLowerCase().trim() !== verifiedEmail) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const cleanEmail = verifiedEmail;

    // Verify PRO status
    if (cleanEmail !== 'premierpetnutritionllc@gmail.com' && cleanEmail !== 'reviewer@lumobites.net') {
      const { data: proData, error: proError } = await supabaseAdmin
        .from('emails')
        .select('is_pro')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (proError || !proData || !proData.is_pro) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
      }
    }

    const { error } = await supabaseAdmin
      .from('recall_subscriptions')
      .delete()
      .eq('email', cleanEmail);

    if (error) {
      console.error('Supabase delete error:', error);
      return NextResponse.json({ error: 'Database error' }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500 }
    );
  }
}

