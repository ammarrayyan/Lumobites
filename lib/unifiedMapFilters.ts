import type { UnifiedMapListing } from '@/app/api/map/listings/route';

export interface UnifiedMapFiltersState {
  distanceMiles: number; // max 100
  // Lost & Found filters
  lostSpecies: 'all' | 'dog' | 'cat' | 'other';
  lostType: 'all' | 'lost' | 'found';
  lostDateRange: 'any' | '24h' | '7d' | '30d';
  showResolved: boolean;
  // Adoption filters
  adoptSpecies: 'all' | 'dog' | 'cat' | 'other';
  adoptAge: 'all' | 'puppy' | 'young' | 'adult' | 'senior';
  adoptSize: 'all' | 'small' | 'medium' | 'large';
  adoptSex: 'all' | 'male' | 'female';
  adoptShelter: string; // 'all' or shelter name
  // Pet Sitter filters
  sitterService: string; // 'all' or service name
  sitterMaxPrice: number | null; // null = any
  sitterMinRating: number | null; // null = any
  sitterPetType: 'all' | 'dog' | 'cat';
  sitterTimeSlot: 'all' | 'morning' | 'afternoon' | 'evening';
  sitterStartDate: string; // YYYY-MM-DD or ''
  sitterEndDate: string; // YYYY-MM-DD or ''
}

export const INITIAL_UNIFIED_MAP_FILTERS: UnifiedMapFiltersState = {
  distanceMiles: 25,
  lostSpecies: 'all',
  lostType: 'all',
  lostDateRange: 'any',
  showResolved: false,
  adoptSpecies: 'all',
  adoptAge: 'all',
  adoptSize: 'all',
  adoptSex: 'all',
  adoptShelter: 'all',
  sitterService: 'all',
  sitterMaxPrice: null,
  sitterMinRating: null,
  sitterPetType: 'all',
  sitterTimeSlot: 'all',
  sitterStartDate: '',
  sitterEndDate: '',
};

export const DISTANCE_FILTER_OPTIONS = [
  { value: 10, label: 'Within 10 miles' },
  { value: 25, label: 'Within 25 miles' },
  { value: 50, label: 'Within 50 miles' },
  { value: 100, label: 'Within 100 miles' },
] as const;

export const SITTER_SERVICE_OPTIONS = [
  { value: 'all', label: 'Any Service' },
  { value: 'Home visits', label: 'Home visits' },
  { value: 'Overnight stays', label: 'Overnight stays' },
  { value: 'Dog walking', label: 'Dog walking' },
  { value: "Sitter's home boarding", label: "Sitter's home boarding" },
] as const;

