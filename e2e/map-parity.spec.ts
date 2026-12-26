import { test, expect } from '@playwright/test';
import {
  applyRadialSearchFallback,
  resolveMissingCityCoordinates,
  staggerOverlappingCoordinates,
} from '../lib/mapUtils';
import type { UnifiedMapListing } from '../app/api/map/listings/route';

function makeBaseItem(overrides: Partial<UnifiedMapListing>): UnifiedMapListing {
  return {
    id: 'item-1',
    layer: 'adopt',
    title: 'Sunny',
    subtitle: 'Golden Mix',
    status: 'available',
    city: 'Louisville, KY',
    lat: null,
    lng: null,
    distance: null,
    photo: '',
    href: '/adoption',
    actionLabel: 'Meet this pet',
    updatedAt: '2026-12-20T12:00:00.000Z',
    isApproximateLocation: false,
    ...overrides,
  };
}

test.describe('Part 1 Map Consolidation: Shared Canvas & Feature Parity', () => {
  test('shared canvas helpers stagger identical shelter pins, apply radial fallback, and geocode city-only pets with cache', async () => {
    // 1. Overlapping shelter coordinates get distinct coordinates on pin #2+ while preserving pin #1
    const stacked = staggerOverlappingCoordinates([
      makeBaseItem({ id: 'a', lat: 38.25, lng: -85.75 }),
      makeBaseItem({ id: 'b', lat: 38.25, lng: -85.75 }),
    ]);
    expect(stacked[0].lat).toBe(38.25);
    expect(stacked[0].lng).toBe(-85.75);
    expect(stacked[1].lat).not.toBe(38.25);

    // 2. Radial fallback places sitters missing lat/lng around searchCoords
    const radial = applyRadialSearchFallback(
      [
        makeBaseItem({ id: 's1', layer: 'sitter', lat: null, lng: null }),
        makeBaseItem({ id: 's2', layer: 'sitter', lat: 38.1, lng: -85.1 }),
      ],
      { lat: 38.2527, lng: -85.7585 }
    );
    expect(radial[0].lat).not.toBeNull();
    expect(radial[0].lng).not.toBeNull();
    expect(radial[1].lat).toBe(38.1);

    // 3. City-only pets geocode once per unique city and receive coordinates
    let fetchCount = 0;
    const mockFetch = (async () => {
      fetchCount += 1;
      return {
        ok: true,
        json: async () => ({ lat: 38.2527, lng: -85.7585 }),
      } as Response;
    }) as unknown as typeof fetch;

    const geocoded = await resolveMissingCityCoordinates(
      [
        makeBaseItem({ id: 'c1', city: 'Louisville, KY', lat: null, lng: null }),
        makeBaseItem({ id: 'c2', city: 'Louisville, KY', lat: null, lng: null }),
      ],
      undefined,
      mockFetch
    );
    expect(fetchCount).toBe(1);
    expect(geocoded[0].lat).not.toBeNull();
    expect(geocoded[1].lat).not.toBeNull();
    expect(geocoded[0].lat).not.toBe(geocoded[1].lat);
  });
});
