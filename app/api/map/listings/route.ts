import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { extractAdoptionMeta } from '@/lib/adoptionMetaHelper';
import {
  coarsenCoordinates,
  roundPrivacyDistanceMiles,
  sanitizePublicCity,
} from '@/lib/mapPrivacy';
import { dedupeUnifiedListings } from '@/lib/mapUtils';
import { getVerifiedSessionEmail } from '@/lib/accountAuth';

export const dynamic = 'force-dynamic';

export type MapLayerType = 'lost' | 'adopt' | 'sitter' | 'event';

export interface UnifiedMapListing {
  id: string;
  layer: MapLayerType;
  title: string;
  subtitle: string;
  species?: string;
  petType?: 'lost' | 'found';
  status: string;
  city: string;
  lat: number | null;
  lng: number | null;
  distance: number | null;
  photo: string;
  href: string;
  externalHref?: boolean;
  actionLabel: string;
  updatedAt: string | null;
  createdAt?: string | null;
  isApproximateLocation: boolean;
  // Layer-specific safe fields for UI cards & filtering (no PII/ZIP/exact home coords)
  shelterName?: string;
  shelterId?: string;
  source?: 'lumo_bites' | 'rescuegroups';
  trackerImageUrl?: string;
  age?: string;
  size?: string;
  sex?: string;
  breed?: string;
  temperament?: string;
  descriptionSummary?: string;
  traits?: string[];
  photoUrls?: string[];
  shelterPhotoUrl?: string;
  ratePerNight?: number | null;
  rateDropins?: number | null;
  rateWalking?: number | null;
  rateOvernight?: number | null;
  rateBoarding?: number | null;
  rateDaycare?: number | null;
  eventStartsAt?: string;
  eventEndsAt?: string | null;
  eventLocation?: string;
  avgRating?: number | null;
  reviewCount?: number;
  serviceTypes?: string[];
  sitterGender?: string;
  availableDays?: string[];
  blockedDates?: string[];
  isIdChecked?: boolean;
  dateLostFound?: string | null;
  bioSummary?: string;
  petTypes?: string[];
  availableTimes?: string[];
  completedBookings?: number;
  coverPhotoUrl?: string;
  coverPhotoPosition?: string;
  // Optional presentation overrides for migrated page maps
  pinColor?: string;
  badgeText?: string;
  badgeClassName?: string;
}

function parseLostPetSummary(description?: string | null): { breed: string; summary: string } {
  let raw = typeof description === 'string' ? description : '';
  // Some reports store photos as JSON first: {"photos":[...]} || real text. Keep only the real text.
  if (raw.trim().startsWith('{"photos"')) {
    const idx = raw.indexOf(' || ');
    raw = idx !== -1 ? raw.slice(idx + 4) : '';
  }
  const stripped = raw
    .replace(/\[\[VERIFIED_LOC:[^\]]*\]\]/g, '')
    .replace(/\[\[EXTRA_PHOTOS:[^\]]*\]\]/g, '')
    .replace(/\[\[DETAILS:[^\]]*\]\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const breedMatch = raw.match(/\[\[DETAILS:([^\]]+)\]\]/);
  let breed = '';
  if (breedMatch) {
    try {
      const parsed = JSON.parse(breedMatch[1]) as { breed?: string };
      if (parsed?.breed) breed = String(parsed.breed).trim();
    } catch {
      // Ignore malformed details tag
    }
  }
  return { breed, summary: stripped.slice(0, 220) };
}

const MAX_AUTO_WIDEN_MILES = 100;
const RG_CACHE_TTL_MS = 5 * 60 * 1000;
const rescueGroupsCache = new Map<string, { ts: number; items: UnifiedMapListing[] }>();

function haversineMiles(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 3958.8;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function parsePhotosFromLostPet(pet: {
  photos?: string[] | null;
  description?: string | null;
  photo_url?: string | null;
}): string {
  if (Array.isArray(pet.photos) && pet.photos.length > 0 && pet.photos[0]) {
    return pet.photos[0];
  }
  if (pet.description && typeof pet.description === 'string' && pet.description.startsWith('{"photos":')) {
    try {
      const idx = pet.description.indexOf(' || ');
      if (idx !== -1) {
        const parsed = JSON.parse(pet.description.slice(0, idx));
        if (Array.isArray(parsed.photos) && parsed.photos[0]) {
          return parsed.photos[0];
        }
      }
    } catch {
      // Ignore parse fallback failure
    }
  }
  return pet.photo_url || '';
}

function normalizeSitterRating(avg: unknown, count: unknown): number | null {
  const reviews = Number(count) || 0;
  if (reviews <= 0) return null;
  const parsed = Number(avg);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 10) / 10 : null;
}

