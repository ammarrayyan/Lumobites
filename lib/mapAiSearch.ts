import type { NextRequest } from 'next/server';
import {
  AI_MODELS,
  FRIENDLY_SCAN_UNAVAILABLE_MESSAGE,
  callAnthropicMessages,
  extractAnthropicText,
} from '@/lib/aiModels';
import { checkAndTrackAiUsage, refundAiUsage } from '@/lib/aiLimiter';
import type { ActiveLayerFilter, UnifiedMapFiltersState } from '@/lib/unifiedMapFilters';

// Words like "this area" or "near me" are not places: the map should keep the person's current location.
const VAGUE_LOCATION =
  /^(?:(?:this|the|my|your|our|that|a|an)\s+)?(?:area|city|town|place|neighbou?rhood|location|region|vicinity|me|here|there|nearby|local|around here|close by|near me)$/i;
function cleanLocationQuery(value: string | null | undefined): string | null {
  const v = (value || '').trim().replace(/[?.!]+$/, '');
  if (!v || VAGUE_LOCATION.test(v) || /^(?:near|around|in)\s+(?:me|here)$/i.test(v)) return null;
  return v;
}

export interface SafeItemSummary {
  id: string;
  layer: string;
  title: string;
  subtitle: string;
  species?: string;
  petType?: string;
  age?: string;
  size?: string;
  sex?: string;
  city: string;
  distance: number | null;
  shelterName?: string;
  serviceTypes?: string[];
  sitterGender?: string;
  ratePerNight?: number | null;
  avgRating?: number | null;
  isIdChecked?: boolean;
}

const SPECIES_PLURAL: Record<string, string> = {
  dog: 'dogs',
  cat: 'cats',
  other: 'small pets',
};

const AGE_WORDS: Record<string, string> = {
  baby: 'baby',
  young: 'young',
  adult: 'adult',
  senior: 'senior',
};

export function buildSpecificMapSummary({
  layer,
  filterPatch,
  locationQuery,
  currentLocation,
}: {
  layer: ActiveLayerFilter;
  filterPatch: Partial<UnifiedMapFiltersState>;
  locationQuery: string | null;
  currentLocation?: string | null;
}): string {
  const loc =
    locationQuery?.trim() ||
    (currentLocation && currentLocation !== 'Not set' ? currentLocation.trim() : '');
  const whereSuffix = loc ? ` near ${loc}` : ' near you';

  if (layer === 'adopt') {
    const parts: string[] = [];
    if (filterPatch.adoptSize && filterPatch.adoptSize !== 'all') {
      parts.push(filterPatch.adoptSize);
    }
    if (filterPatch.adoptAge && filterPatch.adoptAge !== 'all') {
      parts.push(AGE_WORDS[filterPatch.adoptAge] || filterPatch.adoptAge);
    }
    if (filterPatch.adoptSex && filterPatch.adoptSex !== 'all') {
      parts.push(filterPatch.adoptSex);
    }
    const speciesWord =
      filterPatch.adoptSpecies && filterPatch.adoptSpecies !== 'all'
        ? SPECIES_PLURAL[filterPatch.adoptSpecies] || 'pets'
        : 'adoptable pets';
    parts.push(speciesWord);
    return `Showing ${parts.join(' ')}${whereSuffix}`;
  }

  if (layer === 'lost') {
    const statusWord =
      filterPatch.lostType && filterPatch.lostType !== 'all'
        ? filterPatch.lostType
        : 'lost & found';
    const speciesWord =
      filterPatch.lostSpecies && filterPatch.lostSpecies !== 'all'
        ? SPECIES_PLURAL[filterPatch.lostSpecies] || 'pets'
        : 'pets';
    return `Showing ${statusWord} ${speciesWord}${whereSuffix}`;
  }

  if (layer === 'sitter') {
    let svc = 'pet sitters';
    if (filterPatch.sitterService === 'Dog Walking') svc = 'dog walkers';
    else if (filterPatch.sitterService === 'Drop-In Visits') svc = 'drop-in pet sitters';
    else if (filterPatch.sitterService === 'Overnight Sitting') svc = 'overnight pet sitters';
    return `Showing ${svc}${whereSuffix}`;
  }

  const ageWord =
    filterPatch.adoptAge && filterPatch.adoptAge !== 'all'
      ? AGE_WORDS[filterPatch.adoptAge] || filterPatch.adoptAge
      : '';
  const sizeWord =
    filterPatch.adoptSize && filterPatch.adoptSize !== 'all' ? filterPatch.adoptSize : '';
  const sexWord =
    filterPatch.adoptSex && filterPatch.adoptSex !== 'all' ? filterPatch.adoptSex : '';

  const sp =
    filterPatch.lostSpecies && filterPatch.lostSpecies !== 'all'
      ? SPECIES_PLURAL[filterPatch.lostSpecies] || 'pets'
      : filterPatch.adoptSpecies && filterPatch.adoptSpecies !== 'all'
        ? SPECIES_PLURAL[filterPatch.adoptSpecies] || 'pets'
        : 'lost pets, sitters & rescues';

  const allParts = [sizeWord, ageWord, sexWord, sp].filter(Boolean);
  return `Showing ${allParts.join(' ')}${whereSuffix}`;
}

