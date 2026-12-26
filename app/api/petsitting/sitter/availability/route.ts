import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const sitterId = searchParams.get('sitter_id');
    const email = searchParams.get('email');

    if (!sitterId && !email) {
      return NextResponse.json({ error: 'sitter_id or email is required' }, { status: 400 });
    }

    let query = supabaseAdmin.from('sitters').select('id, blocked_dates, available_days, available_times');
    if (sitterId) {
      query = query.eq('id', sitterId);
    } else {
      query = query.eq('email', email!.toLowerCase().trim());
    }

    const { data: sitter, error: sitterError } = await query.maybeSingle();

    if (sitterError) {
      console.error('[Availability GET] Fetch Sitter Error:', sitterError);
      return NextResponse.json({ error: sitterError.message }, { status: 500 });
    }

    if (!sitter) {
      return NextResponse.json({ error: 'Sitter not found' }, { status: 404 });
    }

    // Fetch accepted bookings
    const { data: bookings, error: bookingsError } = await supabaseAdmin
      .from('sitting_requests')
      .select('booking_number, dates, status, time_slot')
      .eq('sitter_id', sitter.id)
      .eq('status', 'accepted');

    if (bookingsError) {
      console.error('[Availability GET] Fetch Bookings Error:', bookingsError);
      return NextResponse.json({ error: bookingsError.message }, { status: 500 });
    }

    // Helper to parse dates like "Jun 5, 2026 → Jun 8, 2026"
    const parseBookingDates = (dateStr: string) => {
      if (!dateStr) return null;
      const parts = dateStr.split(' → ');
      if (parts.length === 2) {
        const start = new Date(parts[0]);
        const end = new Date(parts[1]);
        if (!isNaN(start.getTime()) && !isNaN(end.getTime())) {
          return { start, end };
        }
      }
      return null;
    };

    // Helper to get dates between start and end in YYYY-MM-DD format
    const getDatesInRange = (startDate: Date, endDate: Date) => {
      const dates: string[] = [];
      const current = new Date(startDate);
      while (current <= endDate) {
        dates.push(current.toISOString().split('T')[0]);
        current.setDate(current.getDate() + 1);
      }
      return dates;
    };

    const accepted_bookings = (bookings || []).map((booking: { booking_number?: string; dates: string; time_slot?: string | null }) => {
      const parsed = parseBookingDates(booking.dates);
      const dates_in_range = parsed ? getDatesInRange(parsed.start, parsed.end) : [];
      return {
        booking_number: booking.booking_number,
        start_date: parsed ? parsed.start.toISOString().split('T')[0] : null,
        end_date: parsed ? parsed.end.toISOString().split('T')[0] : null,
        dates_in_range,
        time_slot: booking.time_slot || null
      };
    });

    return NextResponse.json({
      success: true,
      blocked_dates: sitter.blocked_dates || [],
      available_days: sitter.available_days || [],
      available_times: sitter.available_times || [],
      accepted_bookings
    });
  } catch (error: unknown) {
    console.error('[Availability GET] Server Error:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!verifiedEmail) {
      return NextResponse.json(
        { error: 'Authentication required. Please sign in with your verified sitter account.', requires_auth: true },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { sitter_id, blocked_dates, availability } = body;

    const hasBlockedDates = Array.isArray(blocked_dates);
    const hasAvailabilityFlag = typeof availability === 'boolean';
    if (!hasBlockedDates && !hasAvailabilityFlag) {
      return NextResponse.json(
        { error: 'Provide blocked_dates array or availability boolean' },
        { status: 400 }
      );
    }

    const updatePayload: { blocked_dates?: string[]; availability?: boolean } = {};
    if (hasBlockedDates) updatePayload.blocked_dates = blocked_dates;
    if (hasAvailabilityFlag) updatePayload.availability = availability;

    let updateQuery = supabaseAdmin.from('sitters').update(updatePayload);
    if (sitter_id) {
      updateQuery = updateQuery.or(`id.eq.${sitter_id},email.eq.${verifiedEmail}`).eq('email', verifiedEmail);
    } else {
      updateQuery = updateQuery.eq('email', verifiedEmail);
    }

    const { error } = await updateQuery;

    if (error) {
      console.error('[Availability POST] Update Error:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      ...(hasBlockedDates ? { blocked_dates } : {}),
      ...(hasAvailabilityFlag ? { availability } : {}),
    });
  } catch (error: unknown) {
    console.error('[Availability POST] Server Error:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 });
  }
}
