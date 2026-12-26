import type { UnifiedMapListing } from '@/app/api/map/listings/route';

/**
 * Computes staggered golden-angle spiral coordinates when multiple listings share identical
 * shelter or neighborhood coordinates so co-located pins spread within ~0.35 miles without wrapping.
 */
export function staggerOverlappingCoordinates(items: UnifiedMapListing[]): UnifiedMapListing[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    if (item.lat === null || item.lng === null) return item;
    const key = `${item.lat.toFixed(4)},${item.lng.toFixed(4)}`;
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    if (count === 0) return item;
    // Golden-angle spiral (~137.508 deg) capped inside ~0.35 miles so 25+ pets never wrap onto pin #1
    const angle = count * 2.39996323;
    const radiusDeg = Math.min(0.005, 0.0018 * Math.sqrt(count));
    const cosLat = Math.max(0.2, Math.cos((item.lat * Math.PI) / 180));
    return {
      ...item,
      lat: Number((item.lat + radiusDeg * Math.sin(angle)).toFixed(5)),
      lng: Number((item.lng + (radiusDeg * Math.cos(angle)) / cosLat).toFixed(5)),
    };
  });
}

export interface MapSpotGroup {
  id: string;
  lat: number;
  lng: number;
  items: UnifiedMapListing[];
}

function latLngToWorldPixels(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const z = Number.isFinite(zoom) ? Math.max(1, Math.min(20, zoom)) : 10;
  const scale = 256 * Math.pow(2, z);
  const x = ((lng + 180) / 360) * scale;
  const sinLat = Math.min(0.9999, Math.max(-0.9999, Math.sin((lat * Math.PI) / 180)));
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/**
 * Groups nearby markers of the same visual pin bucket that fall within `thresholdPx` on screen
 * at the current map zoom so co-located pets/sitters render a count badge and open a multi-item
 * InfoWindow list instead of hiding behind the top pin.
 */
export function groupOverlappingMapSpots(
  items: UnifiedMapListing[],
  zoom: number,
  thresholdPx: number = 22
): MapSpotGroup[] {
  const groups: Array<MapSpotGroup & { px: number; py: number; bucket: string }> = [];
  const threshSq = thresholdPx * thresholdPx;

  for (const item of items) {
    if (item.lat === null || item.lng === null) continue;
    const { x, y } = latLngToWorldPixels(item.lat, item.lng, zoom);
    const bucket = `${item.layer}|${item.pinColor || ''}|${item.source === 'rescuegroups' ? 'rg' : 'local'}`;

    let matched: (typeof groups)[number] | undefined;
    for (const g of groups) {
      if (g.bucket !== bucket) continue;
      const dx = g.px - x;
      const dy = g.py - y;
      if (dx * dx + dy * dy <= threshSq) {
        matched = g;
        break;
      }
    }

    if (matched) {
      matched.items.push(item);
    } else {
      groups.push({
        id: `spot-${item.id}`,
        lat: item.lat,
        lng: item.lng,
        px: x,
        py: y,
        bucket,
        items: [item],
      });
    }
  }

  return groups.map(({ id, lat, lng, items: spotItems }) => ({
    id,
    lat,
    lng,
    items: spotItems,
  }));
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
