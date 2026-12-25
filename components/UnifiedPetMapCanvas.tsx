'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { APIProvider, Map, Marker, InfoWindow, useMap } from '@vis.gl/react-google-maps';
import { formatDistanceToNow } from 'date-fns';
import { MapPin, Building2, ShieldCheck, ExternalLink, ArrowRight } from 'lucide-react';
import {
  HALF_MILE_METERS,
  PRIVACY_MAX_ZOOM,
  getRoundPrivacyBadgeSvgUrl,
  getVisiblePrivacyCircleRadiusMeters,
} from '@/lib/mapPrivacy';
import type { UnifiedMapListing } from '@/app/api/map/listings/route';

interface UnifiedPetMapCanvasProps {
  items: UnifiedMapListing[];
  searchCoords: { lat: number; lng: number } | null;
  searchRadiusMiles: number;
  selectedItem: UnifiedMapListing | null;
  highlightedId: string | null;
  onSelectItem: (item: UnifiedMapListing | null) => void;
  onGoogleGeocodeReady?: (geocodeFn: (query: string) => Promise<{ lat: number; lng: number; label: string } | null>) => void;
  compactMobile?: boolean;
}

const US_CENTER = { lat: 39.8283, lng: -98.5795 };

function getPinColor(layer: UnifiedMapListing['layer']): string {
  if (layer === 'lost') return '#DC2626';
  if (layer === 'adopt') return '#16A34A';
  return '#2563EB';
}

