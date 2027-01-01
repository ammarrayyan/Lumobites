'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { APIProvider, ColorScheme, Map, Marker, useMap } from '@vis.gl/react-google-maps';
import { ExternalLink, ArrowRight, X, PawPrint } from 'lucide-react';
import {
  HALF_MILE_METERS,
  PRIVACY_MAX_ZOOM,
  getRoundPrivacyBadgeSvgUrl,
  getVisiblePrivacyCircleRadiusMeters,
} from '@/lib/mapPrivacy';
import {
  applyRadialSearchFallback,
  groupOverlappingMapSpots,
  resolveMissingCityCoordinates,
  staggerOverlappingCoordinates,
  type MapSpotGroup,
} from '@/lib/mapUtils';
import type { UnifiedMapListing } from '@/app/api/map/listings/route';
import { UNIFIED_MAP_COLORS, type MapLegendItem } from '@/lib/unifiedMapStyle';
import { formatEventWhen } from '@/lib/eventFormat';
import UnifiedMapLegendChips from '@/components/UnifiedMapLegendChips';
import AdoptionApplyForm from '@/components/AdoptionApplyForm';
import { getSignedInUserEmail } from '@/lib/authHelper';
import PetDetailsSheet from '@/components/PetDetailsSheet';

export type { MapLegendItem };

interface UnifiedPetMapCanvasProps {
  items: UnifiedMapListing[];
  searchCoords: { lat: number; lng: number } | null;
  searchRadiusMiles: number;
  selectedItem: UnifiedMapListing | null;
  highlightedId: string | null;
  matchedIds?: string[];
  onSelectItem: (item: UnifiedMapListing | null) => void;
  onActionItem?: (item: UnifiedMapListing) => void;
  onGoogleGeocodeReady?: (geocodeFn: (query: string) => Promise<{ lat: number; lng: number; label: string } | null>) => void;
  compactMobile?: boolean;
  privacyMode?: 'public' | 'admin';
  showPrivacyCircles?: boolean;
  showAdoptPrivacyCircles?: boolean;
  geocodeMissingCities?: boolean;
  citySearchFallback?: string;
  staggerOverlappingCoords?: boolean;
  fallbackRadialSearchCoords?: boolean;
  legendItems?: MapLegendItem[];
}

const US_CENTER = { lat: 39.8283, lng: -98.5795 };

function getPinColor(
  layer: UnifiedMapListing['layer'],
  overrideColor?: string,
  source?: UnifiedMapListing['source']
): string {
  if (overrideColor) return overrideColor;
  if (layer === 'lost') return UNIFIED_MAP_COLORS.lost;
  if (layer === 'adopt') {
    return source === 'rescuegroups'
      ? UNIFIED_MAP_COLORS.adoptRescueGroups
      : UNIFIED_MAP_COLORS.adoptLocal;
  }
  if (layer === 'event') return UNIFIED_MAP_COLORS.event;
  return UNIFIED_MAP_COLORS.sitter;
}

