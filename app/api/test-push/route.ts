import { NextRequest, NextResponse } from 'next/server';
import { sendPushNotification } from '@/lib/push';
import { isAuthorizedAdmin } from '@/lib/adminAuth';

export async function GET(request: NextRequest) {
  if (!isAuthorizedAdmin(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const email = request.nextUrl.searchParams.get('email')?.trim();
  if (!email) {
    return NextResponse.json({ error: 'email required' }, { status: 400 });
  }

  console.log('=== TEST PUSH START ===');
  await sendPushNotification(email, 'Test 🐾', 'Test notification', '/petsitting');
  console.log('=== TEST PUSH COMPLETE ===');

  return NextResponse.json({ success: true });
}
