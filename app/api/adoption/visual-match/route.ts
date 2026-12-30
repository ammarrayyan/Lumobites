import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { checkAndTrackAiUsage, refundAiUsage } from '@/lib/aiLimiter';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { coarsenCoordinates, sanitizePublicCity } from '@/lib/mapPrivacy';
import { formatPublicCity } from '@/lib/formatCity';
import {
  AI_MODELS,
  FRIENDLY_SCAN_UNAVAILABLE_MESSAGE,
  callAnthropicMessages,
  extractAnthropicText,
  stripMarkdownJsonFences,
} from '@/lib/aiModels';

// Download a candidate pet photo so the AI can compare real photos (same approach as lost-pet photo search).
async function fetchImageAsBase64(url: string): Promise<{ media_type: string; data: string } | null> {
  if (!url) return null;
  if (url.startsWith('data:')) {
    const m = url.match(/^data:(image\/[a-zA-Z0-9]+);base64,(.+)$/);
    return m && m.length === 3 ? { media_type: m[1], data: m[2] } : null;
  }
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 4_000_000) return null;
    const ct = res.headers.get('content-type') || 'image/jpeg';
    return {
      media_type: ct.includes('png') ? 'image/png' : ct.includes('webp') ? 'image/webp' : 'image/jpeg',
      data: buf.toString('base64'),
    };
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  let usageLogId: string | null | undefined = null;
  try {
    const body = await request.json();
    const { photo, email } = body;

    if (!photo) {
      return NextResponse.json({ error: 'Photo is required for visual matching.' }, { status: 400 });
    }

    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!verifiedEmail) {
      return NextResponse.json(
        { error: 'Please sign in to use AI features.', requireAuth: true },
        { status: 401 }
      );
    }

    const limitCheck = await checkAndTrackAiUsage({
      feature: 'adoption_matcher',
      userEmail: email,
      verifiedEmail,
      request,
    });

    if (!limitCheck.allowed) {
      return NextResponse.json({ error: limitCheck.reason, isPro: limitCheck.isPro }, { status: 429 });
    }
    usageLogId = limitCheck.usageLogId;

    // Fetch active Lumo Bites shelter listings only (strictly omit shelter email/phone)
    const { data: rawLocalPets } = await supabaseAdmin
      .from('adoption_pets')
      .select('id, shelter_id, name, species, breed, age, size, sex, description, photo_urls, status, city, state, shelters(org_name, city, state, lat, lng, is_paused, subscription_status, trial_end)')
      .eq('status', 'available');

    interface RawShelterJoin {
      org_name?: string | null;
      city?: string | null;
      state?: string | null;
      lat?: number | string | null;
      lng?: number | string | null;
      is_paused?: boolean | null;
      subscription_status?: string | null;
      trial_end?: string | null;
    }

    interface RawAdoptionPet {
      id: string;
      shelter_id: string;
      name: string;
      species: string;
      breed: string;
      age?: string | null;
      size?: string | null;
      sex?: string | null;
      description?: string | null;
      photo_urls?: string[] | null;
      status?: string | null;
      city?: string | null;
      state?: string | null;
      shelters?: RawShelterJoin | RawShelterJoin[] | null;
    }

    const resolveShelter = (s?: RawShelterJoin | RawShelterJoin[] | null): RawShelterJoin | null =>
      Array.isArray(s) ? (s[0] ?? null) : (s ?? null);

    const now = new Date();
    const localPets = ((rawLocalPets || []) as RawAdoptionPet[]).filter((p) => {
      const s = resolveShelter(p.shelters);
      if (!s) return true;
      if (s.is_paused === true) return false;
      if (s.subscription_status === 'active') return true;
      if (s.subscription_status === 'canceled') return false;
      if (s.trial_end && new Date(s.trial_end) < now) return false;
      return true;
    });

    if (!localPets || localPets.length === 0) {
      await refundAiUsage(usageLogId);
      return NextResponse.json({
        matches: [],
        empty: true,
        message: 'No local rescue photos yet to compare — check back soon, or try our lifestyle matching above.'
      });
    }

    // Prepare strictly public-safe candidate info (no shelter email/phone or exact address)
    const candidates = localPets.map((p) => {
      const s = resolveShelter(p.shelters);
      const coarse = coarsenCoordinates(
        p.shelter_id || p.id,
        s?.lat ? Number(s.lat) : null,
        s?.lng ? Number(s.lng) : null
      );
      const rawCity = p.city && p.state ? `${p.city}, ${p.state}` : p.city || (s?.city && s?.state ? `${s.city}, ${s.state}` : s?.city || '');
      const publicCity = sanitizePublicCity(rawCity) || formatPublicCity(rawCity) || 'Local Shelter';
      return {
        id: p.id,
        name: p.name,
        species: p.species,
        breed: p.breed,
        age: p.age || undefined,
        size: p.size || undefined,
        sex: p.sex || undefined,
        photo: p.photo_urls?.[0] || '',
        shelter_id: p.shelter_id,
        shelter_name: s?.org_name || 'Local Rescue',
        city: publicCity,
        lat: coarse?.lat ?? null,
        lng: coarse?.lng ?? null,
        is_approximate_location: true,
      };
    });

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      await refundAiUsage(usageLogId);
      return NextResponse.json({ error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE }, { status: 503 });
    }

    // Perform visual feature comparison
    let base64Data = photo;
    let mediaType = 'image/jpeg';
    const matches = photo.match(/^data:(image\/[a-zA-Z0-9]+);base64,(.+)$/);
    if (matches && matches.length === 3) {
      mediaType = matches[1];
      base64Data = matches[2];
    }

    // Attach up to 9 candidate photos (10 images total with the customer's photo) so the AI compares real photos.
    const photoCandidates = await Promise.all(
      candidates.slice(0, 9).map(async (c, index) => ({ index, img: await fetchImageAsBase64(c.photo) }))
    );
    const attached = photoCandidates.filter((c): c is { index: number; img: { media_type: string; data: string } } => !!c.img);
    const imageRefByIndex = new Map<number, number>();
    attached.forEach((c, n) => imageRefByIndex.set(c.index, n + 2));

    const res = await callAnthropicMessages({
      apiKey,
      model: AI_MODELS.sonnet,
      maxTokens: 1536,
      messages: [{
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: mediaType,
              data: base64Data
            }
          },
          ...attached.map((c) => ({
            type: 'image' as const,
            source: { type: 'base64' as const, media_type: c.img.media_type, data: c.img.data },
          })),
          {
            type: 'text',
            text: `The first image (Image 1) is the customer's photo. Compare it with the candidate shelter pets' photos (Image 2 onward, where "image_reference" tells you which one belongs to which pet) by species, breed traits, coat color and markings, ear type and snout shape. Pets with no image_reference have no photo here, so judge them only by their written breed. Rank ALL of the following candidate local shelter pets of the same species by visual similarity. Include loose resemblances too with a low score (10-40) instead of leaving them out:
Candidates: ${JSON.stringify(candidates.map((c, i) => ({ index: i, name: c.name, species: c.species, breed: c.breed, image_reference: imageRefByIndex.has(i) ? `Image ${imageRefByIndex.get(i)}` : null })), null, 2)}

Return a JSON object:
{
  "matches": [
    { "index": 0, "similarityScore": 92, "reason": "Matching coat coloring and face structure." }
  ]
}`
          }
        ]
      }]
    });

    if (!res.ok) {
      console.error('[AI Visual Matcher] Anthropic error:', res.status, res.statusText);
      await refundAiUsage(usageLogId);
      return NextResponse.json({ error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE }, { status: 503 });
    }

    const data = await res.json();
    const responseText = extractAnthropicText(data);
    const cleanJsonStr = stripMarkdownJsonFences(responseText);

    try {
      const parsed = JSON.parse(cleanJsonStr) as {
        matches?: Array<{ index: number; similarityScore: number; reason: string }>;
      };
      const rankedMatches = (parsed.matches || []).map((m) => ({
        pet: candidates[m.index] || candidates[0],
        similarityScore: m.similarityScore,
        reason: m.reason
      })).filter((m) => Boolean(m.pet));

      return NextResponse.json({ matches: rankedMatches, empty: false });
    } catch {
      await refundAiUsage(usageLogId);
      return NextResponse.json({ error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE }, { status: 503 });
    }
  } catch (err) {
    console.error('[AI Visual Matcher] Error:', err);
    await refundAiUsage(usageLogId);
    return NextResponse.json({ error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE }, { status: 503 });
  }
}
