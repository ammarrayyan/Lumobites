import { NextRequest, NextResponse } from 'next/server';
import { checkAndTrackAiUsage, refundAiUsage } from '@/lib/aiLimiter';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import {
  AI_MODELS,
  FRIENDLY_SCAN_UNAVAILABLE_MESSAGE,
  callAnthropicMessages,
  extractAnthropicText,
  stripMarkdownJsonFences,
} from '@/lib/aiModels';

// Reads text the OWNER pasted from their own post and returns form fields.
// Nothing is fetched from any website, and nothing is saved here.
export async function POST(request: NextRequest) {
  let usageLogId: string | null | undefined = null;
  try {
    const body = await request.json();
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 3000) : '';
    if (text.length < 10) {
      return NextResponse.json({ error: 'Paste the text of your post first.' }, { status: 400 });
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE }, { status: 503 });
    }

    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!verifiedEmail) {
      return NextResponse.json({ error: 'Please sign in to use AI features.', requireAuth: true }, { status: 401 });
    }

    const limitCheck = await checkAndTrackAiUsage({
      feature: 'post_import',
      userEmail: verifiedEmail,
      verifiedEmail,
      request,
    });
    if (!limitCheck.allowed) {
      return NextResponse.json({ error: limitCheck.reason, isPro: limitCheck.isPro }, { status: 429 });
    }
    usageLogId = limitCheck.usageLogId;

    const today = new Date().toISOString().slice(0, 10);
    const response = await callAnthropicMessages({
      apiKey,
      model: AI_MODELS.sonnet,
      maxTokens: 600,
      messages: [{
        role: 'user',
        content: `Today is ${today}. Below is text a pet owner copied from their own lost or found pet post. Extract fields. Use ONLY what the text says; use "" when unknown. Do not guess.
Return ONLY JSON:
{
  "type": "lost or found",
  "species": "dog or cat or other",
  "pet_name": "",
  "description": "1-3 plain sentences: breed, color, size, markings, collar, microchip, behavior. Leave out phone numbers, emails and street addresses.",
  "place": "city or neighborhood or cross streets where last seen, no house number",
  "date": "YYYY-MM-DD if stated or clearly implied (e.g. yesterday), else empty",
  "phone": "10 digit US phone if the owner wrote one, digits only, else empty"
}

POST TEXT:
"""
${text}
"""`,
      }],
    });

    if (!response.ok) {
      await refundAiUsage(usageLogId);
      return NextResponse.json({ error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE }, { status: 503 });
    }

    const data = await response.json();
    const parsed = JSON.parse(stripMarkdownJsonFences(extractAnthropicText(data)));
    const phoneDigits = String(parsed.phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

    return NextResponse.json({
      type: parsed.type === 'found' ? 'found' : parsed.type === 'lost' ? 'lost' : '',
      species: ['dog', 'cat', 'other'].includes(parsed.species) ? parsed.species : '',
      pet_name: str(parsed.pet_name, 60),
      description: str(parsed.description, 600),
      place: str(parsed.place, 120),
      date: /^\d{4}-\d{2}-\d{2}$/.test(str(parsed.date, 10)) ? str(parsed.date, 10) : '',
      phone: phoneDigits.length === 10 ? phoneDigits : '',
    });
  } catch (err) {
    console.error('[parse-post] failed', err);
    await refundAiUsage(usageLogId).catch(() => {});
    return NextResponse.json({ error: 'Could not read that post. Please fill the form by hand.' }, { status: 500 });
  }
}
