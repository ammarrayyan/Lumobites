import { formatPublicCity } from '@/lib/formatCity';

const EARTH_MI_TO_DEG_LAT = 1 / 69.0;
export const HALF_MILE_METERS = 805;
export const PRIVACY_CIRCLE_MIN_RADIUS_PX = 18;
export const PRIVACY_MAX_ZOOM = 13;

/**
 * Returns circle radius in meters so the drawn area circle never shrinks
 * smaller than `minPx` screen radius when the map is zoomed out.
 */
export function getVisiblePrivacyCircleRadiusMeters(
  lat: number,
  zoom?: number | null,
  baseMeters: number = HALF_MILE_METERS,
  minPx: number = PRIVACY_CIRCLE_MIN_RADIUS_PX
): number {
  if (typeof zoom !== 'number' || !Number.isFinite(zoom)) {
    return baseMeters;
  }
  const cosLat = Math.max(0.1, Math.cos((lat * Math.PI) / 180));
  const metersPerPixel = (156543.03392 * cosLat) / Math.pow(2, zoom);
  return Math.round(Math.max(baseMeters, minPx * metersPerPixel));
}

/**
 * Builds a round centered SVG badge (no teardrop tip) for privacy-protected
 * residential pins (sitters and lost/found pets) so nothing points to a house.
 */
export function getRoundPrivacyBadgeSvgUrl(
  fillHex: string,
  iconType: 'lost' | 'sitter',
  selected: boolean = false,
  count: number = 1
): string {
  const stroke = selected ? '#191919' : '#FFFFFF';
  const strokeW = selected ? '3' : '2.5';
  const innerIcon =
    iconType === 'lost'
      ? '<circle cx="13" cy="14" r="2.1" fill="#FFFFFF"/><circle cx="18" cy="11.5" r="2.1" fill="#FFFFFF"/><circle cx="23" cy="14" r="2.1" fill="#FFFFFF"/><path d="M13 21.5c0-2.6 2.2-4.5 5-4.5s5 1.9 5 4.5c0 1.4-1.1 2.5-2.5 2.5h-5c-1.4 0-2.5-1.1-2.5-2.5z" fill="#FFFFFF"/>'
      : '<circle cx="18" cy="13" r="3.4" fill="#FFFFFF"/><path d="M11.8 23.5c0-3 2.8-5.2 6.2-5.2s6.2 2.2 6.2 5.2" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round"/>';
  if (count > 1) {
    const size = selected ? 44 : 38;
    const label = count > 99 ? '99+' : String(count);
    const fontSize = label.length > 2 ? '7.5' : '9';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 42 42" width="${size}" height="${size}"><g transform="translate(0,4)"><circle cx="18" cy="18" r="15" fill="${fillHex}" stroke="${stroke}" stroke-width="${strokeW}"/>${innerIcon}</g><rect x="21" y="1.5" width="19.5" height="15" rx="7.5" fill="#3C2415" stroke="#FFFFFF" stroke-width="2"/><text x="30.75" y="9.2" font-family="Inter,Arial,sans-serif" font-size="${fontSize}" font-weight="800" text-anchor="middle" dominant-baseline="central" fill="#FFFFFF">${label}</text></svg>`;
    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
  }
  const size = selected ? 38 : 32;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36" width="${size}" height="${size}"><circle cx="18" cy="18" r="15" fill="${fillHex}" stroke="${stroke}" stroke-width="${strokeW}"/>${innerIcon}</svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

/**
 * Computes a deterministic integer hash from a listing identifier so
 * coarsened map coordinates remain visually stable across page loads
 * while never exposing the true street coordinates.
 */
function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Returns deterministic neighborhood-level (~0.5 mile radius) coordinates
 * from an exact lat/lng pair so residential addresses cannot be pinpointed
 * from network responses or map pins.
 */
export function coarsenCoordinates(
  id: string | number,
  lat: number | string | null | undefined,
  lng: number | string | null | undefined
): { lat: number; lng: number } | null {
  const numLat = typeof lat === 'string' ? parseFloat(lat) : lat;
  const numLng = typeof lng === 'string' ? parseFloat(lng) : lng;

  if (
    typeof numLat !== 'number' ||
    typeof numLng !== 'number' ||
    !Number.isFinite(numLat) ||
    !Number.isFinite(numLng) ||
    (numLat === 0 && numLng === 0)
  ) {
    return null;
  }

  const seed = hashString(String(id || 'lumo'));
  const angleRad = ((seed % 360) * Math.PI) / 180;
  // Offset 0.30 to 0.48 miles (~480m to ~770m) so a 0.5-mile privacy circle
  // still comfortably contains the true area without centering on the house.
  const offsetMiles = 0.3 + ((seed >>> 9) % 180) / 1000;
  const cosLat = Math.max(0.2, Math.cos((numLat * Math.PI) / 180));

  const shiftedLat = numLat + Math.sin(angleRad) * offsetMiles * EARTH_MI_TO_DEG_LAT;
  const shiftedLng = numLng + (Math.cos(angleRad) * offsetMiles * EARTH_MI_TO_DEG_LAT) / cosLat;

  // Quantize to 3 decimal places (~110m) to eliminate fine sub-block precision.
  return {
    lat: Math.round(shiftedLat * 1000) / 1000,
    lng: Math.round(shiftedLng * 1000) / 1000,
  };
}

/**
 * Strips Google Plus Codes, ZIP/postal codes, and street fragments from
 * public city labels so only neighborhood/city/region remains.
 */
export function sanitizePublicCity(rawCity?: string | null): string {
  if (!rawCity) return '';
  let cleaned = rawCity.trim();
  if (!cleaned) return '';

  // Remove Google Plus Codes like "X5HX+2P9 - " or "87G8+Q2 "
  cleaned = cleaned
    .replace(/^[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{2,4}\s*[-–,]?\s*/i, '')
    .trim();

  // Strip UK postcodes, Canadian postal codes, US ZIP+4, and numeric postal tokens
  cleaned = cleaned
    .replace(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/gi, '')
    .replace(/\b[A-Z]\d[A-Z]\s?\d[A-Z]\d\b/gi, '')
    .replace(/\b\d{5}(?:-\d{4})?\b/g, '')
    .replace(/\b\d{4,6}\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s*,\s*,+/g, ',')
    .replace(/^[,\s-]+|[,\s-]+$/g, '')
    .trim();

  const formatted = formatPublicCity(cleaned);
  return (formatted || cleaned).replace(/,\s*$/, '').trim();
}

/**
 * Rounds calculated distance so true point-to-point distance cannot be
 * used to triangulate a hidden home address.
 */
export function roundPrivacyDistanceMiles(distance: number | null): number | null {
  if (distance === null || !Number.isFinite(distance)) return null;
  const rounded = Math.round(distance * 10) / 10;
  return rounded < 0.5 ? 0.5 : rounded;
}
