'use client';

import React, { useState, useEffect, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { APIProvider, Map, Marker, InfoWindow, useMap } from '@vis.gl/react-google-maps';
import { MapPin } from 'lucide-react';
import {
  HALF_MILE_METERS,
  PRIVACY_MAX_ZOOM,
  getRoundPrivacyBadgeSvgUrl,
  getVisiblePrivacyCircleRadiusMeters,
} from '@/lib/mapPrivacy';

export interface MapPet {
  id: string;
  pet_name: string;
  type: string;
  species: string;
  status: string;
  latitude?: number;
  longitude?: number;
  distance?: number;
  city?: string;
  zip_code?: string;
  photo_url?: string;
  [key: string]: unknown;
}

interface LostPetsMapProps {
  pets: MapPet[];
  searchCoords?: { lat: number, lng: number } | null;
  searchRadius?: string | number | null;
}

const getLostPetColor = (type: string, status: string) => {
  if (status === 'resolved') return '#10B981';
  return type === 'lost' ? '#DC2626' : '#EF4444';
};

const getMarkerIcon = (type: string, status: string, selected: boolean) => {
  return getRoundPrivacyBadgeSvgUrl(getLostPetColor(type, status), 'lost', selected);
};

function MapHandler({ searchCoords }: { searchCoords?: { lat: number, lng: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    if (searchCoords) {
      map.setCenter({ lat: searchCoords.lat, lng: searchCoords.lng });
      map.setZoom(11);
    } else {
      map.setCenter({ lat: 39.8283, lng: -98.5795 });
      map.setZoom(4);
    }
  }, [map, searchCoords]);
  return null;
}

function MapCircleHandler({
  searchCoords,
  searchRadius
}: {
  searchCoords?: { lat: number, lng: number } | null;
  searchRadius?: string | number | null;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map || !searchCoords) return;

    const distanceInMiles = typeof searchRadius === 'string' ? parseFloat(searchRadius) : (searchRadius || 0);
    if (isNaN(distanceInMiles) || distanceInMiles <= 0) return;

    const circle = new google.maps.Circle({
      strokeColor: "#8B5E3C",
      strokeOpacity: 0.8,
      strokeWeight: 2,
      fillColor: "#8B5E3C",
      fillOpacity: 0.12,
      map: map,
      center: { lat: searchCoords.lat, lng: searchCoords.lng },
      radius: distanceInMiles * 1609.34,
      clickable: false
    });

    return () => {
      circle.setMap(null);
    };
  }, [map, searchCoords, searchRadius]);

  return null;
}

function LostPetPrivacyCircles({
  pets,
  activePetId,
  onSelectPet,
}: {
  pets: MapPet[];
  activePetId?: string | null;
  onSelectPet: (pet: MapPet) => void;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map || typeof window === 'undefined' || !window.google?.maps) return;
    const entries: Array<{ circle: google.maps.Circle; lat: number }> = [];
    const currentZoom = map.getZoom();

    for (const pet of pets) {
      if (!pet.latitude || !pet.longitude) continue;
      const lat = Number(pet.latitude);
      const lng = Number(pet.longitude);
      const isActive = activePetId === pet.id;
      const color = getLostPetColor(pet.type, pet.status);
      const areaCircle = new window.google.maps.Circle({
        map,
        center: { lat, lng },
        radius: getVisiblePrivacyCircleRadiusMeters(lat, currentZoom, HALF_MILE_METERS),
        fillColor: color,
        fillOpacity: isActive ? 0.34 : 0.24,
        strokeColor: color,
        strokeOpacity: isActive ? 0.95 : 0.85,
        strokeWeight: isActive ? 2.5 : 2,
        clickable: true,
        zIndex: isActive ? 40 : 5,
      });
      areaCircle.addListener('click', () => onSelectPet(pet));
      entries.push({ circle: areaCircle, lat });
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
  }, [map, pets, activePetId, onSelectPet]);

  return null;
}

const emptySubscribe = () => () => {};