function decodeHtml(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

function normalizeSentenceCase(text: string): string {
  if (!text) return text;
  const upperCount = (text.match(/[A-Z]/g) || []).length;
  const alphaCount = (text.match(/[a-zA-Z]/g) || []).length;
  if (alphaCount > 0 && upperCount / alphaCount > 0.8) {
    return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
  }
  return text;
}

interface RescueGroupsFilterParams {
  species?: string;
  age?: string;
  size?: string;
  sex?: string;
  breed?: string;
  temperament?: string;
  descriptionSummary?: string;
  traits?: string[];
  photoUrls?: string[];
  shelterPhotoUrl?: string;
}

interface RescueGroupsFilterItem {
  fieldName: string;
  operation: string;
  criteria: string;
}

function buildRescueGroupsAttributeFilters(filters: RescueGroupsFilterParams): RescueGroupsFilterItem[] {
  const result: RescueGroupsFilterItem[] = [];
  const age = (filters.age || 'all').toLowerCase();
  if (age && age !== 'all') {
    const ageMap: Record<string, string> = {
      puppy: 'Baby',
      baby: 'Baby',
      kitten: 'Baby',
      young: 'Young',
      adult: 'Adult',
      senior: 'Senior',
    };
    const criteriaAge = ageMap[age] || normalizeSentenceCase(age);
    result.push({ fieldName: 'animals.ageGroup', operation: 'equals', criteria: criteriaAge });
  }

  const size = (filters.size || 'all').toLowerCase();
  if (size && size !== 'all') {
    result.push({
      fieldName: 'animals.sizeGroup',
      operation: 'equals',
      criteria: normalizeSentenceCase(size),
    });
  }

  const sex = (filters.sex || 'all').toLowerCase();
  if (sex === 'male' || sex === 'female') {
    result.push({
      fieldName: 'animals.sex',
      operation: 'equals',
      criteria: normalizeSentenceCase(sex),
    });
  }

  return result;
}

async function queryRescueGroupsSpeciesBatch(args: {
  apiKey: string;
  filterRadius: { miles: number; lat?: number; lon?: number; postalcode?: string };
  limit: number;
  forcedSpecies: 'dog' | 'cat' | 'other';
  speciesFilters: RescueGroupsFilterItem[];
  attributeFilters: RescueGroupsFilterItem[];
  lat: number | null;
  lng: number | null;
}): Promise<UnifiedMapListing[]> {
  const { apiKey, filterRadius, limit, forcedSpecies, speciesFilters, attributeFilters, lat, lng } = args;
  const allFilters: RescueGroupsFilterItem[] = [
    { fieldName: 'statuses.name', operation: 'equals', criteria: 'Available' },
    ...speciesFilters,
    ...attributeFilters,
  ];
  const filterProcessing = allFilters.map((_, idx) => String(idx + 1)).join(' AND ');

  const rgUrl = `https://api.rescuegroups.org/v5/public/animals/search?limit=${limit}&sort=animals.distance`;
  const rgInit: RequestInit = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/vnd.api+json',
        Authorization: apiKey,
      },
      body: JSON.stringify({
        data: {
          filters: allFilters,
          filterProcessing,
          filterRadius,
        },
      }),
  };

  // Try twice. A failed call must NOT look like "0 pets", so throw instead of returning [].
  let res: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      res = await fetch(rgUrl, rgInit);
      if (res.ok) break;
    } catch {
      res = null;
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 400));
  }
  if (!res || !res.ok) throw new Error(`RescueGroups batch failed (${res ? res.status : 'network'})`);
  const json = await res.json();
  const animals = json.data || [];
  const included = (json.included || []) as Array<{
    type?: string;
    id?: string;
    attributes?: Record<string, unknown>;
  }>;
  const staleCutoff = new Date();
  staleCutoff.setDate(staleCutoff.getDate() - 180);

  const results: UnifiedMapListing[] = [];

  for (const animal of animals) {
    const attrs = animal.attributes || {};
    if (!attrs.updatedDate) continue;
    const updatedDate = new Date(attrs.updatedDate);
    if (Number.isNaN(updatedDate.getTime()) || updatedDate < staleCutoff) continue;

    const orgId = animal.relationships?.orgs?.data?.[0]?.id;
    const pictureId = animal.relationships?.pictures?.data?.[0]?.id;
    const speciesId = animal.relationships?.species?.data?.[0]?.id;
    const org = included.find((inc) => inc.type === 'orgs' && inc.id === orgId);
    const pic = included.find((inc) => inc.type === 'pictures' && inc.id === pictureId);
    const speciesInc = included.find((inc) => inc.type === 'species' && inc.id === speciesId);

    const rawOrgLat = org?.attributes?.lat ? Number(org.attributes.lat) : null;
    const rawOrgLng = org?.attributes?.lon ? Number(org.attributes.lon) : null;
    const rgReportedDist =
      attrs.distance !== undefined && attrs.distance !== null && Number.isFinite(Number(attrs.distance))
        ? Number(attrs.distance)
        : null;
    let dist: number | null = rgReportedDist;
    if (lat !== null && lng !== null && rawOrgLat !== null && rawOrgLng !== null) {
      dist = haversineMiles(lat, lng, rawOrgLat, rawOrgLng);
    }
    if (dist !== null && dist > MAX_AUTO_WIDEN_MILES) continue;

    const orgName = org?.attributes?.name || 'Local Rescue Partner';
    const cityRaw = [org?.attributes?.city, org?.attributes?.state].filter(Boolean).join(', ');
    const cleanCity = sanitizePublicCity(cityRaw) || 'Local Area';
    const petName = normalizeSentenceCase(attrs.name || 'Adoptable Pet');
    const finalUrl =
      attrs.animalUrl ||
      attrs.url ||
      `https://www.google.com/search?q=${encodeURIComponent(`"${attrs.name || ''}" adopt "${orgName}" ${cityRaw || cleanCity}`)}`;

    const includedSingular =
      typeof speciesInc?.attributes?.singular === 'string'
        ? speciesInc.attributes.singular.toLowerCase()
        : '';
    let species =
      forcedSpecies === 'dog' || forcedSpecies === 'cat'
        ? forcedSpecies
        : (attrs.speciesString || includedSingular || 'other').toLowerCase();
    if (forcedSpecies === 'other' && (species === 'dog' || species === 'cat')) {
      species = 'other';
    }

    const coarse = coarsenCoordinates(`rg-${animal.id}`, rawOrgLat, rawOrgLng);

    const rgBreed = decodeHtml(attrs.breedPrimary || attrs.breedString || 'Adoptable Pet');
    const rgRawDesc = typeof attrs.descriptionText === 'string'
      ? decodeHtml(attrs.descriptionText)
      : typeof attrs.descriptionHtml === 'string'
        ? decodeHtml(attrs.descriptionHtml.replace(/<[^>]+>/g, ' '))
        : '';
    const rgDescSummary = rgRawDesc.replace(/\s+/g, ' ').trim().slice(0, 260);
    const rgPhotoUrl = ((pic?.attributes as { original?: { url?: string } } | undefined)?.original?.url) || '';
    const rgPhotoUrls: string[] = [];
    const picIds: string[] = (animal.relationships?.pictures?.data || []).map((d: { id: string }) => String(d.id));
    for (const pid of picIds) {
      const inc = included.find((x) => x.type === 'pictures' && String(x.id) === pid);
      const u = (inc?.attributes as { original?: { url?: string } } | undefined)?.original?.url;
      if (typeof u === 'string' && u && !rgPhotoUrls.includes(u)) rgPhotoUrls.push(u);
      if (rgPhotoUrls.length >= 6) break;
    }
    if (rgPhotoUrl && !rgPhotoUrls.includes(rgPhotoUrl)) rgPhotoUrls.unshift(rgPhotoUrl);
    // Only show a trait when RescueGroups explicitly says yes (blank = unknown, not "no")
    const traits: string[] = [];
    if (attrs.isKidsOk === true) traits.push('Good with kids');
    if (attrs.isDogsOk === true) traits.push('Good with dogs');
    if (attrs.isCatsOk === true) traits.push('Good with cats');
    if (attrs.isHousetrained === true) traits.push('Housetrained');
    if (attrs.isAltered === true) traits.push('Spayed/neutered');
    if (attrs.isSpecialNeeds === true) traits.push('Special needs');

    results.push({
      id: `rg-${animal.id}`,
      layer: 'adopt',
      title: petName,
      subtitle: rgBreed,
      species,
      status: 'available',
      city: cleanCity,
      lat: coarse?.lat ?? null,
      lng: coarse?.lng ?? null,
      distance: roundPrivacyDistanceMiles(dist),
      photo: rgPhotoUrl,
      photoUrls: rgPhotoUrls.length ? rgPhotoUrls : rgPhotoUrl ? [rgPhotoUrl] : [],
      traits: traits.length ? traits : undefined,
      href: finalUrl,
      externalHref: true,
      actionLabel: 'Meet this pet',
      updatedAt: attrs.updatedDate,
      createdAt: attrs.createdDate || attrs.updatedDate,
      isApproximateLocation: true,
      shelterName: orgName,
      shelterId: orgId ? String(orgId) : undefined,
      source: 'rescuegroups',
      trackerImageUrl: typeof attrs.trackerimageUrl === 'string' ? attrs.trackerimageUrl : undefined,
      age: attrs.ageGroup || attrs.ageString || '',
      size: attrs.sizeGroup || '',
      sex: attrs.sex || '',
      breed: rgBreed,
      descriptionSummary: rgDescSummary || undefined,
    });
  }

  return results;
}

