import { NextRequest, NextResponse } from 'next/server';

const MAX_BODY_BYTES = 2048;

function capString(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

export async function POST(request: NextRequest) {
  try {
    const contentLengthHeader = request.headers.get('content-length');
    if (contentLengthHeader) {
      const parsedLength = Number(contentLengthHeader);
      if (Number.isFinite(parsedLength) && parsedLength > MAX_BODY_BYTES) {
        return NextResponse.json({ ok: false, error: 'Payload too large' }, { status: 413 });
      }
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
      return NextResponse.json({ ok: false, error: 'Payload too large' }, { status: 413 });
    }

    const body: unknown = JSON.parse(rawBody);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }

    const record = body as Record<string, unknown>;
    const event =
      capString(record.step, 48) ??
      (typeof record.isCapacitor === 'boolean' || record.platform !== undefined ? 'init' : 'unknown');

    const safeSummary: {
      event: string;
      platform?: string;
      isCapacitor?: boolean;
      receive?: string;
      timestamp?: string;
    } = { event };

    const platform = capString(record.platform, 24);
    if (platform) safeSummary.platform = platform;
    if (typeof record.isCapacitor === 'boolean') safeSummary.isCapacitor = record.isCapacitor;
    const receive = capString(record.receive, 24);
    if (receive) safeSummary.receive = receive;
    const timestamp = capString(record.timestamp, 40);
    if (timestamp) safeSummary.timestamp = timestamp;

    console.log('=== PUSH DEBUG ===', JSON.stringify(safeSummary));
    return NextResponse.json({ ok: true });
  } catch {
    console.error('[Push Debug] Invalid request body');
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