export default function LostPetsMap({ pets, searchCoords, searchRadius }: LostPetsMapProps) {
  const router = useRouter();
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const [activePet, setActivePet] = useState<MapPet | null>(null);
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '';

  if (!isClient) {
    return (
      <div className="w-full h-full bg-[#F5EDE4] flex items-center justify-center rounded-2xl border border-[#E8D5C0]">
        <div className="text-[#8B5E3C] font-medium text-sm">Loading map...</div>
      </div>
    );
  }

  if (!apiKey) {
    return (
      <div className="w-full h-full bg-[#F5EDE4] flex flex-col items-center justify-center p-6 rounded-2xl border border-[#E8D5C0] text-center">
        <span className="text-[#8B5E3C] font-black text-base mb-1">Google Maps API Key Missing</span>
        <span className="text-[#8B7E7D] text-xs">Please set NEXT_PUBLIC_GOOGLE_MAPS_API_KEY to render the interactive lost pets map.</span>
      </div>
    );
  }

  const defaultCenter = searchCoords
    ? { lat: searchCoords.lat, lng: searchCoords.lng }
    : { lat: 39.8283, lng: -98.5795 };
  
  const defaultZoom = searchCoords ? 11 : 4;

  return (
    <div className="w-full h-full relative rounded-2xl overflow-hidden border border-[#E8D5C0] shadow-sm">
      <APIProvider apiKey={apiKey}>
        <Map
          defaultCenter={defaultCenter}
          defaultZoom={defaultZoom}
          maxZoom={PRIVACY_MAX_ZOOM}
          gestureHandling="cooperative"
          disableDefaultUI={false}
          className="w-full h-full"
        >
          <MapHandler searchCoords={searchCoords} />
          <MapCircleHandler searchCoords={searchCoords} searchRadius={searchRadius} />
          <LostPetPrivacyCircles
            pets={pets}
            activePetId={activePet?.id ?? null}
            onSelectPet={setActivePet}
          />
          {pets.map((pet) => {
            if (!pet.latitude || !pet.longitude) return null;
            const isSelected = activePet?.id === pet.id;
            const badgeSize = isSelected ? 38 : 32;
            const halfSize = Math.round(badgeSize / 2);
            return (
              <Marker
                key={pet.id}
                position={{ lat: pet.latitude, lng: pet.longitude }}
                onClick={() => setActivePet(pet)}
                zIndex={isSelected ? 500 : 10}
                icon={{
                  url: getMarkerIcon(pet.type, pet.status, isSelected),
                  scaledSize: { width: badgeSize, height: badgeSize } as unknown as google.maps.Size,
                  anchor: { x: halfSize, y: halfSize } as unknown as google.maps.Point,
                }}
              />
            );
          })}

          {activePet && activePet.latitude && activePet.longitude && (
            <InfoWindow
              position={{ lat: activePet.latitude, lng: activePet.longitude }}
              onCloseClick={() => setActivePet(null)}
            >
              <div style={{ fontFamily: 'inherit', padding: '4px 2px', maxWidth: 200 }}>
                {activePet.photo_url && (
                  <img
                    src={activePet.photo_url}
                    alt={activePet.pet_name}
                    style={{ width: '100%', height: 100, objectFit: 'cover', borderRadius: 8, marginBottom: 8 }}
                  />
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4 }}>
                  <div style={{ fontWeight: 800, fontSize: 15, color: '#3B2410', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 120 }}>
                    {activePet.pet_name || 'Unknown Pet'}
                  </div>
                  <span style={{
                    fontSize: 10,
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: 4,
                    background: activePet.status === 'resolved' ? '#10B981' : activePet.type === 'lost' ? '#EF4444' : '#3B82F6',
                    color: 'white',
                    textTransform: 'uppercase'
                  }}>
                    {activePet.status === 'resolved' ? 'Resolved' : activePet.type}
                  </span>
                </div>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#4A3E3D', marginBottom: 8, display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <MapPin style={{ width: 14, height: 14, color: '#8B5E3C' }} /> {activePet.city}
                </div>
                <button
                  onClick={() => router.push(`/lost-pets/${activePet.id}`)}
                  style={{
                    width: '100%',
                    background: '#8B5E3C',
                    color: 'white',
                    border: 'none',
                    borderRadius: 8,
                    padding: '8px 12px',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  View Details
                </button>
              </div>
            </InfoWindow>
          )}
        </Map>
      </APIProvider>
    </div>
  );
}