export function getMarkerSvgUrl(
  item: UnifiedMapListing,
  selected: boolean,
  privacyMode: 'public' | 'admin',
  count: number = 1
): string {
  const fill = getPinColor(item.layer, item.pinColor, item.source);
  if (privacyMode === 'public' && (item.layer === 'lost' || item.layer === 'sitter')) {
    return getRoundPrivacyBadgeSvgUrl(fill, item.layer, selected, count);
  }
  const scale = selected ? 1.18 : 1;
  const stroke = selected ? '#191919' : '#FFFFFF';
  const strokeW = selected ? '2.5' : '2';
  if (count > 1) {
    const label = count > 99 ? '99+' : String(count);
    const fontSize = label.length > 2 ? '8.5' : '10.5';
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 42" width="${Math.round(36 * scale)}" height="${Math.round(42 * scale)}">
        <path d="M18 2C9.7 2 3 8.7 3 17c0 10.6 15 23 15 23s15-12.4 15-23C33 8.7 26.3 2 18 2z" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}"/>
        <circle cx="18" cy="17" r="10" fill="#FFFFFF"/>
        <text x="18" y="17.2" font-family="Inter,Arial,sans-serif" font-size="${fontSize}" font-weight="800" text-anchor="middle" dominant-baseline="central" fill="${fill}">${label}</text>
      </svg>
    `.trim();
    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
  }
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 42" width="${Math.round(32 * scale)}" height="${Math.round(38 * scale)}">
      <path d="M18 2C9.7 2 3 8.7 3 17c0 10.6 15 23 15 23s15-12.4 15-23C33 8.7 26.3 2 18 2z" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}"/>
      <circle cx="18" cy="17" r="6" fill="#FFFFFF"/>
    </svg>
  `.trim();
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function MapViewportController({
  items,
  spots,
  searchCoords,
  searchRadiusMiles,
  selectedItem,
  highlightedId,
  onSelectItem,
  onGoogleGeocodeReady,
  onZoomChanged,
  privacyMode = 'public',
  showPrivacyCircles = true,
  showAdoptPrivacyCircles = true,
}: {
  items: UnifiedMapListing[];
  spots: MapSpotGroup[];
  searchCoords: { lat: number; lng: number } | null;
  searchRadiusMiles: number;
  selectedItem: UnifiedMapListing | null;
  highlightedId: string | null;
  onSelectItem: (item: UnifiedMapListing | null) => void;
  onGoogleGeocodeReady?: UnifiedPetMapCanvasProps['onGoogleGeocodeReady'];
  onZoomChanged?: (zoom: number) => void;
  privacyMode?: 'public' | 'admin';
  showPrivacyCircles?: boolean;
  showAdoptPrivacyCircles?: boolean;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map || !onZoomChanged || typeof window === 'undefined' || !window.google?.maps) return;
    const syncZoom = () => {
      const z = map.getZoom();
      if (typeof z === 'number' && Number.isFinite(z)) {
        onZoomChanged(z);
      }
    };
    syncZoom();
    const zListener = map.addListener('zoom_changed', syncZoom);
    const idleListener = map.addListener('idle', syncZoom);
    return () => {
      window.google.maps.event.removeListener(zListener);
      window.google.maps.event.removeListener(idleListener);
    };
  }, [map, onZoomChanged]);

  // Register client-side Maps JS Geocoder as seamless fallback for HTTP-referrer-restricted keys
  useEffect(() => {
    if (!onGoogleGeocodeReady || typeof window === 'undefined' || !window.google?.maps?.Geocoder) return;
    const geocoder = new window.google.maps.Geocoder();
    onGoogleGeocodeReady(
      (query: string) =>
        new Promise((resolve) => {
          geocoder.geocode({ address: query }, (results, status) => {
            if (status === 'OK' && results && results[0]?.geometry?.location) {
              resolve({
                lat: results[0].geometry.location.lat(),
                lng: results[0].geometry.location.lng(),
                label: results[0].formatted_address || query,
              });
            } else {
              resolve(null);
            }
          });
        })
    );
  }, [map, onGoogleGeocodeReady]);

  // Fit bounds or pan smoothly to searchCoords / visible pins (capped at PRIVACY_MAX_ZOOM in public mode)
  useEffect(() => {
    if (!map || typeof window === 'undefined' || !window.google?.maps) return;
    const mappable = items.filter((i) => i.lat !== null && i.lng !== null);
    const clampZoom = () => {
      if (privacyMode !== 'public') return;
      const z = map.getZoom();
      if (typeof z === 'number' && z > PRIVACY_MAX_ZOOM) {
        map.setZoom(PRIVACY_MAX_ZOOM);
      }
    };
    if (searchCoords) {
      map.panTo(searchCoords);
      if (mappable.length > 0) {
        const bounds = new window.google.maps.LatLngBounds();
        bounds.extend(searchCoords);
        mappable.forEach((p) => bounds.extend({ lat: p.lat!, lng: p.lng! }));
        map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
        window.google.maps.event.addListenerOnce(map, 'idle', clampZoom);
      } else {
        const zoom = searchRadiusMiles <= 15 ? 11 : searchRadiusMiles <= 30 ? 10 : searchRadiusMiles <= 60 ? 9 : 8;
        map.setZoom(privacyMode === 'public' ? Math.min(PRIVACY_MAX_ZOOM, zoom) : zoom);
      }
    } else if (mappable.length > 0) {
      const bounds = new window.google.maps.LatLngBounds();
      mappable.forEach((p) => bounds.extend({ lat: p.lat!, lng: p.lng! }));
      map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
      window.google.maps.event.addListenerOnce(map, 'idle', clampZoom);
    } else {
      map.panTo(US_CENTER);
      map.setZoom(4);
    }
  }, [map, items, searchCoords, searchRadiusMiles, privacyMode]);

  // Search radius ring (only drawn when searchRadiusMiles > 0)
  useEffect(() => {
    if (!map || !searchCoords || searchRadiusMiles <= 0 || typeof window === 'undefined' || !window.google?.maps) {
      return;
    }
    const circle = new window.google.maps.Circle({
      map,
      center: searchCoords,
      radius: Math.min(100, Math.max(1, searchRadiusMiles)) * 1609.34,
      fillColor: '#8B5E3C',
      fillOpacity: 0.08,
      strokeColor: '#8B5E3C',
      strokeOpacity: 0.55,
      strokeWeight: 1.5,
      clickable: false,
    });
    return () => circle.setMap(null);
  }, [map, searchCoords, searchRadiusMiles]);

  // Render visible privacy circles (min ~18px screen radius, 2px outline):
  // red Lost, blue Sitters, and green Adopt for local shelters only (not RescueGroups)
  useEffect(() => {
    if (
      privacyMode === 'admin' ||
      !showPrivacyCircles ||
      !map ||
      typeof window === 'undefined' ||
      !window.google?.maps
    ) {
      return;
    }
    const entries: Array<{ circle: google.maps.Circle; lat: number }> = [];
    const currentZoom = map.getZoom();

    for (const spot of spots) {
      const primary =
        (selectedItem && spot.items.find((i) => i.id === selectedItem.id)) ||
        (highlightedId && spot.items.find((i) => i.id === highlightedId)) ||
        spot.items[0];
      if (!primary) continue;
      if (primary.layer === 'adopt' && (!showAdoptPrivacyCircles || primary.source === 'rescuegroups')) {
        continue;
      }

      const isActive = spot.items.some(
        (i) => i.id === selectedItem?.id || i.id === highlightedId
      );
      const privacyColor = getPinColor(primary.layer, primary.pinColor, primary.source);
      const areaCircle = new window.google.maps.Circle({
        map,
        center: { lat: spot.lat, lng: spot.lng },
        radius: getVisiblePrivacyCircleRadiusMeters(spot.lat, currentZoom, HALF_MILE_METERS),
        fillColor: privacyColor,
        fillOpacity: isActive ? 0.34 : 0.24,
        strokeColor: privacyColor,
        strokeOpacity: isActive ? 0.95 : 0.85,
        strokeWeight: isActive ? 2.5 : 2,
        clickable: true,
        zIndex: isActive ? 40 : 5,
      });
      areaCircle.addListener('click', () => onSelectItem(primary));
      entries.push({ circle: areaCircle, lat: spot.lat });
    }

    const zoomListener = map.addListener('zoom_changed', () => {
      const z = map.getZoom();
      for (const entry of entries) {
        entry.circle.setRadius(getVisiblePrivacyCircleRadiusMeters(entry.lat, z, HALF_MILE_METERS));
      }
    });

    return () => {
      window.google.maps.event.removeListener(zoomListener);
      for (const entry of entries) {
        window.google.maps.event.clearInstanceListeners(entry.circle);
        entry.circle.setMap(null);
      }
    };
  }, [map, spots, selectedItem, highlightedId, onSelectItem, privacyMode, showPrivacyCircles, showAdoptPrivacyCircles]);

  return null;
}

