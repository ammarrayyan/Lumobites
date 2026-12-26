'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { APIProvider, ColorScheme, Map, Marker, InfoWindow, useMap } from '@vis.gl/react-google-maps';
import { formatDistanceToNow } from 'date-fns';
import { MapPin, Building2, ShieldCheck, ExternalLink, ArrowRight } from 'lucide-react';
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
import UnifiedMapLegendChips from '@/components/UnifiedMapLegendChips';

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
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '';
  const [geocodedState, setGeocodedState] = useState<{
    source: UnifiedMapListing[];
    resolved: UnifiedMapListing[];
  } | null>(null);
  const [mapZoom, setMapZoom] = useState<number>(searchCoords ? 10 : 8);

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
    if (!resolvedSelectedItem) return null;
    return spots.find((s) => s.items.some((i) => i.id === resolvedSelectedItem.id)) ?? null;
  }, [spots, resolvedSelectedItem]);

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
      <APIProvider apiKey={apiKey}>
        <Map
          defaultCenter={searchCoords || US_CENTER}
          defaultZoom={searchCoords ? 10 : 4}
          maxZoom={privacyMode === 'public' ? PRIVACY_MAX_ZOOM : undefined}
          colorScheme={ColorScheme.LIGHT}
          gestureHandling="cooperative"
          disableDefaultUI={false}
          streetViewControl={!compactMobile}
          mapTypeControl={!compactMobile}
          fullscreenControl={!compactMobile}
          zoomControl={true}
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
                onClick={() => onSelectItem(primaryItem)}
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

          {resolvedSelectedItem && resolvedSelectedItem.lat !== null && resolvedSelectedItem.lng !== null && (
            <InfoWindow
              position={{
                lat: activeSpot?.lat ?? resolvedSelectedItem.lat,
                lng: activeSpot?.lng ?? resolvedSelectedItem.lng,
              }}
              onCloseClick={() => onSelectItem(null)}
            >
              <div className="max-w-[245px] p-1 text-left font-sans" data-testid="unified-map-infowindow">
                {activeSpot && activeSpot.items.length > 1 && (
                  <div
                    className="mb-2 pb-2 border-b border-[#E8DDD4]"
                    data-testid="unified-map-spot-switcher"
                  >
                    <div className="flex items-center justify-between gap-1.5 mb-1.5">
                      <span
                        className="text-[11px] font-extrabold text-[#3C2415]"
                        data-testid="unified-map-spot-count"
                      >
                        {activeSpot.items.length}{' '}
                        {resolvedSelectedItem.layer === 'sitter' ? 'sitters' : 'pets'} near here
                      </span>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          aria-label="Previous listing at this location"
                          data-testid="unified-map-spot-prev"
                          onClick={() => {
                            const idx = activeSpot.items.findIndex(
                              (i) => i.id === resolvedSelectedItem.id
                            );
                            const prev =
                              activeSpot.items[
                                (idx - 1 + activeSpot.items.length) % activeSpot.items.length
                              ];
                            onSelectItem(prev);
                          }}
                          className="w-5 h-5 rounded-full border border-[#DFC9B4] bg-[#FDFAF7] hover:bg-[#FAF3EC] text-[#3C2415] font-bold text-xs inline-flex items-center justify-center cursor-pointer"
                        >
                          ‹
                        </button>
                        <span className="text-[10px] font-bold text-[#6B5646] tabular-nums">
                          {activeSpot.items.findIndex((i) => i.id === resolvedSelectedItem.id) + 1}/
                          {activeSpot.items.length}
                        </span>
                        <button
                          type="button"
                          aria-label="Next listing at this location"
                          data-testid="unified-map-spot-next"
                          onClick={() => {
                            const idx = activeSpot.items.findIndex(
                              (i) => i.id === resolvedSelectedItem.id
                            );
                            const next = activeSpot.items[(idx + 1) % activeSpot.items.length];
                            onSelectItem(next);
                          }}
                          className="w-5 h-5 rounded-full border border-[#DFC9B4] bg-[#FDFAF7] hover:bg-[#FAF3EC] text-[#3C2415] font-bold text-xs inline-flex items-center justify-center cursor-pointer"
                        >
                          ›
                        </button>
                      </div>
                    </div>
                    <div
                      className="max-h-[112px] overflow-y-auto space-y-1 pr-0.5"
                      data-testid="unified-map-spot-list"
                    >
                      {activeSpot.items.map((entry) => {
                        const isCurrent = entry.id === resolvedSelectedItem.id;
                        return (
                          <button
                            key={entry.id}
                            type="button"
                            data-testid={`unified-map-spot-item-${entry.id}`}
                            onClick={() => onSelectItem(entry)}
                            className={`w-full text-left px-2 py-1 rounded-lg text-[11px] flex items-center justify-between gap-1.5 transition-colors cursor-pointer border ${
                              isCurrent
                                ? 'bg-[#3C2415] text-white border-[#3C2415] font-bold'
                                : 'bg-[#FDFAF7] hover:bg-[#FAF3EC] text-[#3C2415] border-[#E8DDD4] font-semibold'
                            }`}
                          >
                            <span className="truncate">{entry.title}</span>
                            {entry.species && (
                              <span
                                className={`text-[9px] uppercase shrink-0 ${
                                  isCurrent ? 'text-white/80' : 'text-[#6B5646]'
                                }`}
                              >
                                {entry.species}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                {resolvedSelectedItem.photo && (
                  <img
                    src={resolvedSelectedItem.photo}
                    alt={resolvedSelectedItem.title}
                    className="w-full h-24 object-cover rounded-lg mb-2 border border-gray-200"
                  />
                )}
                <div className="flex items-center justify-between gap-1.5 mb-1">
                  <span
                    className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full text-white ${
                      resolvedSelectedItem.badgeClassName
                        ? resolvedSelectedItem.badgeClassName
                        : resolvedSelectedItem.layer === 'lost'
                        ? resolvedSelectedItem.status === 'resolved'
                          ? 'bg-[#10B981]'
                          : 'bg-[#DC2626]'
                        : resolvedSelectedItem.layer === 'adopt'
                        ? resolvedSelectedItem.source === 'rescuegroups'
                          ? 'bg-[#0D9488]'
                          : 'bg-[#16A34A]'
                        : 'bg-blue-600'
                    }`}
                  >
                    {resolvedSelectedItem.badgeText ??
                      (resolvedSelectedItem.layer === 'lost'
                        ? resolvedSelectedItem.status === 'resolved'
                          ? 'Resolved'
                          : resolvedSelectedItem.petType === 'found'
                          ? 'Found Pet'
                          : 'Lost Pet'
                        : resolvedSelectedItem.layer === 'adopt'
                        ? 'Adoptable'
                        : 'ID-checked Sitter')}
                  </span>
                  {resolvedSelectedItem.distance !== null && (
                    <span className="text-[10px] font-bold text-[#6E6158]">
                      ~{resolvedSelectedItem.distance.toFixed(1)} mi
                    </span>
                  )}
                </div>

                <h4 className="font-extrabold text-sm text-[#191919] truncate">{resolvedSelectedItem.title}</h4>
                {resolvedSelectedItem.subtitle && (
                  <p className="text-[11px] text-[#6E6158] truncate">{resolvedSelectedItem.subtitle}</p>
                )}
                {resolvedSelectedItem.city && (
                  <p className="text-[11px] text-[#5B4F45] flex items-center gap-1 mt-0.5 truncate">
                    <MapPin className="w-3 h-3 text-[#8B5E3C] shrink-0" />
                    <span>{resolvedSelectedItem.city}</span>
                  </p>
                )}

                {privacyMode === 'public' &&
                  (resolvedSelectedItem.layer === 'sitter' || resolvedSelectedItem.layer === 'lost') && (
                    <p className="text-[10px] text-[#7A6B5E] mt-0.5">
                      Approximate area (~0.5 mi radius shown)
                    </p>
                  )}

                {resolvedSelectedItem.layer === 'adopt' && (
                  <div className="mt-1 space-y-0.5 text-[10px] text-[#5B4F45]">
                    {resolvedSelectedItem.shelterName && (
                      <p className="font-bold text-[#8B5E3C] flex items-center gap-1 truncate">
                        <Building2 className="w-3 h-3 shrink-0" /> {resolvedSelectedItem.shelterName}
                      </p>
                    )}
                    {resolvedSelectedItem.source === 'rescuegroups' && (
                      <p className="text-[10px] font-semibold text-amber-800">
                        via RescueGroups Partner
                      </p>
                    )}
                    <p className="text-[#7A6B5E]">{formatUpdatedAgo(resolvedSelectedItem.updatedAt)}</p>
                    {resolvedSelectedItem.trackerImageUrl && (
                      <img src={resolvedSelectedItem.trackerImageUrl} width={0} height={0} alt="" aria-hidden="true" className="hidden" />
                    )}
                  </div>
                )}

                {resolvedSelectedItem.layer === 'sitter' && resolvedSelectedItem.isIdChecked && (
                  <p className="text-[10px] font-bold text-emerald-700 flex items-center gap-1 mt-1">
                    <ShieldCheck className="w-3 h-3 shrink-0" /> ID-checked
                  </p>
                )}

                {resolvedSelectedItem.actionLabel && (
                  <div className="mt-2.5">
                    {onActionItem ? (
                      <button
                        type="button"
                        onClick={() => onActionItem(resolvedSelectedItem)}
                        data-testid="unified-map-infowindow-cta"
                        className="w-full inline-flex items-center justify-center gap-1 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs py-1.5 px-3 rounded-lg border-none cursor-pointer transition-colors"
                      >
                        <span>{resolvedSelectedItem.actionLabel}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    ) : resolvedSelectedItem.externalHref ? (
                      <a
                        href={resolvedSelectedItem.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="unified-map-infowindow-cta"
                        className="w-full inline-flex items-center justify-center gap-1 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs py-1.5 px-3 rounded-lg no-underline transition-colors"
                      >
                        <span>{resolvedSelectedItem.actionLabel}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      <Link
                        href={resolvedSelectedItem.href}
                        data-testid="unified-map-infowindow-cta"
                        className="w-full inline-flex items-center justify-center gap-1 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs py-1.5 px-3 rounded-lg no-underline transition-colors"
                      >
                        <span>{resolvedSelectedItem.actionLabel}</span>
                        <ArrowRight className="w-3 h-3" />
                      </Link>
                    )}
                  </div>
                )}
              </div>
            </InfoWindow>
          )}
        </Map>
      </APIProvider>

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