function getMarkerSvgUrl(layer: UnifiedMapListing['layer'], selected: boolean): string {
  const fill = getPinColor(layer);
  if (layer === 'lost' || layer === 'sitter') {
    return getRoundPrivacyBadgeSvgUrl(fill, layer, selected);
  }
  const scale = selected ? 1.2 : 1;
  const stroke = selected ? '#191919' : '#FFFFFF';
  const strokeW = selected ? '2.5' : '2';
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
  searchCoords,
  searchRadiusMiles,
  selectedItem,
  highlightedId,
  onSelectItem,
  onGoogleGeocodeReady,
}: {
  items: UnifiedMapListing[];
  searchCoords: { lat: number; lng: number } | null;
  searchRadiusMiles: number;
  selectedItem: UnifiedMapListing | null;
  highlightedId: string | null;
  onSelectItem: (item: UnifiedMapListing | null) => void;
  onGoogleGeocodeReady?: UnifiedPetMapCanvasProps['onGoogleGeocodeReady'];
}) {
  const map = useMap();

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

  // Fit bounds or pan smoothly to searchCoords / visible pins (capped at PRIVACY_MAX_ZOOM)
  useEffect(() => {
    if (!map || typeof window === 'undefined' || !window.google?.maps) return;
    const mappable = items.filter((i) => i.lat !== null && i.lng !== null);
    const clampZoom = () => {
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
        map.setZoom(Math.min(PRIVACY_MAX_ZOOM, zoom));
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
  }, [map, items, searchCoords, searchRadiusMiles]);

  // Search radius ring
  useEffect(() => {
    if (!map || !searchCoords || typeof window === 'undefined' || !window.google?.maps) return;
    const circle = new window.google.maps.Circle({
      map,
      center: searchCoords,
      radius: Math.min(100, Math.max(5, searchRadiusMiles)) * 1609.34,
      fillColor: '#8B5E3C',
      fillOpacity: 0.05,
      strokeColor: '#8B5E3C',
      strokeOpacity: 0.35,
      strokeWeight: 1.5,
      clickable: false,
    });
    return () => circle.setMap(null);
  }, [map, searchCoords, searchRadiusMiles]);

  // Render visible privacy circles (min ~18px screen radius, 2px outline):
  // red Lost, blue Sitters, and green Adopt for local shelters only (not RescueGroups)
  useEffect(() => {
    if (!map || typeof window === 'undefined' || !window.google?.maps) return;
    const entries: Array<{ circle: google.maps.Circle; lat: number }> = [];
    const currentZoom = map.getZoom();

    for (const item of items) {
      if (item.lat === null || item.lng === null) continue;
      if (item.layer === 'adopt' && item.source === 'rescuegroups') continue;

      const isActive = selectedItem?.id === item.id || highlightedId === item.id;
      const privacyColor = getPinColor(item.layer);
      const areaCircle = new window.google.maps.Circle({
        map,
        center: { lat: item.lat, lng: item.lng },
        radius: getVisiblePrivacyCircleRadiusMeters(item.lat, currentZoom, HALF_MILE_METERS),
        fillColor: privacyColor,
        fillOpacity: isActive ? 0.34 : 0.24,
        strokeColor: privacyColor,
        strokeOpacity: isActive ? 0.95 : 0.85,
        strokeWeight: isActive ? 2.5 : 2,
        clickable: true,
        zIndex: isActive ? 40 : 5,
      });
      areaCircle.addListener('click', () => onSelectItem(item));
      entries.push({ circle: areaCircle, lat: item.lat });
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
  }, [map, items, selectedItem, highlightedId, onSelectItem]);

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
  onSelectItem,
  onGoogleGeocodeReady,
  compactMobile = false,
}: UnifiedPetMapCanvasProps) {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '';

  if (!apiKey) {
    return (
      <div className="w-full h-full bg-[#FAF6F0] flex flex-col items-center justify-center p-6 text-center">
        <p className="text-sm font-bold text-[#8B5E3C]">Interactive map unavailable (missing Google Maps key).</p>
        <p className="text-xs text-[#7A6B5E] mt-1">Browse the synced listings directly below.</p>
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey}>
      <Map
        defaultCenter={searchCoords || US_CENTER}
        defaultZoom={searchCoords ? 10 : 4}
        maxZoom={PRIVACY_MAX_ZOOM}
        gestureHandling="cooperative"
        disableDefaultUI={false}
        streetViewControl={!compactMobile}
        mapTypeControl={!compactMobile}
        fullscreenControl={!compactMobile}
        zoomControl={true}
        className="w-full h-full"
      >
        <MapViewportController
          items={items}
          searchCoords={searchCoords}
          searchRadiusMiles={searchRadiusMiles}
          selectedItem={selectedItem}
          highlightedId={highlightedId}
          onSelectItem={onSelectItem}
          onGoogleGeocodeReady={onGoogleGeocodeReady}
        />

        {items.map((item) => {
          if (item.lat === null || item.lng === null) return null;
          const isSelected = selectedItem?.id === item.id || highlightedId === item.id;
          const isRoundBadge = item.layer === 'lost' || item.layer === 'sitter';
          const iconWidth = isRoundBadge ? (isSelected ? 38 : 32) : isSelected ? 36 : 30;
          const iconHeight = isRoundBadge ? (isSelected ? 38 : 32) : isSelected ? 42 : 36;
          return (
            <Marker
              key={item.id}
              position={{ lat: item.lat, lng: item.lng }}
              onClick={() => onSelectItem(item)}
              zIndex={isSelected ? 500 : 10}
              icon={{
                url: getMarkerSvgUrl(item.layer, isSelected),
                scaledSize: (typeof window !== 'undefined' && window.google?.maps?.Size
                  ? new window.google.maps.Size(iconWidth, iconHeight)
                  : undefined),
                anchor: (typeof window !== 'undefined' && window.google?.maps?.Point
                  ? new window.google.maps.Point(
                      Math.round(iconWidth / 2),
                      isRoundBadge ? Math.round(iconHeight / 2) : iconHeight
                    )
                  : undefined),
              }}
            />
          );
        })}

        {selectedItem && selectedItem.lat !== null && selectedItem.lng !== null && (
          <InfoWindow
            position={{ lat: selectedItem.lat, lng: selectedItem.lng }}
            onCloseClick={() => onSelectItem(null)}
          >
            <div className="max-w-[230px] p-1 text-left font-sans" data-testid="unified-map-infowindow">
              {selectedItem.photo && (
                <img
                  src={selectedItem.photo}
                  alt={selectedItem.title}
                  className="w-full h-24 object-cover rounded-lg mb-2 border border-gray-200"
                />
              )}
              <div className="flex items-center justify-between gap-1.5 mb-1">
                <span
                  className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full text-white ${
                    selectedItem.layer === 'lost'
                      ? 'bg-red-600'
                      : selectedItem.layer === 'adopt'
                      ? 'bg-emerald-600'
                      : 'bg-blue-600'
                  }`}
                >
                  {selectedItem.layer === 'lost'
                    ? selectedItem.petType === 'found'
                      ? 'Found Pet'
                      : 'Lost Pet'
                    : selectedItem.layer === 'adopt'
                    ? 'Adoptable'
                    : 'ID-checked Sitter'}
                </span>
                {selectedItem.distance !== null && (
                  <span className="text-[10px] font-bold text-[#6E6158]">
                    ~{selectedItem.distance.toFixed(1)} mi
                  </span>
                )}
              </div>

              <h4 className="font-extrabold text-sm text-[#191919] truncate">{selectedItem.title}</h4>
              <p className="text-[11px] text-[#5B4F45] flex items-center gap-1 mt-0.5 truncate">
                <MapPin className="w-3 h-3 text-[#8B5E3C] shrink-0" />
                <span>{selectedItem.city}</span>
              </p>

              {(selectedItem.layer === 'sitter' || selectedItem.layer === 'lost') && (
                <p className="text-[10px] text-[#7A6B5E] mt-0.5">
                  Approximate area (~0.5 mi radius shown)
                </p>
              )}

              {selectedItem.layer === 'adopt' && (
                <div className="mt-1 space-y-0.5 text-[10px] text-[#5B4F45]">
                  {selectedItem.shelterName && (
                    <p className="font-bold text-[#8B5E3C] flex items-center gap-1 truncate">
                      <Building2 className="w-3 h-3 shrink-0" /> {selectedItem.shelterName}
                    </p>
                  )}
                  {selectedItem.source === 'rescuegroups' && (
                    <p className="text-[10px] font-semibold text-amber-800">
                      via RescueGroups Partner
                    </p>
                  )}
                  <p className="text-[#7A6B5E]">{formatUpdatedAgo(selectedItem.updatedAt)}</p>
                  {selectedItem.trackerImageUrl && (
                    <img src={selectedItem.trackerImageUrl} width={0} height={0} alt="" aria-hidden="true" className="hidden" />
                  )}
                </div>
              )}

              {selectedItem.layer === 'sitter' && selectedItem.isIdChecked && (
                <p className="text-[10px] font-bold text-emerald-700 flex items-center gap-1 mt-1">
                  <ShieldCheck className="w-3 h-3 shrink-0" /> ID-checked
                </p>
              )}

              <div className="mt-2.5">
                {selectedItem.externalHref ? (
                  <a
                    href={selectedItem.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="unified-map-infowindow-cta"
                    className="w-full inline-flex items-center justify-center gap-1 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs py-1.5 px-3 rounded-lg no-underline transition-colors"
                  >
                    <span>{selectedItem.actionLabel}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ) : (
                  <Link
                    href={selectedItem.href}
                    data-testid="unified-map-infowindow-cta"
                    className="w-full inline-flex items-center justify-center gap-1 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs py-1.5 px-3 rounded-lg no-underline transition-colors"
                  >
                    <span>{selectedItem.actionLabel}</span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                )}
              </div>
            </div>
          </InfoWindow>
        )}
      </Map>
    </APIProvider>
  );
}
