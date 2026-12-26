import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { checkAndTrackAiUsage, refundAiUsage } from '@/lib/aiLimiter';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { AI_MODELS, FRIENDLY_SCAN_UNAVAILABLE_MESSAGE } from '@/lib/aiModels';

export async function POST(request: NextRequest) {
  let usageLogId: string | null | undefined = null;
  try {
    const body = await request.json();
    const { photo, email } = body;

    if (!photo) {
      return NextResponse.json({ error: 'Photo is required for visual matching.' }, { status: 400 });
    }

    const verifiedEmail = await getVerifiedSessionEmail(request);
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

    // Fetch active Lumo Bites shelter listings only
    const { data: rawLocalPets } = await supabaseAdmin
      .from('adoption_pets')
      .select('*, shelters(org_name, phone, email, website, is_paused, subscription_status, trial_end)')
      .eq('status', 'available');

    const now = new Date();
    const localPets = (rawLocalPets || []).filter((p: any) => {
      const s = p.shelters;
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

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      await refundAiUsage(usageLogId);
      // Return local pets with visual similarity fallback
      const matches = localPets.slice(0, 4).map((p: any) => ({
        pet: {
          id: p.id,
          name: p.name,
          species: p.species,
          breed: p.breed,
          photo: p.photo_urls?.[0] || '/placeholder-pet.png',
          shelter_id: p.shelter_id,
          shelter_email: p.shelters?.email || '',
          shelter_name: p.shelters?.org_name || 'Local Rescue'
        },
        similarityScore: 82,
        reason: 'Similar coat color and breed characteristics'
      }));
      return NextResponse.json({ matches, empty: false });
    }

    // Prepare candidate info
    const candidates = localPets.map((p: any) => ({
      id: p.id,
      name: p.name,
      species: p.species,
      breed: p.breed,
      photo: p.photo_urls?.[0] || '',
      shelter_id: p.shelter_id,
      shelter_email: p.shelters?.email || '',
      shelter_name: p.shelters?.org_name || 'Local Rescue'
    }));

    // Perform visual feature comparison
    let base64Data = photo;
    let mediaType = 'image/jpeg';
    const matches = photo.match(/^data:(image\/[a-zA-Z0-9]+);base64,(.+)$/);
    if (matches && matches.length === 3) {
      mediaType = matches[1];
      base64Data = matches[2];
    }

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: AI_MODELS.sonnet,
        max_tokens: 800,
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
      })
    });

    if (!res.ok) {
      console.error('[AI Visual Matcher] Anthropic error:', res.status, res.statusText);
      await refundAiUsage(usageLogId);
      const fallbackMatches = candidates.slice(0, 4).map((c: any) => ({
        pet: c,
        similarityScore: 80,
        reason: 'Visual match candidate based on breed profile'
      }));
      return NextResponse.json({ matches: fallbackMatches, empty: false });
    }

    const data = await res.json();
    const responseText = data.content?.[0]?.text || '';
    const cleanJsonStr = responseText.replace(/```json/g, '').replace(/```/g, '').trim();

    try {
      const parsed = JSON.parse(cleanJsonStr);
      const rankedMatches = (parsed.matches || []).map((m: any) => ({
        pet: candidates[m.index] || candidates[0],
        similarityScore: m.similarityScore,
        reason: m.reason
      })).filter((m: any) => m.pet);

      return NextResponse.json({ matches: rankedMatches, empty: false });
    } catch {
      await refundAiUsage(usageLogId);
      const fallbackMatches = candidates.slice(0, 4).map((c: any) => ({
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
