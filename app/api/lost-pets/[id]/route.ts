import { NextRequest, NextResponse } from 'next/server';
import { supabase, supabaseAdmin } from '@/lib/supabase';
import { formatPublicCity } from '@/lib/formatCity';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { isAuthorizedAdmin } from '@/lib/adminAuth';
import { coarsenCoordinates, sanitizePublicCity } from '@/lib/mapPrivacy';

export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  try {
    const params = await props.params;
    const verifiedEmail = await getVerifiedSessionEmail(request);
    const isAdmin = isAuthorizedAdmin(request);

    const { data, error } = await supabaseAdmin
      .from('lost_pets')
      .select('*')
      .eq('id', params.id)
      .single();

    if (error) {
      if (error.code === 'PGRST116') return NextResponse.json({ error: 'Not found' }, { status: 404 });
      throw error;
    }

    const {
      edit_token,
      pet_type,
      contact_email,
      contact_phone,
      zip,
      zip_code,
      latitude,
      longitude,
      ...safePet
    } = data;

    const isOwnPost = !!(
      verifiedEmail &&
      contact_email &&
      contact_email.toLowerCase().trim() === verifiedEmail
    );
    const isSignedIn = !!verifiedEmail || isAdmin;
    const canSeeExactLocation = isAdmin || isOwnPost;

    let photos = data.photos;
    let cleanDesc = data.description;
    if (!Array.isArray(photos) || photos.length === 0) {
      if (data.description && data.description.startsWith('{"photos":')) {
        try {
          const dividerIndex = data.description.indexOf(' || ');
          if (dividerIndex !== -1) {
            const jsonStr = data.description.substring(0, dividerIndex);
            const payload = JSON.parse(jsonStr);
            if (Array.isArray(payload.photos)) {
              photos = payload.photos;
            }
            cleanDesc = data.description.substring(dividerIndex + 4);
          }
        } catch (e) {}
      }
    }
    if (!Array.isArray(photos) || photos.length === 0) {
      photos = data.photo_url ? [data.photo_url] : [];
    }

    const { count: reactionCount } = await supabaseAdmin
      .from('post_reactions')
      .select('*', { count: 'exact', head: true })
      .eq('post_id', params.id);

    const coarse = coarsenCoordinates(data.id, latitude, longitude);

    return NextResponse.json({ 
      pet: { 
        ...safePet, 
        city: sanitizePublicCity(data.city) || formatPublicCity(data.city) || data.city,
        type: pet_type,
        latitude: canSeeExactLocation ? latitude : (coarse?.lat ?? null),
        longitude: canSeeExactLocation ? longitude : (coarse?.lng ?? null),
        is_approximate_location: !canSeeExactLocation,
        is_own_post: isOwnPost,
        ...(isSignedIn ? { contact_email } : {}),
        ...(canSeeExactLocation ? { contact_phone, zip_code } : {}),
        photos,
        description: cleanDesc,
        reaction_count: reactionCount || 0
      } 
    });
  } catch (err: any) {
    console.error('[Lost Pets GET ID]', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
