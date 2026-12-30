import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { randomUUID } from 'crypto';
import { extractAdoptionMeta, packAdoptionDescription, ADOPTION_META_START } from '@/lib/adoptionMetaHelper';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';
import { isAuthorizedAdmin } from '@/lib/adminAuth';
import { coarsenCoordinates, sanitizePublicCity } from '@/lib/mapPrivacy';

async function processPhotoUrls(incomingUrls: string[]): Promise<string[]> {
  if (!incomingUrls || !Array.isArray(incomingUrls)) return [];
  const processed: string[] = [];

  for (const url of incomingUrls) {
    if (url && typeof url === 'string' && url.startsWith('data:image/')) {
      try {
        const matches = url.match(/^data:image\/([a-zA-Z0-9]+);base64,(.+)$/);
        if (matches && matches.length === 3) {
          const fileExt = matches[1] === 'jpeg' ? 'jpg' : matches[1];
          const base64Data = matches[2];
          const buffer = Buffer.from(base64Data, 'base64');
          const fileName = `adoption_${Date.now()}_${randomUUID()}.${fileExt}`;

          const { error: uploadError } = await supabaseAdmin.storage
            .from('adoption-pets')
            .upload(fileName, buffer, {
              contentType: `image/${matches[1]}`,
              upsert: true
            });

          if (!uploadError) {
            const { data: publicUrlData } = supabaseAdmin.storage
              .from('adoption-pets')
              .getPublicUrl(fileName);
            processed.push(publicUrlData.publicUrl);
            continue;
          }

          // Fallback to lost-pets bucket
          const { error: fallbackErr } = await supabaseAdmin.storage
            .from('lost-pets')
            .upload(fileName, buffer, {
              contentType: `image/${matches[1]}`,
              upsert: true
            });

          if (!fallbackErr) {
            const { data: publicUrlData } = supabaseAdmin.storage
              .from('lost-pets')
              .getPublicUrl(fileName);
            processed.push(publicUrlData.publicUrl);
            continue;
          }
        }
      } catch (err) {
        console.warn('[Adoption Pets API] Storage upload warning:', err);
      }
      processed.push(url);
    } else if (url && typeof url === 'string' && url.trim() !== '') {
      processed.push(url.trim());
    }
  }
  return processed;
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const species = searchParams.get('species');
    const age = searchParams.get('age');
    const size = searchParams.get('size');
    const city = searchParams.get('city');
    const shelter_id = searchParams.get('shelter_id');
    const status = searchParams.get('status');

    let query = supabaseAdmin.from('adoption_pets').select('*, shelters(id, org_name, phone, email, website, org_photo_url, is_paused, subscription_status, trial_end, lat, lng, city, state)');

    if (id) {
      query = query.eq('id', id);
    }
    if (shelter_id) {
      query = query.eq('shelter_id', shelter_id);
    }
    if (status) {
      query = query.eq('status', status);
    } else if (!shelter_id && !id) {
      query = query.eq('status', 'available');
    }
    if (species && species !== 'all') {
      query = query.ilike('species', `%${species}%`);
    }
    if (age && age !== 'all') {
      query = query.ilike('age', `%${age}%`);
    }
    if (size && size !== 'all') {
      query = query.ilike('size', `%${size}%`);
    }
    if (city) {
      query = query.ilike('city', `%${city}%`);
    }

    query = query.order('created_at', { ascending: false });

    const { data: rawPets, error } = await query;

    if (error) {
      console.error('[Adoption Pets API] GET error:', error);
      return NextResponse.json({ pets: [] });
    }

    const verifiedEmail = await getVerifiedSessionEmail(request);
    const isAdmin = isAuthorizedAdmin(request);
    const isSignedIn = !!verifiedEmail || isAdmin;

    const now = new Date();
    // When an id or shelter_id is provided, skip pause/trial filtering.
    // Public browse requests (no id/shelter_id) should still enforce visibility rules.
    const pets = (rawPets || []).filter((p: any) => {
      const s = p.shelters;
      if (!s) return true; // No shelter info, keep pet
      if (id || shelter_id) return true;
      // Public visibility rules:
      if (s.is_paused === true) return false;
      if (s.subscription_status === 'active') return true;
      if (s.subscription_status === 'canceled') return false;
      if (s.trial_end && new Date(s.trial_end) < now) return false;
      return true;
    }).map((p: any) => {
      const meta = extractAdoptionMeta(p);
      const { zip, shelters, latitude: rawPetLat, longitude: rawPetLng, ...restPet } = p;
      const shelterEmailLower = shelters?.email ? String(shelters.email).toLowerCase().trim() : '';
      const isOwnShelter = !!(verifiedEmail && shelterEmailLower && shelterEmailLower === verifiedEmail);
      const coarse = coarsenCoordinates(
        `adopt-${p.id}`,
        shelters?.lat ?? rawPetLat ?? null,
        shelters?.lng ?? rawPetLng ?? null
      );

      const safeShelter = shelters
        ? {
            id: shelters.id,
            org_name: shelters.org_name,
            website: shelters.website,
            org_photo_url: shelters.org_photo_url,
            is_paused: shelters.is_paused,
            subscription_status: shelters.subscription_status,
            trial_end: shelters.trial_end,
            ...(isSignedIn ? { email: shelters.email, phone: shelters.phone } : {}),
          }
        : null;

      return {
        ...restPet,
        latitude: coarse?.lat ?? null,
        longitude: coarse?.lng ?? null,
        city: sanitizePublicCity(p.city || [shelters?.city, shelters?.state].filter(Boolean).join(', ')) || p.city,
        shelters: safeShelter,
        is_own_shelter: isOwnShelter,
        ...(isAdmin || isOwnShelter ? { zip, adopted_by_email: meta.adoptedByEmail, adopted_at: meta.adoptedAt, review_sent: meta.reviewSent } : {}),
        ...(p.status === 'adopted' && meta.successStory ? { success_story: meta.successStory } : {}),
        description: meta.cleanDescription,
      };
    });

    return NextResponse.json({ pets });
  } catch (err: any) {
    console.error('[Adoption Pets API] Server error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      shelter_id,
      name,
      species,
      breed,
      age,
      size,
      sex,
      spayed_neutered,
      temperament,
      description,
      adoption_fee,
      adoption_process,
      photo_urls,
      city,
      state,
      zip
    } = body;

    if (!shelter_id || !name || !species) {
      return NextResponse.json({ error: 'Missing required fields (shelter_id, name, species)' }, { status: 400 });
    }

    // Verify shelter status server-side — only approved shelters can post pets
    const { data: shelterOrg } = await supabaseAdmin
      .from('shelters')
      .select('status, org_name, email')
      .eq('id', shelter_id)
      .single();

    if (!shelterOrg) {
      return NextResponse.json({ error: 'Shelter organization not found.' }, { status: 404 });
    }

    if (shelterOrg.status !== 'approved') {
      return NextResponse.json({
        error: `Posting denied: Shelter '${shelterOrg.org_name}' status is currently '${shelterOrg.status}'. Only approved rescue partners can post adoptable pets.`
      }, { status: 403 });
    }

    const isAdmin = isAuthorizedAdmin(request);
    const verifiedEmail = await getVerifiedSessionEmail(request);
    if (!isAdmin && (!verifiedEmail || shelterOrg.email?.toLowerCase().trim() !== verifiedEmail)) {
      return NextResponse.json(
        { error: 'Forbidden: You do not have permission to post pets for this shelter.', requires_auth: true },
        { status: 403 }
      );
    }

    const finalPhotoUrls = await processPhotoUrls(photo_urls || []);

    const { data: pet, error } = await supabaseAdmin
      .from('adoption_pets')
      .insert({
        shelter_id,
        name,
        species,
        breed: breed || 'Mixed',
        age: age || 'adult',
        size: size || 'medium',
        sex: sex || 'male',
        spayed_neutered: spayed_neutered ?? true,
        temperament: temperament || '',
        description: description || '',
        adoption_fee: adoption_fee || '',
        adoption_process: adoption_process || '',
        photo_urls: finalPhotoUrls,
        status: 'available',
        city: city || 'Local',
        state: state || '',
        zip: zip || ''
      })
      .select('*')
      .single();

    if (error) {
      console.error('[Adoption Pets API] POST error:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ pet });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const isAdmin = isAuthorizedAdmin(request);
    const verifiedEmail = await getVerifiedSessionEmail(request);

    if (!isAdmin && !verifiedEmail) {
      return NextResponse.json(
        { error: 'Authentication required. Please sign in with your verified shelter account.', requires_auth: true },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { id, ids, status, action, adopted_by_email, shelter_id, success_story, ...updates } = body;

    // Bulk actions
    if (ids && Array.isArray(ids)) {
      if (!isAdmin) {
        const { data: targetPets, error: fetchErr } = await supabaseAdmin
          .from('adoption_pets')
          .select('id, shelter_id, shelters(id, email)')
          .in('id', ids);

        if (fetchErr || !targetPets || targetPets.length !== ids.length) {
          return NextResponse.json({ error: 'One or more pet listings could not be found.' }, { status: 404 });
        }

        const isUnauthorized = targetPets.some((p: any) => {
          const sEmail = (p.shelters as any)?.email?.toLowerCase().trim();
          return !sEmail || sEmail !== verifiedEmail;
        });

        if (isUnauthorized) {
          return NextResponse.json({ error: 'Forbidden: You do not have permission to modify one or more selected pet listings.' }, { status: 403 });
        }
      }

      if (action === 'delete') {
        const { error } = await supabaseAdmin.from('adoption_pets').delete().in('id', ids);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        return NextResponse.json({ success: true, count: ids.length });
      }
      if (status) {
        const { error } = await supabaseAdmin.from('adoption_pets').update({ status }).in('id', ids);
        if (error) return NextResponse.json({ error: error.message }, { status: 500 });
        return NextResponse.json({ success: true, count: ids.length });
      }
    }

    if (!id) {
      return NextResponse.json({ error: 'Missing pet id' }, { status: 400 });
    }

    // Ownership check for single pet
    const { data: existingPet, error: fetchPetErr } = await supabaseAdmin
      .from('adoption_pets')
      .select('*, shelters(id, email)')
      .eq('id', id)
      .single();

    if (fetchPetErr || !existingPet) {
      return NextResponse.json({ error: 'Pet listing not found.' }, { status: 404 });
    }

    if (!isAdmin) {
      const sEmail = (existingPet.shelters as any)?.email?.toLowerCase().trim();
      if (!sEmail || sEmail !== verifiedEmail) {
        return NextResponse.json({ error: 'Forbidden: You do not have permission to modify this pet listing.' }, { status: 403 });
      }
    }

    // Special handling for marking as adopted
    if (status === 'adopted' || action === 'mark_adopted') {
      const { markPetAdopted } = await import('@/lib/adoptionPetHelper');
      const res = await markPetAdopted({
        petId: id,
        shelterId: shelter_id || existingPet.shelter_id,
        adoptedByEmail: adopted_by_email || null,
      });

      if (!res.success) {
        return NextResponse.json({ error: res.error || 'Failed to mark pet as adopted' }, { status: 500 });
      }

      return NextResponse.json({ pet: res.pet });
    }

    const updatePayload: any = { ...updates };
    if (status) updatePayload.status = status;
    if (updates.photo_urls && Array.isArray(updates.photo_urls)) {
      updatePayload.photo_urls = await processPhotoUrls(updates.photo_urls);
    }

    if (updates.description !== undefined && typeof updates.description === 'string') {
      const existingMeta = extractAdoptionMeta(existingPet);
      const hasMeta = existingMeta.adoptedByEmail || existingMeta.adoptedAt || existingMeta.reviewSent || existingMeta.successStory;
      if (hasMeta && !updates.description.includes(ADOPTION_META_START)) {
        updatePayload.description = packAdoptionDescription(updates.description, {
          adopted_by_email: existingMeta.adoptedByEmail,
          adopted_at: existingMeta.adoptedAt,
          review_sent: existingMeta.reviewSent,
          success_story: existingMeta.successStory,
        });
      }
    }

    // Happy-ending story (only for adopted pets), kept in the pet's meta block
    if (typeof success_story === 'string') {
      if (existingPet.status !== 'adopted') {
        return NextResponse.json({ error: 'A happy ending can only be added after the pet is adopted.' }, { status: 400 });
      }
      const m = extractAdoptionMeta(existingPet);
      const baseDesc = typeof updates.description === 'string' ? extractAdoptionMeta({ description: updates.description }).cleanDescription : m.cleanDescription;
      updatePayload.description = packAdoptionDescription(baseDesc, {
        adopted_by_email: m.adoptedByEmail,
        adopted_at: m.adoptedAt,
        review_sent: m.reviewSent,
        success_story: success_story.trim().slice(0, 600) || null,
      });
    }

    const { data: pet, error } = await supabaseAdmin
      .from('adoption_pets')
      .update(updatePayload)
      .eq('id', id)
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const petMeta = extractAdoptionMeta(pet);
    const cleanedPet = pet ? {
      ...pet,
      description: petMeta.cleanDescription,
      adopted_by_email: petMeta.adoptedByEmail,
      adopted_at: petMeta.adoptedAt,
      review_sent: petMeta.reviewSent,
    } : pet;

    return NextResponse.json({ pet: cleanedPet });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Missing pet id' }, { status: 400 });

    const isAdmin = isAuthorizedAdmin(request);
    const verifiedEmail = await getVerifiedSessionEmail(request);

    if (!isAdmin && !verifiedEmail) {
      return NextResponse.json(
        { error: 'Authentication required. Please sign in with your verified shelter account.', requires_auth: true },
        { status: 401 }
      );
    }

    if (!isAdmin) {
      const { data: targetPet, error: fetchErr } = await supabaseAdmin
        .from('adoption_pets')
        .select('id, shelter_id, shelters(id, email)')
        .eq('id', id)
        .single();

      if (fetchErr || !targetPet) {
        return NextResponse.json({ error: 'Pet listing not found.' }, { status: 404 });
      }

      const shelterEmail = (targetPet.shelters as any)?.email?.toLowerCase().trim();
      if (!shelterEmail || shelterEmail !== verifiedEmail) {
        return NextResponse.json({ error: 'Forbidden: You do not have permission to delete this pet listing.' }, { status: 403 });
      }
    }

    const { error } = await supabaseAdmin.from('adoption_pets').delete().eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