function formatUpdatedAgo(ts: string | null): string {
  if (!ts) return 'Recently updated';
  try {
    return `Updated ${formatDistanceToNow(new Date(ts), { addSuffix: true })}`;
  } catch {
    return 'Recently updated';
  }
}

export function getPopupDetailHref(item: UnifiedMapListing): string {
  // Map ids look like "lost-<id>" / "sitter-<id>"; the real pages use the bare id (or the listing's own link).
  if (item.layer === 'lost') return item.href || `/lost-pets/${encodeURIComponent(item.id.replace(/^lost-/, ''))}`;
  if (item.layer === 'sitter') return item.href || `/petsitting?sitter=${encodeURIComponent(item.id.replace(/^sitter-/, ''))}`;
  return item.href || `/adoption?pet=${encodeURIComponent(item.id)}`;
}

function getPopupBadgeInfo(item: UnifiedMapListing): { label: string; className: string } {
  if (item.layer === 'lost') {
    if (item.status === 'resolved') return { label: 'RESOLVED', className: 'bg-[#10B981]' };
    if (item.petType === 'found') return { label: 'FOUND', className: 'bg-[#DC2626]' };
    return { label: 'LOST PET', className: 'bg-[#DC2626]' };
  }
  if (item.layer === 'adopt') {
    return {
      label: item.source === 'rescuegroups' ? 'ADOPT' : 'PARTNER SHELTER',
      className: item.source === 'rescuegroups' ? 'bg-[#0D9488]' : 'bg-[#7C3AED]',
    };
  }
  if (item.layer === 'event') return { label: 'EVENT', className: 'bg-[#EA580C]' };
  return { label: 'SITTER', className: 'bg-[#2563EB]' };
}

