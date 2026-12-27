import { NextRequest, NextResponse } from 'next/server';
import { getPartnerReviews, submitPartnerReview } from '@/lib/partnerReviewsHelper';
import { supabaseAdmin } from '@/lib/supabase';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { checkAndRecordOtpRateLimit } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const shelter_id = searchParams.get('shelter_id');

    if (!shelter_id) {
      return NextResponse.json({ error: 'Missing shelter_id parameter' }, { status: 400 });
    }

    const { reviews, avgRating, reviewCount } = await getPartnerReviews(shelter_id, 'shelter');

    const { data: shelter } = await supabaseAdmin
      .from('shelters')
      .select('id, org_name, city, state, org_photo_url')
      .eq('id', shelter_id)
      .maybeSingle();

    return NextResponse.json(
      { reviews, shelter, avg_rating: avgRating || 0, review_count: reviewCount || 0 },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' } }
    );
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!verifiedEmail) {
      return NextResponse.json({ error: 'Authentication required. Please sign in to leave a review.' }, { status: 401 });
    }

    const rate = await checkAndRecordOtpRateLimit({
      request,
      routeKey: 'shelter-review',
      email: verifiedEmail,
      maxPerEmail: 10,
      maxPerIp: 20,
    });
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Too many review submissions. Please try again later.' }, { status: 429 });
    }

    const body = await request.json();
    const { shelter_id, owner_email, owner_name, rating, review_text } = body;
    const rawOwner = typeof owner_email === 'string' ? owner_email.toLowerCase().trim() : '';
    if (rawOwner && rawOwner !== verifiedEmail) {
      return NextResponse.json({ error: 'Forbidden: owner_email mismatch' }, { status: 403 });
    }

    const cleanReview = typeof review_text === 'string' ? review_text.trim() : '';
    if (!shelter_id || !rating || !cleanReview) {
      return NextResponse.json({ error: 'Missing required review fields' }, { status: 400 });
    }
    if (cleanReview.length > 2000) {
      return NextResponse.json({ error: 'Review exceeds maximum allowed length (2,000 characters).' }, { status: 400 });
    }

    const result = await submitPartnerReview({
      partnerId: shelter_id,
      partnerType: 'shelter',
      ownerEmail: verifiedEmail,
      ownerName: (typeof owner_name === 'string' && owner_name.trim()) ? owner_name.trim() : verifiedEmail.split('@')[0],
      rating: Number(rating),
      reviewText: cleanReview,
    });

    if (!result.success) {
      return NextResponse.json({ error: result.error || 'Failed to submit review' }, { status: 400 });
    }

    return NextResponse.json({ success: true, avg_rating: result.avgRating, review_count: result.reviewCount });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Internal server error' }, { status: 500 });
  }
}
