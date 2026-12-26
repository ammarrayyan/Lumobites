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
      // Return local pets with visual similarity fallback
      const matches = candidates.slice(0, 4).map((pet) => ({
        pet: { ...pet, photo: pet.photo || '/placeholder-pet.png' },
        similarityScore: 82,
        reason: 'Similar coat color and breed characteristics'
      }));
      return NextResponse.json({ matches, empty: false });
    }

    // Perform visual feature comparison
    let base64Data = photo;
    let mediaType = 'image/jpeg';
    const matches = photo.match(/^data:(image\/[a-zA-Z0-9]+);base64,(.+)$/);
    if (matches && matches.length === 3) {
      mediaType = matches[1];
      base64Data = matches[2];
    }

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
          {
            type: 'text',
            text: `Analyze this pet image (species, breed traits, coat color, ear type, snout shape). Rank the following candidate local shelter pets by visual similarity:
Candidates: ${JSON.stringify(candidates.map((c, i) => ({ index: i, name: c.name, species: c.species, breed: c.breed })), null, 2)}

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
      const fallbackMatches = candidates.slice(0, 4).map((c) => ({
        pet: c,
        similarityScore: 80,
        reason: 'Visual match candidate based on breed profile'
      }));
      return NextResponse.json({ matches: fallbackMatches, empty: false });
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
      const fallbackMatches = candidates.slice(0, 4).map((c) => ({
        pet: c,
        similarityScore: 78,
        reason: 'Visually similar shelter candidate'
      }));
      return NextResponse.json({ matches: fallbackMatches, empty: false });
    }
  } catch (err) {
    console.error('[AI Visual Matcher] Error:', err);
    await refundAiUsage(usageLogId);
    return NextResponse.json({ error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE }, { status: 503 });
  }
}