function getPopupShortLine(item: UnifiedMapListing): string {
  const cityPart = item.city || '';
  if (item.layer === 'lost') {
    const prefix = item.petType === 'found' ? 'Found' : 'Lost';
    const species = (item.species || 'pet').toLowerCase();
    return cityPart ? `${prefix} ${species} · ${cityPart}` : `${prefix} ${species}`;
  }
  if (item.layer === 'adopt') {
    const species = item.species ? item.species.charAt(0).toUpperCase() + item.species.slice(1).toLowerCase() : 'Pet';
    const parts = [species, item.age, item.shelterName || cityPart].filter(Boolean);
    return parts.join(' · ');
  }
  if (item.layer === 'event') {
    return [formatEventWhen(item.eventStartsAt, item.eventEndsAt), item.shelterName || cityPart].filter(Boolean).join(' · ');
  }
  const parts = [item.isIdChecked ? 'ID-checked sitter' : 'Pet sitter', cityPart].filter(Boolean);
  return parts.join(' · ');
}

export default function UnifiedPetMapCanvas({
  items,
  searchCoords,
  searchRadiusMiles,
  selectedItem,
  highlightedId,
  matchedIds = [],
  onSelectItem,
  onActionItem,
  onGoogleGeocodeReady,
  compactMobile = false,
  privacyMode = 'public',
  showPrivacyCircles,
  showAdoptPrivacyCircles = true,
  geocodeMissingCities = false,
  citySearchFallback,
  staggerOverlappingCoords = true,
  fallbackRadialSearchCoords = false,
  legendItems,
}: UnifiedPetMapCanvasProps) {
  const router = useRouter();
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '';
  const [geocodedState, setGeocodedState] = useState<{
    source: UnifiedMapListing[];
    resolved: UnifiedMapListing[];
  } | null>(null);
  const [mapZoom, setMapZoom] = useState<number>(searchCoords ? 10 : 8);
  const [clickedSpot, setClickedSpot] = useState<MapSpotGroup | null>(null);

  useEffect(() => {
    if (!geocodeMissingCities) {
      return;
    }
    let active = true;
    resolveMissingCityCoordinates(items, citySearchFallback).then((next) => {
      if (active) setGeocodedState({ source: items, resolved: next });
    });
    return () => {
      active = false;
    };
  }, [geocodeMissingCities, items, citySearchFallback]);

  const resolvedItems = useMemo(() => {
    let base =
      geocodeMissingCities && geocodedState?.source === items ? geocodedState.resolved : items;
    if (fallbackRadialSearchCoords && searchCoords) {
      base = applyRadialSearchFallback(base, searchCoords);
    }
    if (staggerOverlappingCoords) {
      base = staggerOverlappingCoordinates(base);
    }
    return base;
  }, [
    geocodeMissingCities,
    geocodedState,
    items,
    fallbackRadialSearchCoords,
    searchCoords,
    staggerOverlappingCoords,
  ]);

  const resolvedSelectedItem = useMemo(() => {
    if (!selectedItem) return null;
    return resolvedItems.find((i) => i.id === selectedItem.id) ?? selectedItem;
  }, [resolvedItems, selectedItem]);

  const spots = useMemo(
    () => groupOverlappingMapSpots(resolvedItems, mapZoom, 22),
    [resolvedItems, mapZoom]
  );

  const activeSpot = useMemo(() => {
    if (clickedSpot && resolvedSelectedItem && clickedSpot.items.some((i) => i.id === resolvedSelectedItem.id)) {
      // Re-read the group at the current zoom so the sheet count always matches the pin badge.
      const anchorId = clickedSpot.items[0]?.id;
      return spots.find((s) => s.items.some((i) => i.id === anchorId)) ?? clickedSpot;
    }
    if (!resolvedSelectedItem) return null;
    return spots.find((s) => s.items.some((i) => i.id === resolvedSelectedItem.id)) ?? null;
  }, [clickedSpot, spots, resolvedSelectedItem]);

  const handleSelectSpot = (spot: MapSpotGroup) => {
    const primary = spot.items[0];
    if (!primary) return;
    if (spot.items.length > 1) {
      setClickedSpot(spot);
    } else {
      setClickedSpot(null);
    }
    onSelectItem(primary);
  };

  // Phone bottom sheet: drag the handle/header up or down; it snaps to small / medium / tall.
  const SHEET_SNAPS = [36, 62, 90];
  const [sheetVh, setSheetVh] = useState(62);
  const sheetDragRef = useRef<{ startY: number; startVh: number } | null>(null);
  const [sheetDragging, setSheetDragging] = useState(false);
  const activeSpotId = activeSpot?.id;
  const [prevSpotId, setPrevSpotId] = useState(activeSpotId);
  if (prevSpotId !== activeSpotId) {
    setPrevSpotId(activeSpotId);
    setSheetVh(62);
  }

  const handleSheetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    sheetDragRef.current = { startY: e.clientY, startVh: sheetVh };
    setSheetDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const handleSheetPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = sheetDragRef.current;
    if (!d) return;
    const deltaVh = ((d.startY - e.clientY) / window.innerHeight) * 100;
    setSheetVh(Math.max(15, Math.min(92, d.startVh + deltaVh)));
  };
  const handleSheetPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = sheetDragRef.current;
    sheetDragRef.current = null;
    setSheetDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (!d) return;
    if (sheetVh < 24) {
      handleClosePopup();
      return;
    }
    const nearest = SHEET_SNAPS.reduce((a, b) => (Math.abs(b - sheetVh) < Math.abs(a - sheetVh) ? b : a));
    setSheetVh(nearest);
  };

  const handleClosePopup = () => {
    setClickedSpot(null);
    onSelectItem(null);
  };

  const [detailItem, setDetailItem] = useState<UnifiedMapListing | null>(null);
  const [applyItem, setApplyItem] = useState<UnifiedMapListing | null>(null);

  const openDetail = (item: UnifiedMapListing) => {
    // Partner Shelter pets: open the pet's chat right here (the old /adoption/messages link only led to an empty Messages page).
    if (item.layer === 'adopt' && !item.externalHref && item.source !== 'rescuegroups' && onActionItem) {
      setDetailItem(item);
      return;
    }
    if ((item.layer === 'lost' || item.layer === 'sitter') && !item.externalHref) {
      setDetailItem(item);
      return;
    }
    const href = getPopupDetailHref(item);
    if (item.externalHref) {
      window.open(href, '_blank', 'noopener,noreferrer');
      return;
    }
    router.push(href);
  };

  const circlesEnabled = showPrivacyCircles ?? privacyMode === 'public';

  if (!apiKey) {
    return (
      <div className="w-full h-full bg-[#FAF6F0] flex flex-col items-center justify-center p-6 text-center">
        <p className="text-sm font-bold text-[#8B5E3C]">Interactive map unavailable (missing Google Maps key).</p>
        <p className="text-xs text-[#7A6B5E] mt-1">Browse the synced listings directly below.</p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full">
      {detailItem && (detailItem.layer !== 'adopt' || onActionItem) && (
        <PetDetailsSheet
          item={detailItem}
          onClose={() => setDetailItem(null)}
          onMessage={(it) => {
            setDetailItem(null);
            if (it.layer === 'adopt') {
              onActionItem?.(it);
            } else {
              router.push(getPopupDetailHref(it));
            }
          }}
          onApply={(it) => {
            // Signed-out visitors go through the normal sign-in flow first.
            if (!getSignedInUserEmail()) {
              setDetailItem(null);
              onActionItem?.(it);
              return;
            }
            setApplyItem(it);
          }}
        />
      )}
      {applyItem && (
        <AdoptionApplyForm
          petId={applyItem.id.replace(/^adopt-/, '')}
          petName={applyItem.title}
          shelterName={applyItem.shelterName}
          onClose={() => {
            setApplyItem(null);
            setDetailItem(null);
          }}
        />
      )}
      <APIProvider apiKey={apiKey}>
        <Map
          defaultCenter={searchCoords || US_CENTER}
          defaultZoom={searchCoords ? 10 : 4}
          maxZoom={privacyMode === 'public' ? PRIVACY_MAX_ZOOM : undefined}
          colorScheme={ColorScheme.LIGHT}
          gestureHandling={compactMobile ? 'greedy' : 'cooperative'}
          disableDefaultUI={false}
          keyboardShortcuts={!compactMobile}
          streetViewControl={!compactMobile}
          mapTypeControl={!compactMobile}
          fullscreenControl={!compactMobile}
          zoomControl={!compactMobile}
          className="w-full h-full"
        >
          <MapViewportController
            items={resolvedItems}
            spots={spots}
            searchCoords={searchCoords}
            searchRadiusMiles={searchRadiusMiles}
            selectedItem={resolvedSelectedItem}
            highlightedId={highlightedId}
            onSelectItem={onSelectItem}
            onGoogleGeocodeReady={onGoogleGeocodeReady}
            onZoomChanged={setMapZoom}
            privacyMode={privacyMode}
            showPrivacyCircles={circlesEnabled}
            showAdoptPrivacyCircles={showAdoptPrivacyCircles}
          />

          {spots.map((spot) => {
            const spotCount = spot.items.length;
            const primaryItem =
              (resolvedSelectedItem && spot.items.find((i) => i.id === resolvedSelectedItem.id)) ||
              (highlightedId && spot.items.find((i) => i.id === highlightedId)) ||
              spot.items[0];
            const isSelected = spot.items.some(
              (i) =>
                i.id === resolvedSelectedItem?.id ||
                i.id === highlightedId ||
                matchedIds.includes(i.id)
            );
            const isRoundBadge =
              privacyMode === 'public' && (primaryItem.layer === 'lost' || primaryItem.layer === 'sitter');
            const iconWidth = isRoundBadge
              ? spotCount > 1
                ? isSelected
                  ? 44
                  : 38
                : isSelected
                ? 38
                : 32
              : spotCount > 1
              ? isSelected
                ? 42
                : 36
              : isSelected
              ? 36
              : 30;
            const iconHeight = isRoundBadge
              ? iconWidth
              : spotCount > 1
              ? isSelected
                ? 48
                : 42
              : isSelected
              ? 42
              : 36;
            return (
              <Marker
                key={spot.id}
                position={{ lat: spot.lat, lng: spot.lng }}
                title={
                  spotCount > 1
                    ? `${spotCount} ${primaryItem.layer === 'sitter' ? 'sitters' : 'pets'} at this location`
                    : primaryItem.title
                }
                onClick={() => handleSelectSpot(spot)}
                zIndex={isSelected ? 500 : spotCount > 1 ? 30 : 10}
                icon={{
                  url: getMarkerSvgUrl(primaryItem, isSelected, privacyMode, spotCount),
                  scaledSize:
                    typeof window !== 'undefined' && window.google?.maps?.Size
                      ? new window.google.maps.Size(iconWidth, iconHeight)
                      : undefined,
                  anchor:
                    typeof window !== 'undefined' && window.google?.maps?.Point
                      ? new window.google.maps.Point(
                          Math.round(iconWidth / 2),
                          isRoundBadge ? Math.round(iconHeight / 2) : iconHeight
                        )
                      : undefined,
                }}
              />
            );
          })}

        </Map>
      </APIProvider>

      {/* Screen-reader & keyboard-accessible pin list matching rendered markers */}
      {spots.length > 0 && (
        <div className="sr-only" role="region" aria-label="Map pins">
          {spots.map((spot) => (
            <button
              key={`sr-${spot.id}`}
              type="button"
              data-testid={`map-pin-${spot.id}`}
              data-pin-count={spot.items.length}
              onClick={() => handleSelectSpot(spot)}
            >
              {spot.items.length > 1
                ? `${spot.items.length} listings at ${spot.items[0]?.city || 'this location'}`
                : spot.items[0]?.title || 'Map listing'}
            </button>
          ))}
        </div>
      )}

      {/* Single-pin Clean & Bright Popup */}
      {resolvedSelectedItem && activeSpot && activeSpot.items.length === 1 && (
        <div
          data-testid="unified-map-single-popup"
          role="button"
          tabIndex={0}
          onClick={() => openDetail(resolvedSelectedItem)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openDetail(resolvedSelectedItem);
            }
          }}
          className="absolute bottom-3 left-3 right-3 sm:right-auto sm:w-[310px] z-30 bg-white rounded-2xl border border-[#E8DDD4] shadow-2xl overflow-hidden cursor-pointer text-left transition-transform active:scale-[0.99]"
          style={compactMobile ? { bottom: 'calc(env(safe-area-inset-bottom, 0px) + 104px)', maxHeight: 'calc(100% - 220px)', overflowY: 'auto' } : undefined}
        >
          <button
            type="button"
            aria-label="Close popup"
            data-testid="unified-map-popup-close"
            onClick={(e) => {
              e.stopPropagation();
              handleClosePopup();
            }}
            className="absolute top-2 right-2 z-10 w-[44px] h-[44px] min-w-[44px] min-h-[44px] rounded-full bg-white/95 hover:bg-white text-[#24160E] border border-[#E8DDD4] shadow-md flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {(resolvedSelectedItem.photoUrls?.length || 0) > 1 ? (
            <div className="flex overflow-x-auto snap-x snap-mandatory bg-[#FAF3EC]" style={{ scrollbarWidth: 'none' }} data-testid="popup-photo-strip">
              {resolvedSelectedItem.photoUrls!.map((u) => (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img key={u} src={u} alt={resolvedSelectedItem.title} className="w-full shrink-0 snap-center h-44 object-contain object-center block" />
              ))}
            </div>
          ) : resolvedSelectedItem.photo ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={resolvedSelectedItem.photo}
              alt={resolvedSelectedItem.title}
              className="w-full h-44 object-contain object-center block bg-[#FAF3EC]"
            />
          ) : (
            <div className="w-full h-16 bg-[#FAF3EC] flex items-center justify-center">
              <PawPrint className="w-6 h-6 text-[#8B5E3C]" />
            </div>
          )}

          <div className="p-3.5 space-y-2">
            {resolvedSelectedItem.traits && resolvedSelectedItem.traits.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {resolvedSelectedItem.traits.slice(0, 5).map((t) => (
                  <span key={t} className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5">{t}</span>
                ))}
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full text-white ${
                  getPopupBadgeInfo(resolvedSelectedItem).className
                }`}
              >
                {getPopupBadgeInfo(resolvedSelectedItem).label}
              </span>
              {resolvedSelectedItem.distance !== null && (
                <span className="text-[11px] font-bold text-[#6B5646]">
                  ~{resolvedSelectedItem.distance.toFixed(1)} mi
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5 min-w-0">
              {resolvedSelectedItem.layer === 'adopt' &&
                resolvedSelectedItem.source !== 'rescuegroups' &&
                resolvedSelectedItem.shelterPhotoUrl && (
                  <img
                    src={resolvedSelectedItem.shelterPhotoUrl}
                    alt={resolvedSelectedItem.shelterName ? `${resolvedSelectedItem.shelterName} logo` : 'Shelter logo'}
                    data-testid="unified-map-popup-shelter-logo"
                    className="w-9 h-9 rounded-full object-cover border border-[#E8DDD4] bg-white shrink-0"
                  />
                )}
              <div className="min-w-0">
                <h4 className="font-extrabold text-base text-[#24160E] truncate leading-tight">
                  {resolvedSelectedItem.title}
                </h4>
                <p className="text-xs text-[#6B5646] truncate mt-0.5">
                  {getPopupShortLine(resolvedSelectedItem)}
                </p>
              </div>
            </div>

            {resolvedSelectedItem.trackerImageUrl && (
              <img
                src={resolvedSelectedItem.trackerImageUrl}
                width={0}
                height={0}
                alt=""
                aria-hidden="true"
                className="hidden"
              />
            )}

            <button
              type="button"
              data-testid="unified-map-popup-cta"
              onClick={(e) => {
                e.stopPropagation();
                openDetail(resolvedSelectedItem);
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs py-2.5 px-4 rounded-xl border-none cursor-pointer transition-colors"
            >
              <span>View details</span>
              {resolvedSelectedItem.externalHref ? (
                <ExternalLink className="w-3.5 h-3.5" />
              ) : (
                <ArrowRight className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Grouped-pin Sheet: Bottom sheet on phone (< lg), Side card on desktop (>= lg) */}
      {activeSpot && activeSpot.items.length > 1 && (
        <>
          <div
            className="lg:hidden fixed inset-0 bg-black/35 z-[90]"
            onClick={handleClosePopup}
            aria-hidden="true"
          />
          <div
            data-testid="unified-map-grouped-sheet"
            className={`fixed inset-x-0 bottom-0 z-[95] lg:absolute lg:inset-x-auto lg:top-3 lg:right-3 lg:bottom-3 lg:w-[340px] lg:z-30 bg-white rounded-t-3xl lg:rounded-2xl border border-[#E8DDD4] shadow-2xl flex flex-col h-[var(--sheet-h)] lg:h-auto lg:max-h-none overflow-hidden ${sheetDragging ? '' : 'transition-[height] duration-200'}`}
            style={{ ['--sheet-h' as string]: `${sheetVh}dvh` }}
          >
            <div
              data-testid="unified-map-grouped-handle"
              className="lg:hidden flex justify-center pt-2 pb-1 cursor-grab touch-none bg-[#FAF6F4]"
              onPointerDown={handleSheetPointerDown}
              onPointerMove={handleSheetPointerMove}
              onPointerUp={handleSheetPointerUp}
              onPointerCancel={handleSheetPointerUp}
              aria-label="Drag to resize"
              role="separator"
            >
              <span className="w-10 h-1.5 rounded-full bg-[#D8C9BB]" />
            </div>
            <div className="px-4 py-2 lg:py-3 border-b border-[#F0E8E0] bg-[#FAF6F4] flex items-center justify-between gap-2 shrink-0 touch-none lg:touch-auto"
              onPointerDown={(e) => { if ((e.target as HTMLElement).closest('button')) return; if (window.matchMedia('(min-width: 1024px)').matches) return; handleSheetPointerDown(e); }}
              onPointerMove={handleSheetPointerMove}
              onPointerUp={handleSheetPointerUp}
              onPointerCancel={handleSheetPointerUp}
            >
              <h4
                data-testid="unified-map-grouped-header"
                className="text-sm font-black text-[#24160E]"
              >
                {activeSpot.items.length}{' '}
                {activeSpot.items[0]?.layer === 'adopt'
                  ? 'adoptable pets here'
                  : activeSpot.items[0]?.layer === 'sitter'
                  ? 'sitters here'
                  : 'pets here'}
              </h4>
              <button
                type="button"
                aria-label="Close grouped list"
                data-testid="unified-map-grouped-close"
                onClick={handleClosePopup}
                className="w-[44px] h-[44px] min-w-[44px] min-h-[44px] rounded-full bg-white hover:bg-[#FAF3EC] text-[#24160E] border border-[#E8DDD4] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              data-testid="unified-map-grouped-list"
              className="flex-1 overflow-y-auto divide-y divide-[#F0E8E0]"
            >
              {activeSpot.items.map((entry) => (
                <div
                  key={entry.id}
                  role="button"
                  tabIndex={0}
                  data-testid={`unified-map-spot-item-${entry.id}`}
                  onClick={() => openDetail(entry)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openDetail(entry);
                    }
                  }}
                  className="p-3.5 hover:bg-[#FAF6F4] transition-colors flex items-center gap-3 cursor-pointer text-left"
                >
                  <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#FAF3EC] border border-[#E8DDD4] shrink-0 flex items-center justify-center">
                    {entry.photo ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={entry.photo} alt={entry.title} className="w-full h-full object-cover" />
                    ) : (
                      <PawPrint className="w-5 h-5 text-[#8B5E3C]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-extrabold text-sm text-[#24160E] truncate">{entry.title}</p>
                    <p className="text-[11px] text-[#6B5646] truncate">{getPopupShortLine(entry)}</p>
                    {entry.distance !== null && (
                      <p className="text-[10px] font-bold text-[#8B5E3C] mt-0.5">
                        ~{entry.distance.toFixed(1)} mi
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openDetail(entry);
                    }}
                    className="shrink-0 bg-[#8B5E3C] hover:bg-[#734A2E] text-white text-xs font-bold px-3 py-2 rounded-xl border-none cursor-pointer"
                  >
                    View
                  </button>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {legendItems && legendItems.length > 0 && (
        <div
          data-testid="unified-map-legend"
          className="absolute bottom-3 left-3 bg-white/95 backdrop-blur-xs px-2.5 py-2 rounded-2xl border border-[#E8DDD4] shadow-md z-10 flex flex-wrap items-center gap-2 pointer-events-auto max-w-[calc(100%-24px)]"
        >
          <UnifiedMapLegendChips items={legendItems} testId="unified-map-legend-overlay-chips" />
        </div>
      )}
    </div>
  );
}