async function fetchRescueGroupsWithinRadius(
  lat: number | null,
  lng: number | null,
  q: string,
  radiusMiles: number,
  filters: RescueGroupsFilterParams = {}
): Promise<UnifiedMapListing[]> {
  const apiKey = process.env.RESCUEGROUPS_API_KEY;
  if (!apiKey) return [];

  let filterRadius: { miles: number; lat?: number; lon?: number; postalcode?: string } | null = null;
  const clampedRadius = Math.min(MAX_AUTO_WIDEN_MILES, Math.max(5, radiusMiles));
  const isZip = /^\d{5}$/.test(q.trim());

  if (lat !== null && lng !== null) {
    filterRadius = { miles: clampedRadius, lat, lon: lng };
  } else if (isZip) {
    filterRadius = { miles: clampedRadius, postalcode: q.trim() };
  } else {
    return [];
  }

  const normSpecies = (filters.species || 'all').toLowerCase();
  const normAge = (filters.age || 'all').toLowerCase();
  const normSize = (filters.size || 'all').toLowerCase();
  const normSex = (filters.sex || 'all').toLowerCase();

  const cacheKey = `${lat !== null ? lat.toFixed(2) : 'none'},${lng !== null ? lng.toFixed(2) : 'none'},${isZip ? q.trim() : ''},${clampedRadius},${normSpecies},${normAge},${normSize},${normSex}`;
  const cached = rescueGroupsCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < RG_CACHE_TTL_MS) {
    return cached.items;
  }

  try {
    const attributeFilters = buildRescueGroupsAttributeFilters({
      age: normAge,
      size: normSize,
      sex: normSex,
    });

    const batches: Array<{
      forcedSpecies: 'dog' | 'cat' | 'other';
      limit: number;
      speciesFilters: RescueGroupsFilterItem[];
    }> = [];

    if (normSpecies === 'dog') {
      batches.push({
        forcedSpecies: 'dog',
        limit: 120,
        speciesFilters: [{ fieldName: 'species.singular', operation: 'equals', criteria: 'Dog' }],
      });
    } else if (normSpecies === 'cat') {
      batches.push({
        forcedSpecies: 'cat',
        limit: 120,
        speciesFilters: [{ fieldName: 'species.singular', operation: 'equals', criteria: 'Cat' }],
      });
    } else if (normSpecies === 'other') {
      batches.push({
        forcedSpecies: 'other',
        limit: 40,
        speciesFilters: [
          { fieldName: 'species.singular', operation: 'notequals', criteria: 'Dog' },
          { fieldName: 'species.singular', operation: 'notequals', criteria: 'Cat' },
        ],
      });
    } else {
      // Query dogs and cats separately so dense cat shelters cannot crowd out dogs, plus a smaller "other" batch
      batches.push(
        {
          forcedSpecies: 'dog',
          limit: 120,
          speciesFilters: [{ fieldName: 'species.singular', operation: 'equals', criteria: 'Dog' }],
        },
        {
          forcedSpecies: 'cat',
          limit: 120,
          speciesFilters: [{ fieldName: 'species.singular', operation: 'equals', criteria: 'Cat' }],
        },
        {
          forcedSpecies: 'other',
          limit: 30,
          speciesFilters: [
            { fieldName: 'species.singular', operation: 'notequals', criteria: 'Dog' },
            { fieldName: 'species.singular', operation: 'notequals', criteria: 'Cat' },
          ],
        }
      );
    }

    const settled = await Promise.allSettled(
      batches.map((b) =>
        queryRescueGroupsSpeciesBatch({
          apiKey,
          filterRadius: filterRadius!,
          limit: b.limit,
          forcedSpecies: b.forcedSpecies,
          speciesFilters: b.speciesFilters,
          attributeFilters,
          lat,
          lng,
        })
      )
    );
    const batchResults = settled.map((r) => (r.status === 'fulfilled' ? r.value : []));
    const allBatchesOk = settled.every((r) => r.status === 'fulfilled');

    const results = dedupeUnifiedListings(batchResults.flat()).sort(
      (a, b) => (a.distance ?? Number.POSITIVE_INFINITY) - (b.distance ?? Number.POSITIVE_INFINITY)
    );

    // Never remember a partial or failed answer, so a hiccup can't stick for 5 minutes.
    if (!allBatchesOk) return results;

    if (rescueGroupsCache.size >= 100) {
      const oldestKey = rescueGroupsCache.keys().next().value;
      if (oldestKey) rescueGroupsCache.delete(oldestKey);
    }
    rescueGroupsCache.set(cacheKey, { ts: Date.now(), items: results });

    return results;
  } catch (err) {
    console.warn('[Map Listings API] RescueGroups fetch skipped:', err);
    return [];
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const latRaw = searchParams.get('lat');
    const lngRaw = searchParams.get('lng');
    const q = (searchParams.get('q') || '').trim();
    const requestedRadiusRaw = parseInt(searchParams.get('radius') || '25', 10);
    const requestedRadius = Number.isFinite(requestedRadiusRaw)
      ? Math.min(MAX_AUTO_WIDEN_MILES, Math.max(5, requestedRadiusRaw))
      : 25;
    const autoWiden = searchParams.get('auto_widen') !== '0';
    const includeRescueGroups = searchParams.get('include_rg') === '1';
    const includeLocalAdopt = searchParams.get('include_local_adopt') === '1';
    const includeResolved = searchParams.get('include_resolved') === '1';
    const rgFilters: RescueGroupsFilterParams = {
      species: (searchParams.get('species') || 'all').trim().toLowerCase(),
      age: (searchParams.get('age') || 'all').trim().toLowerCase(),
      size: (searchParams.get('size') || 'all').trim().toLowerCase(),
      sex: (searchParams.get('sex') || 'all').trim().toLowerCase(),
    };

    const lat = latRaw && Number.isFinite(parseFloat(latRaw)) ? parseFloat(latRaw) : null;
    const lng = lngRaw && Number.isFinite(parseFloat(lngRaw)) ? parseFloat(lngRaw) : null;
    const noLocationYet = lat === null && lng === null && !q;
    // Sitter photos are only shown to signed-in people (names stay as first name + last initial).
    const viewerSignedIn = Boolean(await getVerifiedSessionEmail(request).catch(() => null));

    // Hard rule: never use a hardcoded default city when no location is provided.
    if (noLocationYet && !includeLocalAdopt) {
      return NextResponse.json({
        requiresLocation: true,
        appliedRadius: requestedRadius,
        widenedFrom: null,
        items: [],
        counts: { lost: 0, adopt: 0, sitter: 0, total: 0 },
      });
    }

    const now = new Date();

    const lostQuery = supabaseAdmin
      .from('lost_pets')
      .select('id, pet_name, pet_type, species, photo_url, description, city, date_lost_found, created_at, status, latitude, longitude')
      .order('created_at', { ascending: false });

    const [lostRes, adoptRes, sitterRes] = await Promise.all([
      includeResolved ? lostQuery.in('status', ['active', 'resolved']) : lostQuery.neq('status', 'resolved'),
      supabaseAdmin
        .from('adoption_pets')
        .select('id, shelter_id, name, species, breed, age, size, sex, description, photo_urls, status, city, state, created_at, shelters(id, org_name, org_photo_url, city, state, lat, lng, is_paused, subscription_status, trial_end)')
        .eq('status', 'available')
        .order('created_at', { ascending: false }),
      supabaseAdmin
        .from('sitters')
        .select('id, name, photo_url, cover_photo_url, cover_photo_position, bio, city, country, lat, lng, rate_per_night, rate_dropins, rate_walking, rate_overnight, rate_boarding, rate_daycare, approval_status, availability, avg_rating, review_count, available_days, available_times, service_types, pet_types, completed_bookings, created_at, gender')
        .eq('approval_status', 'approved')
        .eq('availability', true)
        .order('created_at', { ascending: false }),
    ]);

    const allCandidates: Array<UnifiedMapListing & { _rawDist: number | null }> = [];
    const qLower = q.toLowerCase();
    const matchesText = (cityStr: string) =>
      !qLower || cityStr.toLowerCase().includes(qLower);

    // 1. Lost & Found Pets
    if (!noLocationYet) {
      for (const pet of lostRes.data || []) {
      const publicCity = sanitizePublicCity(pet.city) || 'Nearby Area';
      const rawDist =
        lat !== null && lng !== null && pet.latitude && pet.longitude
          ? haversineMiles(lat, lng, Number(pet.latitude), Number(pet.longitude))
          : null;

      if (lat === null && !matchesText(`${pet.city || ''} ${publicCity}`)) continue;
      const coarse = coarsenCoordinates(pet.id, pet.latitude, pet.longitude);
      const lostDetails = parseLostPetSummary(pet.description);

      allCandidates.push({
        id: `lost-${pet.id}`,
        layer: 'lost',
        title: pet.pet_name || `${pet.pet_type === 'found' ? 'Found' : 'Lost'} ${pet.species || 'Pet'}`,
        subtitle: `${pet.pet_type === 'found' ? 'Found' : 'Lost'} ${pet.species || 'pet'} • ${publicCity}`,
        species: (pet.species || 'other').toLowerCase(),
        petType: pet.pet_type === 'found' ? 'found' : 'lost',
        status: pet.status || 'active',
        city: publicCity,
        lat: coarse?.lat ?? null,
        lng: coarse?.lng ?? null,
        distance: roundPrivacyDistanceMiles(rawDist),
        _rawDist: rawDist,
        photo: parsePhotosFromLostPet(pet),
        photoUrls: (() => {
          const out: string[] = [];
          if (typeof pet.description === 'string' && pet.description.startsWith('{"photos":')) {
            try {
              const idx = pet.description.indexOf(' || ');
              const parsed = JSON.parse(idx !== -1 ? pet.description.slice(0, idx) : pet.description);
              if (Array.isArray(parsed.photos)) out.push(...parsed.photos.filter((u: unknown): u is string => typeof u === 'string' && !!u));
            } catch {
              // ignore
            }
          }
          return Array.from(new Set(out));
        })(),
        href: `/lost-pets/${pet.id}`,
        actionLabel: 'I saw this pet',
        updatedAt: pet.date_lost_found || pet.created_at || null,
        createdAt: pet.created_at || null,
        dateLostFound: pet.date_lost_found || pet.created_at || null,
        breed: lostDetails.breed || undefined,
        descriptionSummary: lostDetails.summary || undefined,
        isApproximateLocation: true,
      });
    }
    }

    // 2a. Local Shelter Adoption Pets (use shelter coords + created_at fallback until updated_at SQL runs)
    for (const pet of adoptRes.data || []) {
      const s = (pet as {
        shelters?: {
          is_paused?: boolean | null;
          subscription_status?: string | null;
          trial_end?: string | null;
          lat?: number | string | null;
          lng?: number | string | null;
          city?: string | null;
          state?: string | null;
          org_name?: string | null;
          org_photo_url?: string | null;
        } | null;
      }).shelters;
      if (s) {
        if (s.is_paused === true) continue;
        if (s.subscription_status === 'canceled') continue;
        if (s.subscription_status !== 'active' && s.trial_end && new Date(s.trial_end) < now) continue;
      }

      const rawLat = s?.lat ? Number(s.lat) : null;
      const rawLng = s?.lng ? Number(s.lng) : null;
      const rawDist =
        lat !== null && lng !== null && rawLat !== null && rawLng !== null
          ? haversineMiles(lat, lng, rawLat, rawLng)
          : null;
      const rawCity = pet.city ? `${pet.city}${pet.state ? `, ${pet.state}` : ''}` : `${s?.city || ''}${s?.state ? `, ${s.state}` : ''}`;
      const publicCity = sanitizePublicCity(rawCity) || 'Local Shelter';

      if (lat === null && !noLocationYet && !matchesText(`${rawCity} ${publicCity} ${s?.org_name || ''}`)) continue;

      const coarse = coarsenCoordinates(`adopt-${pet.id}`, rawLat, rawLng);
      const freshnessTs = (pet as { updated_at?: string | null }).updated_at || pet.created_at || null;
      const meta = extractAdoptionMeta({ description: pet.description });
      const cleanDesc = (meta.cleanDescription || '').replace(/\s+/g, ' ').trim().slice(0, 260);
      const photoList = Array.isArray(pet.photo_urls)
        ? pet.photo_urls.filter((u): u is string => typeof u === 'string' && u.trim() !== '')
        : [];

      allCandidates.push({
        id: `adopt-${pet.id}`,
        layer: 'adopt',
        title: pet.name || 'Adoptable Pet',
        subtitle: `${pet.breed || pet.species || 'Pet'} • ${s?.org_name || 'Local Rescue'}`,
        species: (pet.species || 'other').toLowerCase(),
        status: pet.status || 'available',
        city: publicCity,
        lat: coarse?.lat ?? null,
        lng: coarse?.lng ?? null,
        distance: roundPrivacyDistanceMiles(rawDist),
        _rawDist: rawDist,
        photo: photoList[0] || '',
        photoUrls: photoList,
        href: `/adoption/messages/${pet.id}`,
        actionLabel: 'Meet this pet',
        updatedAt: freshnessTs,
        createdAt: pet.created_at || null,
        isApproximateLocation: true,
        shelterName: s?.org_name || 'Local Rescue',
        shelterId: pet.shelter_id ? String(pet.shelter_id) : undefined,
        shelterPhotoUrl: s?.org_photo_url || undefined,
        source: 'lumo_bites',
        age: pet.age || '',
        size: pet.size || '',
        sex: pet.sex || '',
        breed: pet.breed || '',
        temperament: '',
        descriptionSummary: cleanDesc || undefined,
      });
    }

    // 2b. Partner events (from shelters' own calendars). Quietly skipped if the events table isn't set up yet.
    try {
      const { data: evRows, error: evErr } = await supabaseAdmin
        .from('partner_events')
        .select('id, shelter_id, title, description, location_text, url, starts_at, ends_at')
        .gte('starts_at', new Date(now.getTime() - 3 * 3600000).toISOString())
        .order('starts_at', { ascending: true })
        .limit(300);
      if (!evErr && evRows && evRows.length > 0 && !noLocationYet) {
        const shelterIds = Array.from(new Set(evRows.map((e) => e.shelter_id)));
        const { data: evShelters } = await supabaseAdmin
          .from('shelters')
          .select('id, org_name, org_photo_url, city, state, lat, lng, is_paused, subscription_status, trial_end')
          .in('id', shelterIds);
        const shelterById = new Map((evShelters || []).map((sh) => [sh.id, sh]));
        for (const e of evRows) {
          const sh = shelterById.get(e.shelter_id);
          if (!sh || sh.is_paused === true || sh.subscription_status === 'canceled') continue;
          if (sh.subscription_status !== 'active' && sh.trial_end && new Date(sh.trial_end) < now) continue;
          const eLat = sh.lat ? Number(sh.lat) : null;
          const eLng = sh.lng ? Number(sh.lng) : null;
          const rawDist =
            lat !== null && lng !== null && eLat !== null && eLng !== null
              ? haversineMiles(lat, lng, eLat, eLng)
              : null;
          const evCity = [sh.city, sh.state].filter(Boolean).join(', ');
          if (lat === null && !matchesText(evCity)) continue;
          const link = typeof e.url === 'string' && /^https?:\/\//i.test(e.url) ? e.url : '';
          allCandidates.push({
            id: `event-${e.id}`,
            layer: 'event',
            title: e.title,
            subtitle: `Hosted by ${sh.org_name || 'a Partner Shelter'}`,
            status: 'upcoming',
            city: evCity || 'Nearby Area',
            lat: eLat,
            lng: eLng,
            distance: rawDist !== null ? Math.round(rawDist * 10) / 10 : null,
            _rawDist: rawDist,
            photo: sh.org_photo_url || '',
            href: link || '/adoption',
            externalHref: Boolean(link),
            actionLabel: link ? 'Event details' : 'See Partner Shelter',
            updatedAt: e.starts_at,
            isApproximateLocation: false,
            shelterName: sh.org_name || undefined,
            shelterId: sh.id,
            eventStartsAt: e.starts_at,
            eventEndsAt: e.ends_at,
            eventLocation: e.location_text || '',
            descriptionSummary: e.description || undefined,
          });
        }
      }
    } catch {
      // events are optional
    }

    // 3. Pet Sitters (coarsened ~0.5 mile zone, honest "ID-checked" wording, zero PII)
    if (!noLocationYet) {
      for (const sitter of sitterRes.data || []) {
      const publicCity = sanitizePublicCity(sitter.city) || 'Local Area';
      const rawDist =
        lat !== null && lng !== null && sitter.lat && sitter.lng
          ? haversineMiles(lat, lng, Number(sitter.lat), Number(sitter.lng))
          : null;

      if (lat === null && !matchesText(`${sitter.city || ''} ${publicCity}`)) continue;
      const coarse = coarsenCoordinates(sitter.id, sitter.lat, sitter.lng);

      // Show only first name + last initial cleanly for public map preview
      const nameParts = String(sitter.name || 'Pet Sitter').trim().split(/\s+/);
      const safeName =
        nameParts.length > 1
          ? `${nameParts[0]} ${nameParts[nameParts.length - 1].charAt(0)}.`
          : nameParts[0] || 'Pet Sitter';

      allCandidates.push({
        id: `sitter-${sitter.id}`,
        layer: 'sitter',
        title: safeName,
        subtitle: `ID-checked Sitter • ${publicCity}`,
        species: Array.isArray(sitter.pet_types) ? sitter.pet_types.join(',') : sitter.pet_types || 'all',
        status: 'available',
        city: publicCity,
        lat: coarse?.lat ?? null,
        lng: coarse?.lng ?? null,
        distance: roundPrivacyDistanceMiles(rawDist),
        _rawDist: rawDist,
        photo: viewerSignedIn ? sitter.photo_url || '' : '',
        href: `/petsitting?sitter=${sitter.id}`,
        actionLabel: 'Request sitter',
        updatedAt: sitter.created_at || null,
        createdAt: sitter.created_at || null,
        isApproximateLocation: true,
        isIdChecked: true,
        ratePerNight: sitter.rate_per_night ? Number(sitter.rate_per_night) : null,
        rateDropins: sitter.rate_dropins ? Number(sitter.rate_dropins) : null,
        rateWalking: sitter.rate_walking ? Number(sitter.rate_walking) : null,
        rateOvernight: sitter.rate_overnight ? Number(sitter.rate_overnight) : null,
        rateBoarding: sitter.rate_boarding ? Number(sitter.rate_boarding) : null,
        rateDaycare: sitter.rate_daycare ? Number(sitter.rate_daycare) : null,
        avgRating: normalizeSitterRating(sitter.avg_rating, sitter.review_count),
        reviewCount: Number(sitter.review_count) || 0,
        serviceTypes: Array.isArray(sitter.service_types) ? sitter.service_types : [],
        sitterGender: typeof (sitter as { gender?: unknown }).gender === 'string' ? String((sitter as { gender?: string }).gender).toLowerCase() : undefined,
        availableDays: Array.isArray(sitter.available_days) ? sitter.available_days : [],
        availableTimes: Array.isArray((sitter as { available_times?: unknown }).available_times)
          ? ((sitter as { available_times?: unknown[] }).available_times as string[])
          : [],
        blockedDates: Array.isArray((sitter as { blocked_dates?: unknown }).blocked_dates)
          ? ((sitter as { blocked_dates?: unknown[] }).blocked_dates as string[])
          : [],
        petTypes: Array.isArray(sitter.pet_types)
          ? sitter.pet_types
          : typeof sitter.pet_types === 'string' && sitter.pet_types
          ? sitter.pet_types.split(',').map((t) => t.trim()).filter(Boolean)
          : [],
        completedBookings: Number((sitter as { completed_bookings?: unknown }).completed_bookings) || 0,
        bioSummary: typeof (sitter as { bio?: unknown }).bio === 'string'
          ? String((sitter as { bio?: string }).bio).replace(/\s+/g, ' ').trim().slice(0, 220)
          : undefined,
        coverPhotoUrl: typeof (sitter as { cover_photo_url?: unknown }).cover_photo_url === 'string'
          ? (sitter as { cover_photo_url?: string }).cover_photo_url
          : undefined,
        coverPhotoPosition: typeof (sitter as { cover_photo_position?: unknown }).cover_photo_position === 'string'
          ? (sitter as { cover_photo_position?: string }).cover_photo_position
          : undefined,
      });
    }
    }

    // Determine radius steps cleanly (stops strictly at 100 miles, never shows farther pins)
    const radiusSteps = autoWiden
      ? Array.from(new Set([requestedRadius, 50, MAX_AUTO_WIDEN_MILES].filter((r) => r >= requestedRadius && r <= MAX_AUTO_WIDEN_MILES)))
      : [requestedRadius];

    let appliedRadius = requestedRadius;
    let widenedFrom: number | null = null;
    let filteredItems: UnifiedMapListing[] = [];

    if (lat !== null && lng !== null) {
      // Only query external RescueGroups API when the Adopt layer requests it
      const rgPets = includeRescueGroups
        ? await fetchRescueGroupsWithinRadius(
            lat,
            lng,
            q,
            autoWiden ? MAX_AUTO_WIDEN_MILES : requestedRadius,
            rgFilters
          )
        : [];
      const rgCandidates = rgPets.map((item) => ({
        ...item,
        _rawDist: item.distance,
      }));
      const combined = [...allCandidates, ...rgCandidates];

      const hasMatchingAdoptForWiden = (item: UnifiedMapListing) => {
        if (item.layer !== 'adopt') return false;
        if (rgFilters.species && rgFilters.species !== 'all') {
          const sp = (item.species || 'other').toLowerCase();
          if (rgFilters.species === 'other') {
            if (sp === 'dog' || sp === 'cat') return false;
          } else if (!sp.includes(rgFilters.species)) {
            return false;
          }
        }
        return true;
      };

      for (let i = 0; i < radiusSteps.length; i += 1) {
        const step = radiusSteps[i];
        const withinStep = combined
          .filter((item) => item._rawDist !== null && item._rawDist <= step)
          .sort((a, b) => (a._rawDist || 0) - (b._rawDist || 0));

        appliedRadius = step;
        if (i > 0) widenedFrom = requestedRadius;
        filteredItems = dedupeUnifiedListings(
          withinStep.map((item) => {
            const copy = { ...item };
            delete (copy as { _rawDist?: number | null })._rawDist;
            return copy;
          })
        );
        const foundMatch = includeRescueGroups
          ? filteredItems.some(hasMatchingAdoptForWiden)
          : filteredItems.length > 0;
        if (foundMatch) break;
      }
    } else {
      // Text city/ZIP fallback when coordinates aren't available: fetch ZIP RescueGroups only when Adopt layer requests it
      const rgPets = includeRescueGroups && !noLocationYet
        ? await fetchRescueGroupsWithinRadius(null, null, q, requestedRadius, rgFilters)
        : [];
      filteredItems = dedupeUnifiedListings([
        ...allCandidates.map((item) => {
          const copy = { ...item };
          delete (copy as { _rawDist?: number | null })._rawDist;
          return copy;
        }),
        ...rgPets,
      ]);
    }

    const counts = {
      lost: filteredItems.filter((i) => i.layer === 'lost').length,
      adopt: filteredItems.filter((i) => i.layer === 'adopt').length,
      sitter: filteredItems.filter((i) => i.layer === 'sitter').length,
      event: filteredItems.filter((i) => i.layer === 'event').length,
      total: filteredItems.length,
    };

    return NextResponse.json({
      requiresLocation: noLocationYet,
      appliedRadius,
      widenedFrom,
      maxRadiusCap: MAX_AUTO_WIDEN_MILES,
      rescueGroupsLoaded: includeRescueGroups && !noLocationYet,
      items: filteredItems,
      counts,
    });
  } catch (err: unknown) {
    console.error('[Map Listings GET] Error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
