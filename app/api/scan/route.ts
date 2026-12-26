import { NextRequest, NextResponse } from 'next/server';
import { checkAndTrackAiUsage, refundAiUsage } from '@/lib/aiLimiter';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import {
  analyzeIngredientsWithModel,
  FRIENDLY_SCAN_UNAVAILABLE_MESSAGE,
} from '@/lib/aiModels';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  let usageLogId: string | null | undefined = null;
  try {
    const body = await req.json();
    const ingredients = body.ingredients;
    const userEmail = body.email || body.userEmail;
    const verifiedEmail = await getVerifiedSessionEmail(req);

    if (!ingredients || typeof ingredients !== 'string' || !ingredients.trim()) {
      return NextResponse.json({ error: 'Ingredients are required' }, { status: 400 });
    }

    const limitCheck = await checkAndTrackAiUsage({
      feature: 'ingredient_scanner',
      userEmail,
      verifiedEmail,
      request: req,
    });

    if (!limitCheck.allowed) {
      return NextResponse.json({ error: limitCheck.reason, isPro: limitCheck.isPro }, { status: 429 });
    }
    usageLogId = limitCheck.usageLogId;

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      console.error('[Scan API] ANTHROPIC_API_KEY is not configured');
      await refundAiUsage(usageLogId);
      return NextResponse.json({ error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE }, { status: 503 });
    }

    const uniqueId = Math.random().toString(36).substring(7) + '-' + Date.now();
    console.log(`[Scan API] Fresh request initiated. ID: ${uniqueId}, Ingredients length: ${ingredients.length} chars`);

    const scanOutcome = await analyzeIngredientsWithModel({
      ingredients,
      apiKey,
      uniqueId,
      onFailure: () => refundAiUsage(usageLogId),
    });

    if (!scanOutcome.ok) {
      return NextResponse.json({ error: scanOutcome.error }, { status: 503 });
    }

    return NextResponse.json({
      success: true,
      grade: scanOutcome.grade,
      dangerous: scanOutcome.dangerous,
      concerning: scanOutcome.concerning,
      safe: scanOutcome.safe,
      summary: scanOutcome.summary,
    });
  } catch (error) {
    console.error('[Scan API] Unexpected request error:', error);
    await refundAiUsage(usageLogId);
    return NextResponse.json({ error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE }, { status: 503 });
  }
}
