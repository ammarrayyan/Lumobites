import type { UnifiedMapListing } from '@/app/api/map/listings/route';

/**
 * Computes staggered coordinates when multiple listings share identical shelter or city coordinates
 * so pins remain individually clickable instead of stacking on a single point.
 */
export function staggerOverlappingCoordinates(items: UnifiedMapListing[]): UnifiedMapListing[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    if (item.lat === null || item.lng === null) return item;
    const key = `${item.lat.toFixed(4)},${item.lng.toFixed(4)}`;
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    if (count === 0) return item;
    const offsetLat = (count % 5) * 0.0008 - 0.0016;
    const offsetLng = Math.floor((count % 25) / 5) * 0.0008 - 0.0016;
    return {
      ...item,
      lat: item.lat + offsetLat,
      lng: item.lng + offsetLng,
    };
  });
}

/**
 * Places listings lacking coordinates onto deterministic radial offsets around searchCoords
 * when `fallbackRadialSearchCoords` is active (matching legacy SitterMap fallback).
 */
export function applyRadialSearchFallback(
  items: UnifiedMapListing[],
  searchCoords: { lat: number; lng: number } | null
): UnifiedMapListing[] {
  if (!searchCoords) return items;
  return items.map((item, index) => {
    if (item.lat !== null && item.lng !== null) return item;
    const angle = (index * 137.5) * (Math.PI / 180);
    const radius = 0.012 + (index % 5) * 0.008;
    return {
      ...item,
      lat: searchCoords.lat + radius * Math.cos(angle),
      lng: searchCoords.lng + radius * Math.sin(angle),
    };
  });
}

/**
 * Geocodes listings missing explicit coordinates by their city string (or citySearchFallback),
 * matching legacy AdoptionPetsMap city-only geocoding behavior.
 */
export async function resolveMissingCityCoordinates(
  items: UnifiedMapListing[],
  citySearchFallback?: string,
  fetchFn: typeof fetch = fetch
): Promise<UnifiedMapListing[]> {
  const cityPromiseCache: Record<string, Promise<{ lat: number; lng: number } | null>> = {};
  const cityCounts: Record<string, number> = {};

  const getCityCoords = (city: string) => {
    if (!cityPromiseCache[city]) {
      cityPromiseCache[city] = (async () => {
        try {
          const res = await fetchFn(
            `/api/petsitting/geocode?address=${encodeURIComponent(city)}`
          );
          if (res.ok) {
            const data = await res.json();
            if (typeof data.lat === 'number' && typeof data.lng === 'number') {
              return { lat: data.lat, lng: data.lng };
            }
          }
        } catch {
          // Fall back below if geocode request fails
        }
        return null;
      })();
    }
    return cityPromiseCache[city];
  };

  const resolved = await Promise.all(
    items.map(async (item, index) => {
      if (item.lat !== null && item.lng !== null) return item;

      const rawCity = item.city || citySearchFallback;
      const city =
        typeof rawCity === 'string' && rawCity.trim() ? rawCity.trim() : 'New York, NY';

      const coords = await getCityCoords(city);

      if (coords) {
        const occ = cityCounts[city] ?? 0;
        cityCounts[city] = occ + 1;
        const offsetLat = (occ % 5) * 0.008 - 0.016;
        const offsetLng = Math.floor(occ / 5) * 0.008 - 0.016;
        return {
          ...item,
          lat: coords.lat + offsetLat,
          lng: coords.lng + offsetLng,
        };
      }

      // Deterministic US-center offset fallback when geocode is unavailable
      return {
        ...item,
        lat: 39.8283 + (index % 5) * 0.05,
        lng: -98.5795 + Math.floor(index / 5) * 0.05,
      };
    })
  );

  return staggerOverlappingCoordinates(resolved);
}
