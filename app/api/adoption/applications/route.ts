import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { sendPushNotification } from '@/lib/push';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';

const NO_STORE = { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' };
const STATUSES = ['new', 'reviewing', 'approved', 'declined'];

function clean(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

// GET ?shelter_id=...  -> the shelter's applications (shelter owner only)
// GET ?mine=1&pet_id=... -> the signed-in person's own application for that pet
export async function GET(request: NextRequest) {
  try {
    const email = await getVerifiedSessionEmail(request);
    if (!email) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const shelterId = searchParams.get('shelter_id');
    const petId = searchParams.get('pet_id');

    if (shelterId) {
      const { data: shelter } = await supabaseAdmin.from('shelters').select('id, email').eq('id', shelterId).maybeSingle();
      if (!shelter || (shelter.email || '').toLowerCase().trim() !== email) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      const { data, error } = await supabaseAdmin
        .from('adoption_applications')
        .select('*')
        .eq('shelter_id', shelterId)
        .order('created_at', { ascending: false });
      if (error) return NextResponse.json({ applications: [], error: error.message }, { headers: NO_STORE });
      const rows = data || [];
      const petIds = Array.from(new Set(rows.map((r: { pet_id: string }) => r.pet_id)));
      const names: Record<string, { name?: string }> = {};
      if (petIds.length > 0) {
        const { data: pets } = await supabaseAdmin.from('adoption_pets').select('id, name').in('id', petIds);
        (pets || []).forEach((p: { id: string; name: string }) => { names[p.id] = { name: p.name }; });
      }
      const applications = rows.map((r: { pet_id: string }) => ({ ...r, adoption_pets: names[r.pet_id] || null }));
      return NextResponse.json({ applications }, { headers: NO_STORE });
    }

    if (petId) {
      const { data } = await supabaseAdmin
        .from('adoption_applications')
        .select('id, status, created_at')
        .eq('pet_id', petId)
        .eq('applicant_email', email)
        .order('created_at', { ascending: false })
        .limit(1);
      return NextResponse.json({ application: data?.[0] || null }, { headers: NO_STORE });
    }

    return NextResponse.json({ error: 'Missing shelter_id or pet_id' }, { status: 400 });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Internal server error' }, { status: 500 });
  }
}

// POST: an adopter applies for a pet
export async function POST(request: NextRequest) {
  try {
    const email = await getVerifiedSessionEmail(request);
    if (!email) return NextResponse.json({ error: 'Please sign in to apply.' }, { status: 401 });

    const body = await request.json();
    const petId = clean(body.pet_id, 80);
    const name = clean(body.name, 120);
    if (!petId || !name) return NextResponse.json({ error: 'Please add your name.' }, { status: 400 });

    const answers = {
      phone: clean(body.phone, 40),
      home: clean(body.home, 40),
      yard: clean(body.yard, 40),
      other_pets: clean(body.other_pets, 400),
      experience: clean(body.experience, 600),
      why: clean(body.why, 800),
    };
    if (!answers.why) return NextResponse.json({ error: 'Please tell the shelter a little about why you want to adopt.' }, { status: 400 });

    const { data: pet } = await supabaseAdmin
      .from('adoption_pets')
      .select('id, name, status, shelter_id, shelters(email, org_name)')
      .eq('id', petId)
      .maybeSingle();
    if (!pet) return NextResponse.json({ error: 'Pet not found.' }, { status: 404 });
    if (pet.status === 'adopted') return NextResponse.json({ error: 'This pet has already been adopted.' }, { status: 400 });

    const shelterObj = Array.isArray(pet.shelters) ? pet.shelters[0] : (pet.shelters as { email?: string } | null);
    const shelterEmail = (shelterObj?.email || '').toLowerCase().trim();
    if (shelterEmail && shelterEmail === email) {
      return NextResponse.json({ error: 'You cannot apply for your own shelter listing.' }, { status: 400 });
    }

    // One open application per person per pet
    const { data: existing } = await supabaseAdmin
      .from('adoption_applications')
      .select('id')
      .eq('pet_id', petId)
      .eq('applicant_email', email)
      .limit(1);
    if (existing && existing.length > 0) {
      return NextResponse.json({ error: 'You already applied for this pet. The shelter will contact you.' }, { status: 409 });
    }

    const { data: app, error } = await supabaseAdmin
      .from('adoption_applications')
      .insert({
        pet_id: petId,
        shelter_id: pet.shelter_id,
        applicant_email: email,
        applicant_name: name,
        answers,
        status: 'new',
      })
      .select('id')
      .single();
    if (error) {
      console.error('[Adoption Applications] insert error:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (shelterEmail) {
      const title = `New adoption application for ${pet.name || 'a pet'}`;
      const msg = `${name} applied to adopt ${pet.name || 'a pet'}.`;
      const link = '/adoption/shelter/dashboard?tab=applications';
      try {
        await supabaseAdmin.from('notifications').insert({
          recipient_email: shelterEmail,
          type: 'adoption_application',
          title,
          message: msg,
          link,
          read: false,
        });
        await sendPushNotification(shelterEmail, title, msg, link);
      } catch (e) {
        console.error('[Adoption Applications] notify error:', e);
      }
    }

    return NextResponse.json({ success: true, id: app?.id });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Internal server error' }, { status: 500 });
  }
}

// PATCH: shelter updates the status of an application
export async function PATCH(request: NextRequest) {
  try {
    const email = await getVerifiedSessionEmail(request);
    if (!email) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    const { id, status } = await request.json();
    if (!id || !STATUSES.includes(status)) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });

    const { data: app } = await supabaseAdmin
      .from('adoption_applications')
      .select('id, shelter_id, applicant_email')
      .eq('id', id)
      .maybeSingle();
    if (!app) return NextResponse.json({ error: 'Application not found' }, { status: 404 });
    const { data: shelter } = await supabaseAdmin.from('shelters').select('email').eq('id', app.shelter_id).maybeSingle();
    if (!shelter || (shelter.email || '').toLowerCase().trim() !== email) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { error } = await supabaseAdmin.from('adoption_applications').update({ status }).eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Internal server error' }, { status: 500 });
  }
}