const SITTER_INTENT = /\b(sitter|sitters|sitting|boarding|walking|walker|walkers|drop[- ]?in|overnight|daycare|care)\b/i;
const PET_INTENT =
  /\b(cat|cats|kitten|kittens|dog|dogs|puppy|puppies|lost|missing|found|stray|adopt|adoption|senior|tabby|siamese|lab|retriever|shepherd|terrier|beagle|bulldog|poodle)\b/i;

/**
 * Keep only AI-matched listings that really fit what the person asked for.
 * - A pet query ("cat black", "calm senior cat to adopt") never keeps sitters.
 * - A sitter query ("sitter for two dogs") keeps only sitters.
 * - A cat-only or dog-only query drops pets of the other species.
 */
/** Returns 'male' or 'female' when the query asks for a sitter of one gender. */
export function wantedSitterGender(q: string): 'male' | 'female' | null {
  const s = q.toLowerCase();
  if (/\b(female|woman|women|lady|ladies|girl)\b/.test(s)) return 'female';
  if (/\b(male|man|men|guy|gentleman)\b/.test(s)) return 'male';
  return null;
}

export function filterMatchedByIntent(
  query: string,
  matchedIds: string[],
  items: SafeItemSummary[]
): string[] {
  const q = query.toLowerCase();
  const wantsSitter = SITTER_INTENT.test(q);
  const wantsPet = PET_INTENT.test(q);
  const explicitPetLayer = /\b(lost|missing|found|stray|adopt|adoption)\b/.test(q);
  const wantsCat = /\b(cat|cats|kitten|kittens|tabby|siamese|feline)\b/.test(q);
  const wantsDog = /\b(dog|dogs|puppy|puppies|lab|retriever|shepherd|terrier|beagle|hound|bulldog|poodle)\b/.test(q);
  const byId = new Map(items.map((i) => [i.id, i]));
  const wantedGender = wantedSitterGender(q);

  return matchedIds.filter((id) => {
    const item = byId.get(id);
    if (!item) return false;
    if (item.layer === 'sitter') {
      // "male sitter" / "female sitter": only show sitters who said so on their profile.
      if (wantedGender) {
        const g = String(item.sitterGender || '').toLowerCase();
        if (g !== wantedGender) return false;
      }
      return wantsSitter || !wantsPet;
    }
    if (wantsSitter && !explicitPetLayer) return false;
    const species = String(item.species || item.petType || '').toLowerCase();
    if (species) {
      if (wantsCat && !wantsDog && species.includes('dog')) return false;
      if (wantsDog && !wantsCat && species.includes('cat')) return false;
    }
    return true;
  });
}

