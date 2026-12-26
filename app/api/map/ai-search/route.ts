import { NextRequest, NextResponse } from 'next/server';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { executeMapAiSearch } from '@/lib/mapAiSearch';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const verifiedEmail = await getVerifiedSessionEmail(request);
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const result = await executeMapAiSearch({
    verifiedEmail,
    body,
    request,
  });
  return NextResponse.json(result.payload, { status: result.status });
}