function getSitterEffectiveRate(item: UnifiedMapListing, service: string): number | null {
  if (service === 'Home visits' && item.rateDropins != null) return item.rateDropins;
  if (service === 'Dog walking' && item.rateWalking != null) return item.rateWalking;
  if (service === 'Overnight stays' && item.rateOvernight != null) return item.rateOvernight;
  if (service === "Sitter's home boarding" && item.rateBoarding != null) return item.rateBoarding;
  return item.ratePerNight ?? null;
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function sitterMatchesDateRange(
  item: UnifiedMapListing,
  startDateStr: string,
  endDateStr: string
): boolean {
  if (!startDateStr && !endDateStr) return true;
  const start = new Date(`${startDateStr || endDateStr}T00:00:00`);
  const end = new Date(`${endDateStr || startDateStr}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return true;
  const from = start <= end ? start : end;
  const to = start <= end ? end : start;

  const blocked = new Set((item.blockedDates || []).map((d) => d.slice(0, 10)));
  const availableDays = Array.isArray(item.availableDays) ? item.availableDays : [];

  const cur = new Date(from);
  let daysChecked = 0;
  while (cur <= to && daysChecked < 60) {
    const iso = cur.toISOString().slice(0, 10);
    if (blocked.has(iso)) return false;
    if (availableDays.length > 0) {
      const dayName = WEEKDAY_NAMES[cur.getDay()];
      if (!availableDays.some((d) => d.toLowerCase() === dayName.toLowerCase())) {
        return false;
      }
    }
    cur.setDate(cur.getDate() + 1);
    daysChecked += 1;
  }
  return true;
}

export function filterUnifiedMapItem(
  item: UnifiedMapListing,
  filters: UnifiedMapFiltersState,
  enforceDistanceCap = true
): boolean {
  // Always cap distance strictly at <= 100 miles when known
  if (enforceDistanceCap && item.distance !== null) {
    const cap = Math.min(100, filters.distanceMiles);
    if (item.distance > cap) return false;
  }

  if (item.layer === 'lost') {
    if (item.status === 'resolved' && !filters.showResolved) return false;
    if (filters.lostType !== 'all' && item.petType !== filters.lostType) return false;
    if (filters.lostSpecies !== 'all') {
      const sp = (item.species || 'other').toLowerCase();
      if (filters.lostSpecies === 'other') {
        if (sp === 'dog' || sp === 'cat') return false;
      } else if (!sp.includes(filters.lostSpecies)) {
        return false;
      }
    }
    if (filters.lostDateRange !== 'any') {
      const rawDate = item.dateLostFound || item.createdAt || item.updatedAt;
      if (rawDate) {
        const ts = new Date(rawDate).getTime();
        if (!Number.isNaN(ts)) {
          const days = filters.lostDateRange === '24h' ? 1 : filters.lostDateRange === '7d' ? 7 : 30;
          const cutoff = Date.now() - days * 86400 * 1000;
          if (ts < cutoff) return false;
        }
      }
    }
    return true;
  }

  if (item.layer === 'adopt') {
    if (filters.adoptSpecies !== 'all') {
      const sp = (item.species || 'other').toLowerCase();
      if (filters.adoptSpecies === 'other') {
        if (sp === 'dog' || sp === 'cat') return false;
      } else if (!sp.includes(filters.adoptSpecies)) {
        return false;
      }
    }
    if (filters.adoptAge !== 'all') {
      const age = (item.age || '').toLowerCase();
      if (filters.adoptAge === 'puppy') {
        if (!age.includes('puppy') && !age.includes('kitten') && !age.includes('baby')) return false;
      } else if (!age.includes(filters.adoptAge)) {
        return false;
      }
    }
    if (filters.adoptSize !== 'all') {
      const size = (item.size || '').toLowerCase();
      if (!size.includes(filters.adoptSize)) return false;
    }
    if (filters.adoptSex !== 'all') {
      const sex = (item.sex || '').toLowerCase();
      if (sex !== filters.adoptSex) return false;
    }
    if (filters.adoptShelter !== 'all' && item.shelterName !== filters.adoptShelter) {
      return false;
    }
    return true;
  }

  if (item.layer === 'sitter') {
    if (filters.sitterService !== 'all') {
      const services = item.serviceTypes || [];
      if (!services.some((s) => s.toLowerCase() === filters.sitterService.toLowerCase())) {
        return false;
      }
    }
    if (filters.sitterMaxPrice !== null) {
      const rate = getSitterEffectiveRate(item, filters.sitterService);
      if (rate !== null && rate > filters.sitterMaxPrice) return false;
    }
    if (filters.sitterMinRating !== null) {
      if (item.avgRating === null || item.avgRating === undefined || item.avgRating < filters.sitterMinRating) {
        return false;
      }
    }
    if (filters.sitterPetType !== 'all') {
      // Sitters take dogs, cats or both. Unknown/empty = don't hide.
      const types = (item.petTypes || []).map((t) => String(t).toLowerCase());
      if (types.length > 0 && !types.includes('both') && !types.some((t) => t.startsWith(filters.sitterPetType))) {
        return false;
      }
    }
    if (filters.sitterTimeSlot !== 'all') {
      const times = (item.availableTimes || []).map((t) => String(t).toLowerCase());
      if (times.length > 0 && !times.some((t) => t.startsWith(filters.sitterTimeSlot))) {
        return false;
      }
    }
    if (!sitterMatchesDateRange(item, filters.sitterStartDate, filters.sitterEndDate)) {
      return false;
    }
    return true;
  }

  return true;
}
