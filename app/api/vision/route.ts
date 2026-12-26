import { NextRequest, NextResponse } from 'next/server';
import { checkAndTrackAiUsage, refundAiUsage } from '@/lib/aiLimiter';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { AI_MODELS, FRIENDLY_SCAN_UNAVAILABLE_MESSAGE } from '@/lib/aiModels';

export async function POST(req: NextRequest) {
  let usageLogId: string | null | undefined = null;
  try {
    const formData = await req.formData();
    const image = formData.get('image') as File | null;
    const userEmail = (formData.get('email') as string | null) || (formData.get('userEmail') as string | null);
    const verifiedEmail = await getVerifiedSessionEmail(req);

    if (!image) {
      return NextResponse.json({ error: 'No image provided' }, { status: 400 });
    }

    const limitCheck = await checkAndTrackAiUsage({
      feature: 'vision_scanner',
      userEmail,
      verifiedEmail,
      request: req,
    });

    if (!limitCheck.allowed) {
      return NextResponse.json({ error: limitCheck.reason }, { status: 429 });
    }
    usageLogId = limitCheck.usageLogId;

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      console.error('[Vision API] ANTHROPIC_API_KEY is not configured');
      await refundAiUsage(usageLogId);
      return NextResponse.json({ error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE }, { status: 503 });
    }

    // Convert file to base64
    const buffer = Buffer.from(await image.arrayBuffer());
    const base64Image = buffer.toString('base64');
    const mediaType = image.type || 'image/jpeg';

    // Call Anthropic Messages API directly
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: AI_MODELS.sonnet,
        max_tokens: 1024,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: mediaType,
                  data: base64Image
                }
              },
              {
                type: 'text',
                text: 'Look at this photo. 1) Is this a cat, dog, or human/something else? 2) What specific breed of pet is it? If a human is detected instead of a pet, set petType to "none" and breed to "N/A - This is a human". 3) Confidence level: High, Medium, or Low. Respond in JSON only: {petType: "cat" | "dog" | "none", breed: string, confidence: "High" | "Medium" | "Low", breedDescription: string}'
              }
            ]
          }
        ]
      })
    });

    const data = await response.json().catch(() => null);

    if (!response.ok || !data) {
      console.error('[Vision API] Claude API Error:', response.status, data);
      await refundAiUsage(usageLogId);
      return NextResponse.json({ error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE }, { status: 503 });
    }

    const textContent = data.content?.find((c: { type?: string; text?: string }) => c.type === 'text')?.text || '';

    // Parse the JSON safely
    const cleanText = textContent.replace(/```json|```/g, '').trim();
    const result = JSON.parse(cleanText);

    return NextResponse.json({
      success: true,
      breed: result.breed,
      petType: result.petType,
      confidence: result.confidence,
      breedDescription: result.breedDescription || ''
    });

  } catch (error) {
    console.error('[Vision API] Unexpected error:', error);
    await refundAiUsage(usageLogId);
    return NextResponse.json({ error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE }, { status: 503 });
  }
}
