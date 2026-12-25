import { NextRequest, NextResponse } from 'next/server';
import { supabase, supabaseAdmin } from '@/lib/supabase';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { isAuthorizedAdmin } from '@/lib/adminAuth';
import { coarsenCoordinates, sanitizePublicCity } from '@/lib/mapPrivacy';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const verifiedEmail = await getVerifiedSessionEmail(request);
    const isAdmin = isAuthorizedAdmin(request);
    const isSignedIn = !!verifiedEmail || isAdmin;

    let isOwnerPro = false;

    if (verifiedEmail) {
      const { data: emailData } = await supabaseAdmin
        .from('emails')
        .select('is_pro')
        .eq('email', verifiedEmail)
        .maybeSingle();
      isOwnerPro = emailData?.is_pro || false;
    }

    const id = request.nextUrl.searchParams.get('id');
    const day = request.nextUrl.searchParams.get('day');
    const serviceType = request.nextUrl.searchParams.get('service_type');

    // Get blocked sitters only for verified signed-in user
    let blockedEmails: string[] = [];
    if (verifiedEmail) {
      const { data: blocked } = await supabase
        .from('blocked_users')
        .select('blocked_email')
        .eq('blocker_email', verifiedEmail);
      blockedEmails = blocked?.map(b => b.blocked_email.toLowerCase().trim()) || [];
    }

    let query = supabaseAdmin
      .from('sitters')
      .select('id, email, name, photo_url, cover_photo_url, cover_photo_position, city, country, lat, lng, bio, pet_types, rate_per_night, rate_type, rate_dropins, rate_walking, rate_overnight, rate_boarding, rate_daycare, phone_number, phone_visible, approval_status, avg_rating, review_count, available_days, available_times, service_types, completed_bookings')
      .eq('approval_status', 'approved')
      // .eq('is_pro', true) // FREE LAUNCH: BYPASSED
      .eq('availability', true);

    if (blockedEmails.length > 0) {
      query = query.not('email', 'in', `(${blockedEmails.join(',')})`);
    }

    if (id) {
      query = query.eq('id', id);
    }
    if (day && day !== 'all') {
      query = query.contains('available_days', [day]);
    }
    if (serviceType && serviceType !== 'all') {
      query = query.contains('service_types', [serviceType]);
    }

    const { data, error } = await query.order('created_at', { ascending: false });

    if (error) throw error;

    // Mask PII & exact coordinates: never expose email, ZIP, phone, or exact home coordinates publicly
    const sitters = data?.map(sitter => {
      const { email, lat, lng, phone_number, ...publicFields } = sitter;
      const cleanCity = sanitizePublicCity(sitter.city);
      const isSelf = !!(verifiedEmail && email && email.toLowerCase().trim() === verifiedEmail);
      const coarse = coarsenCoordinates(sitter.id, lat, lng);
      const canSeeExactLocation = isAdmin || isSelf;

      if (isSignedIn) {
        return {
          ...publicFields,
          city: cleanCity,
          lat: canSeeExactLocation ? lat : (coarse?.lat ?? null),
          lng: canSeeExactLocation ? lng : (coarse?.lng ?? null),
          is_approximate_location: !canSeeExactLocation,
          is_self: isSelf,
          ...(isAdmin || isSelf ? { email } : {}),
          phone_number: sitter.phone_visible ? phone_number : null
        };
      }
      
      return {
        ...publicFields,
        city: cleanCity,
        lat: coarse?.lat ?? null,
        lng: coarse?.lng ?? null,
        is_approximate_location: true,
        is_self: false,
        name: 'Local Sitter',
        photo_url: '',
        cover_photo_url: '',
        bio: "Sign in to view full profile, photos, and contact information.",
        phone_number: null
      };
    });

    return NextResponse.json({ sitters, isOwnerPro, isSignedIn });
  } catch (error: any) {
    console.error('[PetSitting Sitters API] Error fetching:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