export function heuristicParseMapQuery(
  query: string,
  currentLocation?: string | null
): {
  layer: ActiveLayerFilter;
  locationQuery: string | null;
  filterPatch: Partial<UnifiedMapFiltersState>;
  summary: string;
} {
  const q = query.toLowerCase();
  let layer: ActiveLayerFilter = 'all';
  if (/\b(lost|missing|found|stray|sighted)\b/.test(q)) {
    layer = 'lost';
  } else if (/\b(adopt|adoption|shelter|rescue|forever home)\b/.test(q)) {
    layer = 'adopt';
  } else if (/\b(sitter|sitting|boarding|walking|walker|drop[- ]?in|overnight)\b/.test(q)) {
    layer = 'sitter';
  }

  const filterPatch: Partial<UnifiedMapFiltersState> = {};
  const wantsDog = /\b(dog|dogs|puppy|puppies|lab|retriever|shepherd|terrier|beagle|hound|bulldog|poodle)\b/.test(q);
  const wantsCat = /\b(cat|cats|kitten|kittens|tabby|siamese|feline)\b/.test(q);

  if (layer === 'lost' || layer === 'all') {
    if (wantsDog && !wantsCat) filterPatch.lostSpecies = 'dog';
    if (wantsCat && !wantsDog) filterPatch.lostSpecies = 'cat';
    if (/\bfound\b/.test(q) && !/\blost\b/.test(q)) filterPatch.lostType = 'found';
    if (/\blost\b/.test(q) && !/\bfound\b/.test(q)) filterPatch.lostType = 'lost';
  }
  if (layer === 'adopt' || layer === 'all') {
    if (wantsDog && !wantsCat) filterPatch.adoptSpecies = 'dog';
    if (wantsCat && !wantsDog) filterPatch.adoptSpecies = 'cat';
    if (/\b(puppy|kitten|baby)\b/.test(q)) filterPatch.adoptAge = 'baby';
    else if (/\byoung\b/.test(q)) filterPatch.adoptAge = 'young';
    else if (/\bsenior\b/.test(q)) filterPatch.adoptAge = 'senior';
    else if (/\badult\b/.test(q)) filterPatch.adoptAge = 'adult';
    if (/\bsmall\b/.test(q)) filterPatch.adoptSize = 'small';
    else if (/\bmedium\b/.test(q)) filterPatch.adoptSize = 'medium';
    else if (/\blarge\b/.test(q)) filterPatch.adoptSize = 'large';
    if (/\bfemale\b/.test(q)) filterPatch.adoptSex = 'female';
    else if (/\bmale\b/.test(q)) filterPatch.adoptSex = 'male';
  }
  if (layer === 'sitter') {
    if (/\bwalking\b/.test(q)) filterPatch.sitterService = 'Dog Walking';
    else if (/\bdrop[- ]?in\b/.test(q)) filterPatch.sitterService = 'Drop-In Visits';
    else if (/\b(overnight|boarding)\b/.test(q)) filterPatch.sitterService = 'Overnight Sitting';
  }

  let locationQuery: string | null = null;
  const zipMatch = query.match(/\b(\d{5})\b/);
  if (zipMatch) {
    locationQuery = zipMatch[1];
  } else {
    const cityMatch = query.match(/\b(?:near|in|around)\s+([A-Za-z][A-Za-z\s.'-]{1,35}(?:,\s*[A-Za-z]{2})?)\b/i);
    if (cityMatch && cityMatch[1]) {
      locationQuery = cleanLocationQuery(cityMatch[1]);
    }
  }

  return {
    layer,
    locationQuery,
    filterPatch,
    summary: buildSpecificMapSummary({
      layer,
      filterPatch,
      locationQuery,
      currentLocation,
    }),
  };
}

export async function executeMapAiSearch({
  verifiedEmail,
  body,
  request,
  fetchImpl,
  apiKeyOverride,
  checkUsageFn = checkAndTrackAiUsage,
  refundUsageFn = refundAiUsage,
}: {
  verifiedEmail: string | null;
  body: Record<string, unknown>;
  request: NextRequest | Request;
  fetchImpl?: typeof fetch;
  apiKeyOverride?: string | null;
  checkUsageFn?: typeof checkAndTrackAiUsage;
  refundUsageFn?: typeof refundAiUsage;
}): Promise<{ status: number; payload: Record<string, unknown> }> {
  try {
    if (!verifiedEmail) {
      return {
        status: 401,
        payload: { error: 'Please sign in to use AI map search.', requireAuth: true },
      };
    }

    const rawQuery = typeof body.query === 'string' ? body.query.trim().slice(0, 400) : '';
    if (!rawQuery) {
      return { status: 400, payload: { error: 'Search query is required.' } };
    }

    const limitCheck = await checkUsageFn({
      feature: 'map_ai_search',
      userEmail: verifiedEmail,
      verifiedEmail,
      request,
    });

    if (!limitCheck.allowed) {
      return {
        status: 429,
        payload: {
          error: limitCheck.reason || 'AI search limit reached.',
          isPro: limitCheck.isPro,
          used: limitCheck.used,
          limit: limitCheck.limit,
        },
      };
    }

    const usageLogId = limitCheck.usageLogId;
    const currentLocation =
      typeof body.currentLocation === 'string' ? body.currentLocation.slice(0, 60) : 'Not set';

    const rawItems = Array.isArray(body.items) ? body.items.slice(0, 40) : [];
    const safeItems: SafeItemSummary[] = rawItems
      .filter((item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map((item: Record<string, unknown>) => ({
        id: String(item.id || ''),
        layer: String(item.layer || ''),
        title: String(item.title || '').slice(0, 80),
        subtitle: String(item.subtitle || '').slice(0, 100),
        species: typeof item.species === 'string' ? item.species : undefined,
        petType: typeof item.petType === 'string' ? item.petType : undefined,
        age: typeof item.age === 'string' ? item.age : undefined,
        size: typeof item.size === 'string' ? item.size : undefined,
        sex: typeof item.sex === 'string' ? item.sex : undefined,
        city: String(item.city || '').slice(0, 60),
        distance: typeof item.distance === 'number' ? item.distance : null,
        shelterName: typeof item.shelterName === 'string' ? item.shelterName.slice(0, 80) : undefined,
        serviceTypes: Array.isArray(item.serviceTypes) ? item.serviceTypes.map(String).slice(0, 6) : undefined,
        sitterGender: typeof item.sitterGender === 'string' ? item.sitterGender.slice(0, 20) : undefined,
        ratePerNight: typeof item.ratePerNight === 'number' ? item.ratePerNight : null,
        avgRating: typeof item.avgRating === 'number' ? item.avgRating : null,
        isIdChecked: typeof item.isIdChecked === 'boolean' ? item.isIdChecked : undefined,
      }))
      .filter((i: SafeItemSummary) => i.id.length > 0);

    const validIds = new Set(safeItems.map((i) => i.id));
    const fallback = heuristicParseMapQuery(rawQuery, currentLocation);
    const apiKey = apiKeyOverride !== undefined ? apiKeyOverride : process.env.ANTHROPIC_API_KEY;

    if (!apiKey) {
      await refundUsageFn(usageLogId);
      return {
        status: 200,
        payload: {
          layer: fallback.layer,
          locationQuery: fallback.locationQuery,
          filterPatch: fallback.filterPatch,
          matchedIds: [],
          summary: fallback.summary,
          featureUsed: 'map_ai_search',
        },
      };
    }

    const prompt = `You are a pet search filter & ranking assistant for LumoBites.
Parse the user's plain-language query into map filters and rank ONLY the real public listings provided below.
NEVER invent listings, people, or shelters. Use honest, plain language. Never claim to "find pets faster".

User query: "${rawQuery}"
Current map location label: "${currentLocation}"

Real public listings currently loaded (${safeItems.length}):
${JSON.stringify(safeItems)}

Return ONLY valid JSON with these exact keys:
{
  "layer": "all" | "lost" | "adopt" | "sitter",
  "locationQuery": string | null,
  "filterPatch": {
    "lostSpecies"?: "all" | "dog" | "cat" | "other",
    "lostType"?: "all" | "lost" | "found",
    "adoptSpecies"?: "all" | "dog" | "cat" | "other",
    "adoptAge"?: "all" | "baby" | "young" | "adult" | "senior",
    "adoptSize"?: "all" | "small" | "medium" | "large",
    "adoptSex"?: "all" | "male" | "female",
    "sitterService"?: "all" | "Pet Sitting" | "Dog Walking" | "Drop-In Visits" | "Overnight Sitting"
  },
  "matchedIds": string[],
  "summary": string // Short, specific summary (max 2 short sentences) of the active filters and location, e.g. "Showing senior cats near 40202"
}`;

    let aiRes: Response;
    try {
      aiRes = await callAnthropicMessages({
        apiKey,
        model: AI_MODELS.sonnet,
        maxTokens: 1024,
        signal: AbortSignal.timeout(15000),
        fetchImpl,
        messages: [{ role: 'user', content: prompt }],
      });
    } catch (fetchErr) {
      console.error('[Map AI Search] Anthropic fetch error:', fetchErr);
      await refundUsageFn(usageLogId);
      return {
        status: 200,
        payload: {
          layer: fallback.layer,
          locationQuery: fallback.locationQuery,
          filterPatch: fallback.filterPatch,
          matchedIds: [],
          summary: fallback.summary,
          featureUsed: 'map_ai_search',
          refunded: true,
        },
      };
    }

    if (!aiRes.ok) {
      const errBody = await aiRes.text().catch(() => '');
      console.error('[Map AI Search] Anthropic API error:', aiRes.status, errBody.slice(0, 400));
      await refundUsageFn(usageLogId);
      return {
        status: 200,
        payload: {
          layer: fallback.layer,
          locationQuery: fallback.locationQuery,
          filterPatch: fallback.filterPatch,
          matchedIds: [],
          summary: fallback.summary,
          featureUsed: 'map_ai_search',
          refunded: true,
        },
      };
    }

    const aiJson = await aiRes.json();
    let rawText = extractAnthropicText(aiJson).trim();
    const objStart = rawText.indexOf('{');
    const objEnd = rawText.lastIndexOf('}');
    if (objStart !== -1 && objEnd !== -1) {
      rawText = rawText.slice(objStart, objEnd + 1);
    }

    try {
      const parsed = JSON.parse(rawText);
      const allowedLayers = new Set<ActiveLayerFilter>(['all', 'lost', 'adopt', 'sitter']);
      const layer: ActiveLayerFilter = allowedLayers.has(parsed.layer) ? parsed.layer : fallback.layer;
      const locationQuery =
        typeof parsed.locationQuery === 'string' && cleanLocationQuery(parsed.locationQuery)
          ? cleanLocationQuery(parsed.locationQuery)!.slice(0, 60)
          : fallback.locationQuery;
      const matchedIds = filterMatchedByIntent(
        rawQuery,
        Array.isArray(parsed.matchedIds)
          ? parsed.matchedIds.map(String).filter((id: string) => validIds.has(id))
          : [],
        safeItems
      ).slice(0, 10);
      const filterPatch: Partial<UnifiedMapFiltersState> =
        parsed.filterPatch && typeof parsed.filterPatch === 'object'
          ? parsed.filterPatch
          : fallback.filterPatch;

      const specificFallbackSummary = buildSpecificMapSummary({
        layer,
        filterPatch,
        locationQuery,
        currentLocation,
      });
      const parsedSummary =
        typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 300) : '';
      const isGeneric =
        !parsedSummary ||
        /^filtered real map listings/i.test(parsedSummary) ||
        parsedSummary.length < 14;

      return {
        status: 200,
        payload: {
          layer,
          locationQuery,
          filterPatch,
          matchedIds,
          summary: isGeneric ? specificFallbackSummary : parsedSummary,
          featureUsed: 'map_ai_search',
        },
      };
    } catch {
      await refundUsageFn(usageLogId);
      return {
        status: 200,
        payload: {
          layer: fallback.layer,
          locationQuery: fallback.locationQuery,
          filterPatch: fallback.filterPatch,
          matchedIds: [],
          summary: fallback.summary,
          featureUsed: 'map_ai_search',
          refunded: true,
        },
      };
    }
  } catch (err) {
    console.error('[Map AI Search] Error:', err);
    return { status: 503, payload: { error: FRIENDLY_SCAN_UNAVAILABLE_MESSAGE } };
  }
}
