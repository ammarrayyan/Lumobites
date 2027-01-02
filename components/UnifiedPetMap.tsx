'use client';

import { formatEventWhen } from '@/lib/eventFormat';
import CityEventsPanel from '@/components/CityEventsPanel';
import { isUsPlaceLabel } from '@/lib/usStates';
import HappyEndingsStrip from '@/components/HappyEndingsStrip';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { formatDistanceToNow } from 'date-fns';
import {
  Search,
  MapPin,
  LocateFixed,
  RefreshCw,
  ShieldCheck,
  Building2,
  ArrowRight,
  ExternalLink,
  PawPrint,
  Scan,
  Sparkles,
  Camera,
  X,
  MessageSquare,
  Star,
} from 'lucide-react';
import type { MapLayerType, UnifiedMapListing } from '@/app/api/map/listings/route';
import UnifiedMapFilterPanel from '@/components/UnifiedMapFilterPanel';
import UnifiedMapLegendChips from '@/components/UnifiedMapLegendChips';
import { UNIFIED_MAP_COLORS } from '@/lib/unifiedMapStyle';
import ScrollToTopButton from '@/components/ScrollToTopButton';
import AiLimitModal from '@/components/AiLimitModal';
import type {
  PhotoSearchMode,
  PublicAdoptVisualMatch,
  PublicPhotoMatchPet,
} from '@/components/HomePhotoSearchModal';
import { getSessionAuthHeaders, getSignedInUserEmail } from '@/lib/authHelper';
import {
  filterUnifiedMapItem,
  INITIAL_UNIFIED_MAP_FILTERS,
  type UnifiedMapFiltersState,
} from '@/lib/unifiedMapFilters';

const UnifiedPetMapCanvas = dynamic(() => import('@/components/UnifiedPetMapCanvas'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full bg-[#FAF6F0] flex items-center justify-center text-xs font-bold text-[#8B5E3C]">
      Loading interactive map...
    </div>
  ),
});

const LazyHomeSitterModal = dynamic(() => import('@/components/HomeSitterModal'), { ssr: false });
const LazyChatModal = dynamic(() => import('@/components/ChatModal'), { ssr: false });
const LazyPartnerReviewsListModal = dynamic(() => import('@/components/PartnerReviewsListModal'), { ssr: false });
const LazyHomePhotoSearchModal = dynamic(() => import('@/components/HomePhotoSearchModal'), { ssr: false });
const LazyAdoptionLifestyleModal = dynamic(() => import('@/components/AdoptionLifestyleModal'), { ssr: false });

const PENDING_HOME_ACTION_KEY = 'lumo_pending_home_map_action';

export type ActiveLayerFilter = 'all' | MapLayerType;

export interface UnifiedPetMapProps {
  /** Extra Phase 2 filter bar rendered above the map when enabled */
  renderFilterPanel?: (ctx: {
    activeLayer: ActiveLayerFilter;
    allItems: UnifiedMapListing[];
    filteredItems: UnifiedMapListing[];
  }) => React.ReactNode;
  /** Optional predicate applied identically to BOTH map pins and the synced list below */
  itemFilterPredicate?: (item: UnifiedMapListing) => boolean;
  initialRadius?: number;
  initialLayer?: ActiveLayerFilter;
  /** Lock map onto one layer (e.g. 'adopt' on /adoption) and hide layer switcher chips */
  lockedLayer?: MapLayerType;
  /** Toggle map canvas visibility while keeping filter bar & synced list active */
  mapVisible?: boolean;
  /** Extra toolbar controls placed beside Search / Use My Location */
  toolbarExtra?: React.ReactNode;
  /** Fetch local Lumo Bites shelter adoptables immediately before a location search */
  includeLocalAdoptBeforeSearch?: boolean;
  /** Optional id for the top search/filter bar (used by floating Filter Pets scroll) */
  filterBarId?: string;
  /** Custom results renderer below/beside the map using the exact same filtered visibleItems */
  renderResultsList?: (ctx: {
    visibleItems: UnifiedMapListing[];
    isLoading: boolean;
    isLoadingRg: boolean;
    hasSearched: boolean;
    selectedItem: UnifiedMapListing | null;
    onSelectItem: (item: UnifiedMapListing) => void;
    activeLocationLabel: string;
    filters: UnifiedMapFiltersState;
    resetFilters: () => void;
  }) => React.ReactNode;
  enableFilterPanel?: boolean;
  layout?: 'desktop' | 'mobile';
  mobileActions?: React.ReactNode;
  /** Mobile map-first layout: the primary action floated over the map (e.g. Report Lost/Found). */
  mobileFloatingCta?: React.ReactNode;
  /** Mobile map-first layout: extra links shown at the bottom of the Filters & list sheet. */
  mobileSheetFooter?: React.ReactNode;
  initialPhotoOpen?: boolean;
  initialPhotoMode?: PhotoSearchMode;
  initialLifestyleOpen?: boolean;
}

// TEMPORARY: show outside RescueGroups pets on the "All" tab too, so the map looks fuller while
// there are few lost pets and sitters. Set to false to go back to "Adopt tab only".
const SHOW_RESCUEGROUPS_ON_ALL = true;
const layerUsesRescueGroups = (layer: string) =>
  layer === 'adopt' || (SHOW_RESCUEGROUPS_ON_ALL && layer === 'all');

export default function UnifiedPetMap({
  renderFilterPanel,
  itemFilterPredicate,
  initialRadius = 25,
  initialLayer = 'all',
  lockedLayer,
  mapVisible = true,
  toolbarExtra,
  includeLocalAdoptBeforeSearch = false,
  filterBarId,
  renderResultsList,
  enableFilterPanel = true,
  layout = 'desktop',
  mobileActions,
  mobileFloatingCta,
  mobileSheetFooter,
  initialPhotoOpen = false,
  initialPhotoMode = 'lost',
  initialLifestyleOpen = false,
}: UnifiedPetMapProps) {
  const router = useRouter();
  const isMobileLayout = layout === 'mobile';
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  // Pet events found online for the searched city (saved list; AI search runs only when someone taps the button).
  const [cityEventCount, setCityEventCount] = useState(0);
  const [showMobileAi, setShowMobileAi] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapStageRef = useRef<HTMLDivElement | null>(null);
  const [mapInView, setMapInView] = useState(Boolean(lockedLayer));
  const [sitterModalState, setSitterModalState] = useState<{
    item: UnifiedMapListing;
    mode: 'profile' | 'book';
  } | null>(null);
  const [adoptChatPet, setAdoptChatPet] = useState<UnifiedMapListing | null>(null);
  const [shelterReviewsTarget, setShelterReviewsTarget] = useState<{ id: string; name: string } | null>(null);
  const [currentUserEmail, setCurrentUserEmail] = useState('');
  const [isKnownSitter, setIsKnownSitter] = useState(false);

  useEffect(() => {
    const consumePendingAction = () => {
      const email = getSignedInUserEmail();
      setCurrentUserEmail(email);
      if (typeof window === 'undefined') return;
      setIsKnownSitter(Boolean(email && window.localStorage.getItem('lumo_sitter_id')));
      try {
        const raw = window.sessionStorage.getItem(PENDING_HOME_ACTION_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as { type?: 'book_sitter' | 'ask_adopt'; item?: UnifiedMapListing };
        if (!parsed?.item) return;
        window.sessionStorage.removeItem(PENDING_HOME_ACTION_KEY);
        if (parsed.type === 'book_sitter') {
          setSitterModalState({ item: parsed.item, mode: 'book' });
        } else if (parsed.type === 'ask_adopt') {
          setAdoptChatPet(parsed.item);
        }
      } catch {
        // Ignore malformed pending session state
      }
    };

    const t = window.setTimeout(consumePendingAction, 0);
    window.addEventListener('lumo-pro-update', consumePendingAction);
    window.addEventListener('lumo-auth-changed', consumePendingAction);
    window.addEventListener('storage', consumePendingAction);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('lumo-pro-update', consumePendingAction);
      window.removeEventListener('lumo-auth-changed', consumePendingAction);
      window.removeEventListener('storage', consumePendingAction);
    };
  }, []);

  const triggerSignInAndReturn = useCallback((type: 'book_sitter' | 'ask_adopt', item: UnifiedMapListing) => {
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(PENDING_HOME_ACTION_KEY, JSON.stringify({ type, item }));
      } catch {
        // Ignore quota errors
      }
      window.dispatchEvent(new Event('lumo-open-signin'));
    }
  }, []);

  const handleOpenAdoptChat = useCallback(
    (item: UnifiedMapListing) => {
      const email = getSignedInUserEmail();
      if (!email) {
        triggerSignInAndReturn('ask_adopt', item);
        return;
      }
      setCurrentUserEmail(email);
      setAdoptChatPet(item);
    },
    [triggerSignInAndReturn]
  );

  const handleUnifiedActionItem = useCallback(
    (item: UnifiedMapListing) => {
      if (item.layer === 'sitter') {
        setSitterModalState({ item, mode: 'profile' });
        return;
      }
      if (item.layer === 'adopt') {
        if (item.source === 'rescuegroups' || item.externalHref) {
          if (typeof window !== 'undefined') {
            window.open(item.href, '_blank', 'noopener,noreferrer');
          }
          return;
        }
        handleOpenAdoptChat(item);
        return;
      }
      router.push(item.href);
    },
    [handleOpenAdoptChat, router]
  );

  const [activeLayerState, setActiveLayer] = useState<ActiveLayerFilter>(lockedLayer ?? initialLayer);
  const [prevInitialLayer, setPrevInitialLayer] = useState<ActiveLayerFilter>(initialLayer);
  const activeLayer: ActiveLayerFilter = lockedLayer ?? activeLayerState;
  const [filters, setFilters] = useState<UnifiedMapFiltersState>(() => ({
    ...INITIAL_UNIFIED_MAP_FILTERS,
    distanceMiles: Math.min(100, initialRadius),
  }));
  const [searchInput, setSearchInput] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const [searchCoords, setSearchCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [activeLocationLabel, setActiveLocationLabel] = useState('');
  const [locationDeclined, setLocationDeclined] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingRg, setIsLoadingRg] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const [requestedRadius, setRequestedRadius] = useState<number>(Math.min(100, initialRadius));
  const [appliedRadius, setAppliedRadius] = useState<number>(Math.min(100, initialRadius));
  const [widenedFrom, setWidenedFrom] = useState<number | null>(null);
  const [baseItems, setBaseItems] = useState<UnifiedMapListing[]>([]);
  const [rgItems, setRgItems] = useState<UnifiedMapListing[]>([]);
  const [selectedItem, setSelectedItem] = useState<UnifiedMapListing | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [rgLoadedKey, setRgLoadedKey] = useState<string | null>(null);
  const [showMobileBackToMap, setShowMobileBackToMap] = useState(false);

  if (prevInitialLayer !== initialLayer) {
    setPrevInitialLayer(initialLayer);
    if (!lockedLayer) {
      setActiveLayer(initialLayer);
      setSelectedItem(null);
      if (initialLayer !== 'adopt') {
        setRgItems([]);
        setRgLoadedKey(null);
      }
    }
  }

  // Unified plain-language AI search state (homepage only, hidden when lockedLayer is set)
  const [aiQuery, setAiQuery] = useState('');
  const [isAiSearching, setIsAiSearching] = useState(false);
  const [aiMatchedIds, setAiMatchedIds] = useState<string[]>([]);
  const [aiSearchActive, setAiSearchActive] = useState(false);
  const [aiRequestedLabel, setAiRequestedLabel] = useState<string | null>(null);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [isAiLimitOpen, setIsAiLimitOpen] = useState(false);
  const [aiLimitReason, setAiLimitReason] = useState<string | null>(null);
  const [aiLimitIsPro, setAiLimitIsPro] = useState<boolean | undefined>(undefined);
  const [isPhotoSearchOpen, setIsPhotoSearchOpen] = useState(initialPhotoOpen);
  const [isLifestyleOpen, setIsLifestyleOpen] = useState(initialLifestyleOpen);
  const [photoSearchMode, setPhotoSearchMode] = useState<PhotoSearchMode>(initialPhotoMode);
  const [lostChatPet, setLostChatPet] = useState<PublicPhotoMatchPet | null>(null);
  const prevInitialPhotoRef = useRef(initialPhotoOpen);
  const prevInitialPhotoModeRef = useRef(initialPhotoMode);
  const prevInitialLifestyleRef = useRef(initialLifestyleOpen);
  useEffect(() => {
    const [city, state] = activeLocationLabel.split(',').map((p) => p.trim());
    if (!city || city === 'your area' || city === 'Not set') return;
    let cancelled = false;
    (async () => {
      try {
        const qs = new URLSearchParams({ city, state: state || '' });
        const res = await fetch(`/api/events/city?${qs.toString()}`, { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const json = await res.json();
        setCityEventCount(Array.isArray(json.events) ? json.events.length : 0);
      } catch {
        // ignore: the chip just stays hidden
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeLocationLabel, hasSearched, activeLayer]);

  useEffect(() => {
    if (initialLifestyleOpen && !prevInitialLifestyleRef.current) {
      setIsLifestyleOpen(true);
    }
    prevInitialLifestyleRef.current = initialLifestyleOpen;
  }, [initialLifestyleOpen]);
  useEffect(() => {
    if (initialPhotoOpen && !prevInitialPhotoRef.current) {
      setPhotoSearchMode(initialPhotoMode);
      setIsPhotoSearchOpen(true);
    } else if (initialPhotoMode !== prevInitialPhotoModeRef.current && initialPhotoOpen) {
      setPhotoSearchMode(initialPhotoMode);
    }
    prevInitialPhotoRef.current = initialPhotoOpen;
    prevInitialPhotoModeRef.current = initialPhotoMode;
  }, [initialPhotoOpen, initialPhotoMode]);

  const handlePhotoMatchesFound = useCallback((found: PublicPhotoMatchPet[]) => {
    if (!Array.isArray(found) || found.length === 0) return;
    const matchIds = found.map((m) => `lost-${m.id}`);
    const matchListings: UnifiedMapListing[] = found.map((m) => ({
      id: `lost-${m.id}`,
      layer: 'lost',
      title: m.pet_name || `${m.type === 'found' ? 'Found' : 'Lost'} ${m.species || 'Pet'}`,
      subtitle: `${m.type === 'found' ? 'Found' : 'Lost'} ${m.species || 'pet'} • ${m.city}`,
      species: (m.species || 'other').toLowerCase(),
      petType: m.type === 'found' ? 'found' : 'lost',
      status: m.status || 'active',
      city: m.city || 'Nearby',
      lat: m.latitude,
      lng: m.longitude,
      distance: m.distance,
      photo: m.photos?.[0] || m.photo_url || '',
      href: `/lost-pets/${m.id}`,
      actionLabel: 'I saw this pet',
      updatedAt: m.date_lost_found || m.created_at || null,
      createdAt: m.created_at || null,
      dateLostFound: m.date_lost_found || m.created_at || null,
      isApproximateLocation: true,
    }));

    setBaseItems((prev) => {
      const merged = new Map<string, UnifiedMapListing>();
      for (const item of prev) {
        if (item?.id) merged.set(item.id, item);
      }
      for (const m of matchListings) {
        merged.set(m.id, m);
      }
      return Array.from(merged.values());
    });
    setMapInView(true);
    setHasSearched(true);
    if (!lockedLayer) {
      setActiveLayer('lost');
    }
    setFilters((prev) => ({
      ...prev,
      lostSpecies: 'all',
      lostType: 'all',
    }));
    setAiMatchedIds(matchIds);
    setAiSummary(`Showing ${found.length} possible photo match${found.length === 1 ? '' : 'es'} on map`);
    setSelectedItem(matchListings[0] || null);
  }, [lockedLayer]);

  const handleAdoptPhotoMatchesFound = useCallback((matches: PublicAdoptVisualMatch[]) => {
    if (!Array.isArray(matches) || matches.length === 0) return;
    const matchIds = matches.map((m) => `adopt-${m.pet.id}`);
    const matchListings: UnifiedMapListing[] = matches.map((m) => ({
      id: `adopt-${m.pet.id}`,
      layer: 'adopt',
      title: m.pet.name,
      subtitle: `${m.pet.breed || m.pet.species || 'Pet'} • ${m.pet.shelter_name || 'Local Rescue'}`,
      species: (m.pet.species || 'other').toLowerCase(),
      status: 'available',
      city: m.pet.city || 'Local Rescue',
      lat: m.pet.lat ?? null,
      lng: m.pet.lng ?? null,
      distance: null,
      photo: m.pet.photo && m.pet.photo !== '/placeholder-pet.png' ? m.pet.photo : '',
      photoUrls: m.pet.photo && m.pet.photo !== '/placeholder-pet.png' ? [m.pet.photo] : [],
      href: `/adoption?pet=${m.pet.id}`,
      actionLabel: 'Meet this pet',
      updatedAt: new Date().toISOString(),
      isApproximateLocation: true,
      shelterName: m.pet.shelter_name || 'Local Rescue',
      shelterId: m.pet.shelter_id,
      source: 'lumo_bites',
      age: m.pet.age,
      size: m.pet.size,
      sex: m.pet.sex,
      breed: m.pet.breed,
    }));

    setBaseItems((prev) => {
      const merged = new Map<string, UnifiedMapListing>();
      for (const item of prev) {
        if (item?.id) merged.set(item.id, item);
      }
      for (const m of matchListings) {
        merged.set(m.id, m);
      }
      return Array.from(merged.values());
    });
    setMapInView(true);
    setHasSearched(true);
    if (!lockedLayer) {
      setActiveLayer('adopt');
    }
    setFilters((prev) => ({
      ...prev,
      adoptSpecies: 'all',
      adoptAge: 'all',
      adoptSize: 'all',
      adoptSex: 'all',
    }));
    setAiMatchedIds(matchIds);
    setAiSummary(
      `Showing ${matches.length} possible adoptable match${matches.length === 1 ? '' : 'es'} on map`
    );
    setSelectedItem(matchListings[0] || null);
  }, [lockedLayer]);

  // RescueGroups items exist ONLY while the Adopt layer is active; All/Lost/Sitters see baseItems only.
  // Dedupe defensively by ID across baseItems + rgItems so no card or marker can repeat.
  const rawItems = useMemo(() => {
    const merged = layerUsesRescueGroups(activeLayer) ? [...baseItems, ...rgItems] : baseItems;
    const seen = new Map<string, UnifiedMapListing>();
    for (const item of merged) {
      if (item && item.id && !seen.has(item.id)) {
        seen.set(item.id, item);
      }
    }
    return Array.from(seen.values());
  }, [activeLayer, baseItems, rgItems]);

  const baseItemsRef = useRef<UnifiedMapListing[]>(baseItems);
  useEffect(() => {
    baseItemsRef.current = baseItems;
  }, [baseItems]);

  const filtersRef = useRef<UnifiedMapFiltersState>(filters);
  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);

  const lastQueryRef = useRef<{
    lat: number | null;
    lng: number | null;
    q: string;
    radius: number;
    autoWiden: boolean;
  } | null>(null);
  const baseQueryRef = useRef<{
    lat: number | null;
    lng: number | null;
    q: string;
    radius: number;
    autoWiden: boolean;
  } | null>(null);
  const baseMetaRef = useRef<{ appliedRadius: number; widenedFrom: number | null } | null>(null);
  const baseLocationKeyRef = useRef<string | null>(null);
  const rgCacheRef = useRef<
    Map<
      string,
      { items: UnifiedMapListing[]; appliedRadius: number; widenedFrom: number | null }
    >
  >(new Map());
  const requestSeqRef = useRef(0);

  const buildQueryKey = useCallback(
    (opts: {
      lat?: number | null;
      lng?: number | null;
      q?: string;
      radius?: number;
      adoptFilters?: {
        species?: string;
        age?: string;
        size?: string;
        sex?: string;
      };
    }) => {
      const r = Math.min(100, Math.max(5, opts.radius ?? requestedRadius));
      const latPart = opts.lat != null ? opts.lat.toFixed(3) : 'none';
      const lngPart = opts.lng != null ? opts.lng.toFixed(3) : 'none';
      const qPart = (opts.q || '').trim().toLowerCase();
      const af = opts.adoptFilters ?? {
        species: filtersRef.current.adoptSpecies,
        age: filtersRef.current.adoptAge,
        size: filtersRef.current.adoptSize,
        sex: filtersRef.current.adoptSex,
      };
      const fPart = [af.species || 'all', af.age || 'all', af.size || 'all', af.sex || 'all']
        .map((v) => v.toLowerCase())
        .join('|');
      return `${latPart}|${lngPart}|${qPart}|${r}|${fPart}`;
    },
    [requestedRadius]
  );

  const googleGeocodeRef = useRef<
    ((query: string) => Promise<{ lat: number; lng: number; label: string } | null>) | null
  >(null);

  // Lazy-load Google Maps chunk:
  // - desktop: when container enters view (150px margin)
  // - mobile: shortly after the home screen opens (it is a fixed full-screen map) or on search / location / tap
  useEffect(() => {
    if (mapInView) return;
    const targetEl = isMobileLayout ? mapStageRef.current : containerRef.current;
    if (!(targetEl instanceof Element) || typeof IntersectionObserver === 'undefined') {
      if (!isMobileLayout) queueMicrotask(() => setMapInView(true));
      return;
    }

    if (!isMobileLayout) {
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setMapInView(true);
            observer.disconnect();
          }
        },
        { rootMargin: '150px 0px', threshold: 0.01 }
      );
      observer.observe(targetEl);
      return () => observer.disconnect();
    }

    // Map-first phone home: the page no longer scrolls, so the map loads right away
    // (a short delay keeps the first paint fast).
    const t = window.setTimeout(() => setMapInView(true), 600);
    return () => window.clearTimeout(t);
  }, [isMobileLayout, mapInView]);

  // Show floating "↑ Map" pill on mobile after scrolling past the map stage
  useEffect(() => {
    if (!isMobileLayout || typeof window === 'undefined') return;

    const updateBackToMap = () => {
      const mapEl = mapStageRef.current;
      if (!mapEl) {
        setShowMobileBackToMap(false);
        return;
      }
      const rect = mapEl.getBoundingClientRect();
      setShowMobileBackToMap(rect.bottom < 80);
    };

    updateBackToMap();
    window.addEventListener('scroll', updateBackToMap, { passive: true });
    window.addEventListener('resize', updateBackToMap, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateBackToMap);
      window.removeEventListener('resize', updateBackToMap);
    };
  }, [isMobileLayout, hasSearched, rawItems.length]);

  const fetchListings = useCallback(
    async (opts: {
      lat?: number | null;
      lng?: number | null;
      q?: string;
      radius?: number;
      autoWiden?: boolean;
      includeRescueGroups?: boolean;
      includeResolved?: boolean;
      adoptFilters?: {
        species?: string;
        age?: string;
        size?: string;
        sex?: string;
      };
    }) => {
      const r = Math.min(100, Math.max(5, opts.radius ?? requestedRadius));
      const qTrim = (opts.q || '').trim();
      if (opts.lat == null && opts.lng == null && !qTrim) {
        if (includeLocalAdoptBeforeSearch) {
          const reqId = ++requestSeqRef.current;
          setIsLoading(true);
          try {
            const res = await fetch(`/api/map/listings?include_local_adopt=1&radius=${r}`, { headers: getSessionAuthHeaders() });
            if (reqId !== requestSeqRef.current) return;
            if (res.ok) {
              const data = await res.json();
              const nextItems: UnifiedMapListing[] = Array.isArray(data.items) ? data.items : [];
              setBaseItems(nextItems.filter((i) => i.source !== 'rescuegroups'));
              setRgItems([]);
              setHasSearched(false);
            }
          } catch (err) {
            console.warn('[UnifiedPetMap] initial local adopt fetch error:', err);
          } finally {
            if (reqId === requestSeqRef.current) {
              setIsLoading(false);
            }
          }
          return;
        }
        setBaseItems([]);
        setRgItems([]);
        setRgLoadedKey(null);
        setHasSearched(false);
        lastQueryRef.current = null;
        baseQueryRef.current = null;
        baseMetaRef.current = null;
        return;
      }

      const wantRg = opts.includeRescueGroups ?? layerUsesRescueGroups(activeLayer);
      const af = opts.adoptFilters ?? {
        species: filtersRef.current.adoptSpecies,
        age: filtersRef.current.adoptAge,
        size: filtersRef.current.adoptSize,
        sex: filtersRef.current.adoptSex,
      };
      const queryObj = {
        lat: opts.lat ?? null,
        lng: opts.lng ?? null,
        q: qTrim,
        radius: r,
        autoWiden: opts.autoWiden !== false,
      };
      const locationKey = `${queryObj.lat != null ? queryObj.lat.toFixed(3) : 'none'}|${queryObj.lng != null ? queryObj.lng.toFixed(3) : 'none'}|${qTrim.toLowerCase()}|${r}`;
      const isNewLocationOrRadius = baseLocationKeyRef.current !== locationKey;
      lastQueryRef.current = queryObj;
      if (!wantRg || !baseQueryRef.current || isNewLocationOrRadius) {
        baseQueryRef.current = queryObj;
      }

      const reqId = ++requestSeqRef.current;
      setIsLoading(true);
      setIsLoadingRg(wantRg);
      try {
        const params = new URLSearchParams();
        if (opts.lat != null && opts.lng != null) {
          params.set('lat', String(opts.lat));
          params.set('lng', String(opts.lng));
        }
        if (qTrim) {
          params.set('q', qTrim);
        }
        params.set('radius', String(r));
        params.set('auto_widen', opts.autoWiden === false ? '0' : '1');
        if (opts.includeResolved ?? filtersRef.current.showResolved) {
          params.set('include_resolved', '1');
        }
        if (wantRg) {
          params.set('include_rg', '1');
          if (af.species && af.species !== 'all') params.set('species', af.species);
          if (af.age && af.age !== 'all') params.set('age', af.age);
          if (af.size && af.size !== 'all') params.set('size', af.size);
          if (af.sex && af.sex !== 'all') params.set('sex', af.sex);
        }

        const res = await fetch(`/api/map/listings?${params.toString()}`, { headers: getSessionAuthHeaders() });
        if (reqId !== requestSeqRef.current) return;
        if (res.ok) {
          const data = await res.json();
          const fetchedRadius = Math.min(100, data.appliedRadius || r);
          const nextItems: UnifiedMapListing[] = Array.isArray(data.items) ? data.items : [];
          const requestedKey = buildQueryKey({
            lat: queryObj.lat,
            lng: queryObj.lng,
            q: queryObj.q,
            radius: r,
            adoptFilters: af,
          });
          const resolvedKey = buildQueryKey({
            lat: queryObj.lat,
            lng: queryObj.lng,
            q: queryObj.q,
            radius: fetchedRadius,
            adoptFilters: af,
          });
          lastQueryRef.current = { ...queryObj, radius: fetchedRadius };

          const nonRg = nextItems.filter((i) => i.source !== 'rescuegroups');
          if (wantRg) {
            const rgOnly = nextItems.filter((i) => i.source === 'rescuegroups');
            const entry = {
              items: rgOnly,
              appliedRadius: fetchedRadius,
              widenedFrom: data.widenedFrom ?? null,
            };
            rgCacheRef.current.set(requestedKey, entry);
            rgCacheRef.current.set(resolvedKey, entry);
            if (baseItemsRef.current.length === 0 || isNewLocationOrRadius) {
              setBaseItems(nonRg);
              baseLocationKeyRef.current = locationKey;
              baseQueryRef.current = { ...queryObj, radius: fetchedRadius };
              baseMetaRef.current = {
                appliedRadius: fetchedRadius,
                widenedFrom: data.widenedFrom ?? null,
              };
            }
            setRgLoadedKey(resolvedKey);
            setRgItems(rgOnly);
          } else {
            setBaseItems(nonRg);
            baseLocationKeyRef.current = locationKey;
            baseMetaRef.current = {
              appliedRadius: fetchedRadius,
              widenedFrom: data.widenedFrom ?? null,
            };
            baseQueryRef.current = { ...queryObj, radius: fetchedRadius };
            setRgItems([]);
            setRgLoadedKey(null);
          }

          setAppliedRadius(fetchedRadius);
          setFilters((prev) =>
            prev.distanceMiles === fetchedRadius ? prev : { ...prev, distanceMiles: fetchedRadius }
          );
          setWidenedFrom(data.widenedFrom ?? null);
          setHasSearched(true);
        }
      } catch (err) {
        console.warn('[UnifiedPetMap] Failed to load map listings:', err);
      } finally {
        if (reqId === requestSeqRef.current) {
          setIsLoading(false);
          setIsLoadingRg(false);
        }
      }
    },
    [requestedRadius, activeLayer, buildQueryKey, includeLocalAdoptBeforeSearch]
  );

  // Load initial local Lumo Bites shelter pets on /adoption before a location search
  useEffect(() => {
    if (!includeLocalAdoptBeforeSearch) return;
    queueMicrotask(() => {
      void fetchListings({ radius: initialRadius });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [includeLocalAdoptBeforeSearch]);

  // Only auto-use location if permission is ALREADY granted (never trigger an unprompted popup or assume a default city)
  const autoLocatedRef = useRef(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    // Run once only. fetchListings changes whenever the layer changes (AI search, tabs, cancel),
    // and re-running this would jump the map back to the person's current location.
    if (autoLocatedRef.current) return;
    autoLocatedRef.current = true;
    let active = true;

    const loadCoords = async (lat: number, lng: number) => {
      if (!active) return;
      setSearchCoords({ lat, lng });
      setActiveLocationLabel('your area');
      setMapInView(true);
      await fetchListings({ lat, lng, radius: requestedRadius });
    };

    if (Capacitor.isNativePlatform()) {
      Geolocation.checkPermissions()
        .then(async (status) => {
          if (!active) return;
          if (status.location === 'granted' || status.coarseLocation === 'granted') {
            const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 8000 });
            await loadCoords(pos.coords.latitude, pos.coords.longitude);
          } else if (status.location === 'denied') {
            setLocationDeclined(true);
          }
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }

    if (!navigator.permissions || !navigator.geolocation) return;
    navigator.permissions
      .query({ name: 'geolocation' as PermissionName })
      .then((status) => {
        if (!active) return;
        if (status.state === 'granted') {
          navigator.geolocation.getCurrentPosition(
            async (pos) => {
              await loadCoords(pos.coords.latitude, pos.coords.longitude);
            },
            () => {
              if (active) setLocationDeclined(true);
            },
            { maximumAge: 60000, timeout: 6000 }
          );
        } else if (status.state === 'denied') {
          setLocationDeclined(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [fetchListings, requestedRadius]);

  const handleCityAutocomplete = async (val: string) => {
    setSearchInput(val);
    if (val.trim().length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }
    try {
      const res = await fetch(`/api/city-board/autocomplete?input=${encodeURIComponent(val.trim())}`);
      if (res.ok) {
        const data = await res.json();
        const rawSuggestions: unknown[] = Array.isArray(data.suggestions) ? data.suggestions : [];
        const list = rawSuggestions
          .map((s) => {
            if (typeof s === 'string') return s;
            if (s && typeof s === 'object') {
              const obj = s as { description?: string; city?: string };
              return obj.description || obj.city || '';
            }
            return '';
          })
          .filter(Boolean)
          .slice(0, 5);
        setSuggestions(list);
        setShowSuggestions(list.length > 0);
      }
    } catch {
      setSuggestions([]);
    }
  };

  const runCityOrZipSearch = async (
    queryText?: string,
    overrideRadius?: number,
    overrideIncludeRg?: boolean
  ) => {
    const raw = (queryText ?? searchInput).trim();
    if (!raw) return;
    setMapInView(true);
    setShowSuggestions(false);
    setLocationDeclined(false);
    setSelectedItem(null);

    let lat: number | null = null;
    let lng: number | null = null;
    let label = raw;

    try {
      const geoRes = await fetch(`/api/petsitting/geocode?address=${encodeURIComponent(raw)}`);
      if (geoRes.ok) {
        const geoData = await geoRes.json();
        if (geoData.lat && geoData.lng) {
          lat = geoData.lat;
          lng = geoData.lng;
          label = [geoData.city, geoData.state].filter(Boolean).join(', ') || geoData.formatted_address || raw;
        }
      }
    } catch {
      // Fallback handled below
    }

    if (lat === null && googleGeocodeRef.current) {
      const fallback = await googleGeocodeRef.current(raw);
      if (fallback) {
        lat = fallback.lat;
        lng = fallback.lng;
        label = fallback.label;
      }
    }

    setSearchCoords(lat !== null && lng !== null ? { lat, lng } : null);
    setActiveLocationLabel(label);
    await fetchListings({
      lat,
      lng,
      q: raw,
      radius: overrideRadius ?? requestedRadius,
      includeRescueGroups: overrideIncludeRg,
    });
  };

  const handleAiSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = aiQuery.trim();
    if (!trimmed || isAiSearching) return;

    const signedInEmail = getSignedInUserEmail();
    if (!signedInEmail) {
      setAiLimitReason('Please sign in to use AI map search.');
      setAiLimitIsPro(undefined);
      setIsAiLimitOpen(true);
      return;
    }

    setIsAiSearching(true);
    setSelectedItem(null);
    try {
      const safeItems = rawItems.slice(0, 40).map((item) => ({
        id: item.id,
        layer: item.layer,
        title: item.title,
        subtitle: item.subtitle,
        species: item.species,
        petType: item.petType,
        age: item.age,
        size: item.size,
        sex: item.sex,
        city: item.city,
        distance: item.distance,
        shelterName: item.shelterName,
        serviceTypes: item.serviceTypes,
        sitterGender: item.sitterGender,
        ratePerNight: item.ratePerNight,
        avgRating: item.avgRating,
        isIdChecked: item.isIdChecked,
      }));

      const res = await fetch('/api/map/ai-search', {
        method: 'POST',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          query: trimmed,
          currentLocation: activeLocationLabel,
          items: safeItems,
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 401 || res.status === 429) {
        setAiLimitReason(data.error || 'AI search limit reached.');
        setAiLimitIsPro(typeof data.isPro === 'boolean' ? data.isPro : undefined);
        setIsAiLimitOpen(true);
        return;
      }

      if (!res.ok) {
        setAiSummary(data.error || 'Could not process AI search right now.');
        return;
      }

      const nextLayer: ActiveLayerFilter =
        data.layer === 'lost' || data.layer === 'adopt' || data.layer === 'sitter' || data.layer === 'all'
          ? data.layer
          : activeLayer;

      const patch = data.filterPatch && typeof data.filterPatch === 'object' ? data.filterPatch : {};
      const nextFilters: UnifiedMapFiltersState = {
        ...INITIAL_UNIFIED_MAP_FILTERS,
        distanceMiles: filtersRef.current.distanceMiles,
        ...patch,
      };
      filtersRef.current = nextFilters;
      setFilters(nextFilters);

      setActiveLayer(nextLayer);
      if (!layerUsesRescueGroups(nextLayer)) {
        setRgItems([]);
        setRgLoadedKey(null);
      }

      const matched = Array.isArray(data.matchedIds) ? data.matchedIds.map(String) : [];
      // The AI picked these from pets already on the map. Do not reload the list with stricter
      // server filters, or the picks disappear and the map shows "No dogs found".
      const loadedIds = new Set(rawItems.map((i) => i.id));
      const haveAllMatched = matched.length > 0 && matched.every((id: string) => loadedIds.has(id));
      const qLower = trimmed.toLowerCase();
      const wantsSitter = /\b(sitter|sitters|sitting|boarding|walking|walker|walkers|drop[- ]?in|overnight|daycare|care)\b/.test(qLower);
      const wantsDog = /\b(dog|dogs|puppy|puppies|lab|retriever|shepherd|terrier|beagle|hound|bulldog|poodle)\b/.test(qLower);
      const wantsCat = /\b(cat|cats|kitten|kittens|tabby|siamese|feline)\b/.test(qLower);
      const reqLabel = wantsSitter
        ? 'sitters'
        : wantsDog && !wantsCat
          ? 'dogs'
          : wantsCat && !wantsDog
            ? 'cats'
            : null;
      setAiSearchActive(true);
      setAiRequestedLabel(reqLabel);
      setAiMatchedIds(matched);
      setAiSummary(typeof data.summary === 'string' && data.summary ? data.summary : 'Map filters updated for your search.');

      const locQuery = typeof data.locationQuery === 'string' ? data.locationQuery.trim() : '';
      if (haveAllMatched) {
        // Keep the current area and the pets already loaded.
      } else if (locQuery) {
        setSearchInput(locQuery);
        await runCityOrZipSearch(locQuery, undefined, nextLayer === 'adopt');
      } else if (nextLayer === 'adopt' && hasSearched && (baseQueryRef.current ?? lastQueryRef.current)) {
        const q = (baseQueryRef.current ?? lastQueryRef.current)!;
        await fetchListings({
          ...q,
          includeRescueGroups: true,
          adoptFilters: {
            species: nextFilters.adoptSpecies,
            age: nextFilters.adoptAge,
            size: nextFilters.adoptSize,
            sex: nextFilters.adoptSex,
          },
        });
      }
    } catch {
      setAiSummary('Could not reach AI search right now.');
    } finally {
      setIsAiSearching(false);
    }
  };

  const handleUseMyLocation = async () => {
    setMapInView(true);
    setIsLocating(true);
    setLocationDeclined(false);

    const applyPosition = async (lat: number, lng: number) => {
      setSearchCoords({ lat, lng });
      let label = 'your area';
      try {
        const res = await fetch(`/api/petsitting/geocode?latlng=${lat},${lng}`);
        if (res.ok) {
          const d = await res.json();
          const cityLabel = [d.city, d.state].filter(Boolean).join(', ');
          if (cityLabel) {
            label = cityLabel;
            setSearchInput(cityLabel);
          }
        }
      } catch {
        // Keep 'your area'
      }
      setActiveLocationLabel(label);
      setIsLocating(false);
      await fetchListings({ lat, lng, radius: requestedRadius });
    };

    if (Capacitor.isNativePlatform()) {
      try {
        await Geolocation.requestPermissions();
        const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 8000 });
        await applyPosition(pos.coords.latitude, pos.coords.longitude);
        return;
      } catch {
        setIsLocating(false);
        setLocationDeclined(true);
        return;
      }
    }

    if (typeof window === 'undefined' || !navigator.geolocation) {
      setIsLocating(false);
      setLocationDeclined(true);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        await applyPosition(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        setIsLocating(false);
        setLocationDeclined(true);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const availableShelters = useMemo(() => {
    const names = new Set<string>();
    for (const item of rawItems) {
      if (item.layer === 'adopt' && item.shelterName) {
        names.add(item.shelterName);
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [rawItems]);

  // Filtered by Phase 2 layer filters + optional caller predicate -> drives BOTH map pins and list cards identically
  const itemsAfterExtraFilters = useMemo(() => {
    return rawItems.filter((item) => {
      if (enableFilterPanel && !filterUnifiedMapItem(item, filters, true)) {
        return false;
      }
      if (itemFilterPredicate && !itemFilterPredicate(item)) {
        return false;
      }
      return true;
    });
  }, [rawItems, enableFilterPanel, filters, itemFilterPredicate]);

  // While an AI search is active:
  // - With matchedIds, show only those matches (and never sitters for dog/cat-only queries).
  // - With 0 matchedIds on an active text AI search, return [] so it shows the empty state
  //   ("No dogs found near <place>") and NEVER falls back to sitters or all listings.
  const aiScopedItems = useMemo(() => {
    if (!aiSearchActive && aiMatchedIds.length === 0) return itemsAfterExtraFilters;
    if (aiSearchActive && aiMatchedIds.length === 0) return [];
    const matched = new Set(aiMatchedIds);
    return itemsAfterExtraFilters.filter((i) => {
      if (!matched.has(i.id)) return false;
      if ((aiRequestedLabel === 'dogs' || aiRequestedLabel === 'cats') && i.layer === 'sitter') {
        return false;
      }
      return true;
    });
  }, [itemsAfterExtraFilters, aiMatchedIds, aiSearchActive, aiRequestedLabel]);

  const counts = useMemo(() => {
    return {
      // "All" counts only Lost + Sitters + local shelter pets (never RescueGroups)
      all: aiScopedItems.filter((i) => i.source !== 'rescuegroups' && i.layer !== 'event').length,
      lost: aiScopedItems.filter((i) => i.layer === 'lost').length,
      adopt: aiScopedItems.filter((i) => i.layer === 'adopt').length,
      sitter: aiScopedItems.filter((i) => i.layer === 'sitter').length,
      event: aiScopedItems.filter((i) => i.layer === 'event').length,
    };
  }, [aiScopedItems]);

  const adoptSourceCounts = useMemo(() => {
    let local = 0;
    let rescueGroups = 0;
    for (const item of aiScopedItems) {
      if (item.layer !== 'adopt') continue;
      if (item.source === 'rescuegroups') rescueGroups += 1;
      else local += 1;
    }
    return { local, rescueGroups };
  }, [aiScopedItems]);

  const adoptLegendItems = useMemo(
    () => [
      {
        label: 'Partner Shelter',
        dotColor: UNIFIED_MAP_COLORS.adoptLocal,
        count: adoptSourceCounts.local,
        isLoading: isLoadingRg,
      },
      {
        label: 'RescueGroups',
        dotColor: UNIFIED_MAP_COLORS.adoptRescueGroups,
        count: adoptSourceCounts.rescueGroups,
        isLoading: isLoadingRg,
      },
    ],
    [adoptSourceCounts.local, adoptSourceCounts.rescueGroups, isLoadingRg]
  );

  // Shared pet link (?pet=<id>): open that pet's card once it has loaded.
  const sharedPetHandledRef = useRef(false);
  useEffect(() => {
    if (sharedPetHandledRef.current || typeof window === 'undefined') return;
    const petParam = new URLSearchParams(window.location.search).get('pet');
    if (!petParam) {
      sharedPetHandledRef.current = true;
      return;
    }
    const match = [...baseItems, ...rgItems].find((i) => i.id === `adopt-${petParam}`);
    if (match) {
      sharedPetHandledRef.current = true;
      setMapInView(true);
      setSelectedItem(match);
    }
  }, [baseItems, rgItems]);

  const visibleItems = useMemo(() => {
    const base =
      activeLayer === 'all'
        ? aiScopedItems.filter((i) => i.layer !== 'event')
        : aiScopedItems.filter((i) => i.layer === activeLayer);
    if (aiMatchedIds.length === 0) return base;
    const rankMap = new Map(aiMatchedIds.map((id, idx) => [id, idx]));
    return [...base].sort((a, b) => {
      const ra = rankMap.get(a.id);
      const rb = rankMap.get(b.id);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return 0;
    });
  }, [aiScopedItems, activeLayer, aiMatchedIds]);

  const petCount = counts.lost + counts.adopt;
  const sitterCount = counts.sitter;
  const summaryLine = hasSearched
    ? `${petCount} ${petCount === 1 ? 'pet' : 'pets'} and ${sitterCount} ${sitterCount === 1 ? 'sitter' : 'sitters'} ${activeLocationLabel ? `near ${activeLocationLabel}` : 'nearby'} (within ${filters.distanceMiles} mi)`
    : '';

  const searchAndLocateJsx = isMobileLayout ? (
    <div className="space-y-1">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runCityOrZipSearch();
        }}
        className="relative flex items-center gap-1.5 w-full"
      >
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#6B5646] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => handleCityAutocomplete(e.target.value)}
            onFocus={() => suggestions.length > 0 && setShowSuggestions(true)}
            placeholder="City or ZIP"
            aria-label="Search city or ZIP code"
            data-testid="unified-map-location-input"
            className="w-full bg-transparent border-none rounded-full pl-9 pr-2 py-2.5 text-[15px] text-[#3C2415] placeholder:text-[#8a7868] focus:outline-none"
          />
          {showSuggestions && suggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-[#E8DDD4] rounded-[18px] shadow-[0_12px_32px_-8px_rgba(60,36,21,0.16)] z-30 overflow-hidden">
              {suggestions.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => {
                    setSearchInput(sug);
                    runCityOrZipSearch(sug);
                  }}
                  className="w-full text-left px-4 py-2.5 text-xs font-medium text-[#3C2415] hover:bg-[#FDFAF7] border-none bg-transparent cursor-pointer flex items-center gap-2"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#C4622A] shrink-0" />
                  <span>{sug}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handleUseMyLocation}
          disabled={isLocating}
          aria-label="Use my location"
          title="Use my location"
          data-testid="unified-map-locate-btn"
          className="w-9 h-9 shrink-0 rounded-full bg-transparent hover:bg-[#FAF3EC] text-[#C4622A] flex items-center justify-center cursor-pointer transition-colors disabled:opacity-60 border-none"
        >
          {isLocating ? (
            <RefreshCw className="w-4 h-4 animate-spin" />
          ) : (
            <LocateFixed className="w-4 h-4" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setShowMobileAi((v) => !v)}
          aria-label="Ask AI"
          aria-pressed={showMobileAi}
          data-testid="mobile-toggle-ai-btn"
          className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center cursor-pointer transition-colors border-none ${showMobileAi ? 'bg-[#C4622A] text-white' : 'bg-transparent text-[#C4622A] hover:bg-[#FAF3EC]'}`}
        >
          <Sparkles className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setIsPhotoSearchOpen(true)}
          aria-label="Search by pet photo"
          data-testid="mobile-photo-btn"
          className="w-9 h-9 shrink-0 rounded-full bg-transparent hover:bg-[#FAF3EC] text-[#3C2415] flex items-center justify-center cursor-pointer transition-colors border-none"
        >
          <Camera className="w-[18px] h-[18px]" />
        </button>
        <button
          type="submit"
          data-testid="unified-map-search-btn"
          aria-label="Search"
          className="w-9 h-9 shrink-0 rounded-full bg-[#8B5E3C] hover:bg-[#734A2E] text-white flex items-center justify-center cursor-pointer border-none transition-colors"
        >
          <ArrowRight className="w-4 h-4" />
        </button>
      </form>
      {(isLocating || locationDeclined) && (
        <p
          data-testid="mobile-location-status"
          className="text-[11px] font-medium text-[#6B5646] px-1"
        >
          {isLocating
            ? 'Detecting your location…'
            : 'Location permission is off — enter a city or ZIP code above.'}
        </p>
      )}
    </div>
  ) : (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runCityOrZipSearch();
        }}
        className="relative flex-1 min-w-[260px]"
      >
        <Search className="w-4 h-4 text-[#6B5646] absolute left-4 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchInput}
          onChange={(e) => handleCityAutocomplete(e.target.value)}
          onFocus={() => suggestions.length > 0 && setShowSuggestions(true)}
          placeholder="Enter city or 5-digit ZIP code..."
          aria-label="Search city or ZIP code"
          data-testid="unified-map-location-input"
          className="w-full bg-[#FDFAF7] border border-[#E8DDD4] rounded-full pl-10 pr-24 py-2 text-sm text-[#3C2415] placeholder:text-[#6B5646] focus:outline-none focus:border-[#C4622A]"
        />
        <button
          type="submit"
          data-testid="unified-map-search-btn"
          className="absolute right-1 top-1/2 -translate-y-1/2 bg-[#8B5E3C] hover:bg-[#734A2E] text-white text-xs font-bold px-4 py-1.5 rounded-full transition-colors cursor-pointer border-none"
        >
          Search
        </button>
        {showSuggestions && suggestions.length > 0 && (
          <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-[#E8DDD4] rounded-[18px] shadow-[0_12px_32px_-8px_rgba(60,36,21,0.16)] z-30 overflow-hidden">
            {suggestions.map((sug) => (
              <button
                key={sug}
                type="button"
                onClick={() => {
                  setSearchInput(sug);
                  runCityOrZipSearch(sug);
                }}
                className="w-full text-left px-4 py-2.5 text-xs font-medium text-[#3C2415] hover:bg-[#FDFAF7] border-none bg-transparent cursor-pointer flex items-center gap-2"
              >
                <MapPin className="w-3.5 h-3.5 text-[#C4622A] shrink-0" />
                <span>{sug}</span>
              </button>
            ))}
          </div>
        )}
      </form>

      <button
        type="button"
        onClick={handleUseMyLocation}
        disabled={isLocating}
        data-testid="unified-map-locate-btn"
        className="bg-[#FDFAF7] hover:bg-[#FAF3EC] border border-[#E8DDD4] hover:border-[#DFC9B4] text-[#3C2415] font-bold text-xs px-4 py-2 rounded-full flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
      >
        {isLocating ? (
          <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#C4622A]" />
        ) : (
          <LocateFixed className="w-3.5 h-3.5 text-[#C4622A]" />
        )}
        <span>Use My Location</span>
      </button>
      {toolbarExtra}
    </>
  );

  const aiSearchBarJsx = lockedLayer ? null : (
    <div className="space-y-1.5">
      <form
        onSubmit={handleAiSearch}
        data-testid="unified-ai-search-form"
        className="flex items-center gap-1.5"
      >
        <div className="relative flex-1 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-[#C4622A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={aiQuery}
            onChange={(e) => setAiQuery(e.target.value)}
            placeholder={
              isMobileLayout
                ? 'Ask AI: e.g. calm senior cat or sitter…'
                : 'AI Search: e.g. "black lab lost near Louisville", "sitter for two dogs", "calm senior cat to adopt"'
            }
            aria-label="AI search across lost pets, adoption, and sitters"
            data-testid="unified-ai-search-input"
            className={`w-full bg-[#FAF6F0] border border-[#E8DDD4] rounded-full pl-9 pr-20 ${
              isMobileLayout ? 'py-1.5 text-xs' : 'py-2 text-xs sm:text-sm'
            } text-[#3C2415] placeholder:text-[#6B5646] focus:outline-none focus:border-[#C4622A]`}
          />
          <button
            type="submit"
            disabled={isAiSearching}
            data-testid="unified-ai-search-btn"
            className="absolute right-1 top-1/2 -translate-y-1/2 bg-[#C4622A] hover:bg-[#A85020] text-white text-[11px] font-bold px-3 py-1 rounded-full transition-colors cursor-pointer border-none disabled:opacity-60"
          >
            {isAiSearching ? 'Thinking…' : 'Ask AI'}
          </button>
        </div>
        {!isMobileLayout && (
        <button
          type="button"
          onClick={() => setIsPhotoSearchOpen(true)}
          data-testid="unified-ai-photo-link"
          title="Search by pet photo"
          className={`inline-flex items-center gap-1 bg-white hover:bg-[#FAF3EC] border border-[#E8DDD4] text-[#3C2415] font-bold rounded-full shrink-0 cursor-pointer transition-colors ${
            isMobileLayout ? 'px-2.5 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs'
          }`}
        >
          <Camera className="w-3.5 h-3.5 text-[#C4622A]" />
          <span>Photo</span>
        </button>
        )}
      </form>
      {aiSummary && (
        <div
          data-testid="unified-ai-summary"
          className="flex items-start justify-between gap-2 px-3 py-1.5 rounded-xl bg-[#FAF6F0] border border-[#E8DDD4] text-[11px] text-[#3C2415]"
        >
          <span className="font-medium leading-snug">
            <Sparkles className="w-3 h-3 inline mr-1 text-[#C4622A]" />
            {aiSummary}
            {aiSearchActive && (
              <span className="block text-[10px] text-[#8B7355] mt-0.5" data-testid="unified-ai-filter-note">
                AI filter is on, so other tabs show 0. Tap ✕ to see everything again.
              </span>
            )}
          </span>
          <button
            type="button"
            onClick={() => {
              setAiSummary(null);
              setAiMatchedIds([]);
              setAiSearchActive(false);
              setAiRequestedLabel(null);
              setAiQuery('');
            }}
            aria-label="Clear AI search"
            className="text-[#6B5646] hover:text-[#3C2415] bg-transparent border-none cursor-pointer p-0.5 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );

  const layerTabsJsx = lockedLayer ? null : (
    <div
      className={`flex items-center ${isMobileLayout ? 'flex-wrap gap-1.5' : 'gap-1.5'}`}
      role="group"
      aria-label="Map layers"
    >
      {(
        [
          { key: 'all', label: 'All', dot: null, count: counts.all },
          { key: 'lost', label: 'Lost', dot: 'bg-red-600', count: counts.lost },
          { key: 'adopt', label: 'Adopt', dot: 'bg-green-600', count: counts.adopt },
          { key: 'sitter', label: 'Sitters', dot: 'bg-blue-600', count: counts.sitter },
          // Events only appear once a Partner Shelter has shared some, so nobody sees an empty tab.
          ...(counts.event > 0 || cityEventCount > 0 || activeLayer === 'event' || isUsPlaceLabel(activeLocationLabel)
            ? ([{ key: 'event', label: 'Events', dot: 'bg-orange-600', count: counts.event + cityEventCount }] as const)
            : []),
        ] as const
      ).map((tab) => {
        const isSelected = activeLayer === tab.key;
        const isAdoptChipLoading = tab.key === 'adopt' && isLoadingRg;
        // Adoptable pets (RescueGroups) are only loaded once the Adopt tab is opened, so a count
        // before that would read "(0)" even though pets exist. Show the number only on the open Adopt tab.
        const hideAdoptCount = tab.key === 'adopt' && !isSelected;
        const isEmpty =
          hasSearched &&
          tab.key !== 'all' &&
          tab.count === 0 &&
          !isAdoptChipLoading &&
          !hideAdoptCount;
        return (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              setActiveLayer(tab.key);
              setSelectedItem(null);
              // The events list lives in the list panel, so open it right away on phones.
              if (tab.key === 'event' && isMobileLayout) setMobileSheetOpen(true);
              if (!layerUsesRescueGroups(tab.key)) {
                if (isLoadingRg) {
                  requestSeqRef.current += 1;
                  setIsLoading(false);
                  setIsLoadingRg(false);
                }
                setRgItems([]);
                setRgLoadedKey(null);
                if (baseMetaRef.current) {
                  const baseR = baseMetaRef.current.appliedRadius;
                  setAppliedRadius(baseR);
                  setWidenedFrom(baseMetaRef.current.widenedFrom);
                  setFilters((prev) =>
                    prev.distanceMiles === baseR ? prev : { ...prev, distanceMiles: baseR }
                  );
                }
                return;
              }

              const q = baseQueryRef.current ?? lastQueryRef.current;
              if (q) {
                const af = {
                  species: filtersRef.current.adoptSpecies,
                  age: filtersRef.current.adoptAge,
                  size: filtersRef.current.adoptSize,
                  sex: filtersRef.current.adoptSex,
                };
                const key = buildQueryKey({ ...q, adoptFilters: af });
                if (rgLoadedKey !== key) {
                  const cachedRg = rgCacheRef.current.get(key);
                  if (cachedRg) {
                    setRgItems(cachedRg.items);
                    setRgLoadedKey(key);
                    setAppliedRadius(cachedRg.appliedRadius);
                    setWidenedFrom(cachedRg.widenedFrom);
                    setFilters((prev) =>
                      prev.distanceMiles === cachedRg.appliedRadius
                        ? prev
                        : { ...prev, distanceMiles: cachedRg.appliedRadius }
                    );
                  } else {
                    setRgItems([]);
                    fetchListings({ ...q, includeRescueGroups: true, adoptFilters: af });
                  }
                }
              }
            }}
            data-testid={`unified-map-layer-${tab.key}`}
            className={`${isMobileLayout ? 'px-2.5 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs'} rounded-full font-bold flex items-center gap-1 transition-all cursor-pointer border shrink-0 ${
              isSelected
                ? 'bg-[#3C2415] text-white border-[#3C2415] shadow-xs'
                : isEmpty
                ? 'bg-[#F5EFE9] text-[#5E4B3C] border-[#E8DDD4] hover:border-[#DFC9B4]'
                : 'bg-[#FDFAF7] text-[#3C2415] border-[#E8DDD4] hover:border-[#8B5E3C] hover:bg-[#FAF3EC]'
            }`}
          >
            {tab.dot && <span className={`w-2 h-2 rounded-full ${tab.dot}`} />}
            <span>{tab.label}</span>
            {hasSearched && !hideAdoptCount && (
              <span
                data-testid={isAdoptChipLoading ? 'adopt-count-loading' : undefined}
                className={`text-[11px] inline-flex items-center gap-0.5 ${isSelected ? 'text-white/90' : 'text-[#5E4B3C]'}`}
              >
                {isAdoptChipLoading ? (
                  <>
                    <RefreshCw className="w-2.5 h-2.5 animate-spin" aria-hidden="true" />
                    <span>…</span>
                  </>
                ) : (
                  `(${tab.count})`
                )}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  const filterPanelJsx = (
    <>
      {enableFilterPanel && !renderFilterPanel && (
        <UnifiedMapFilterPanel
          activeLayer={activeLayer}
          filters={filters}
          availableShelters={availableShelters}
          onChange={(patch, newRadius) => {
            const nextFilters = { ...filtersRef.current, ...patch };
            filtersRef.current = nextFilters;
            setFilters(nextFilters);
            setSelectedItem(null);
            const nextAdoptFilters = {
              species: nextFilters.adoptSpecies,
              age: nextFilters.adoptAge,
              size: nextFilters.adoptSize,
              sex: nextFilters.adoptSex,
            };
            const adoptServerFilterChanged =
              patch.adoptSpecies !== undefined ||
              patch.adoptAge !== undefined ||
              patch.adoptSize !== undefined ||
              patch.adoptSex !== undefined;

            if (newRadius !== undefined) {
              const clamped = Math.min(100, Math.max(5, newRadius));
              setRequestedRadius(clamped);
              if (hasSearched) {
                fetchListings({
                  lat: searchCoords?.lat ?? null,
                  lng: searchCoords?.lng ?? null,
                  q: searchInput,
                  radius: clamped,
                  autoWiden: false,
                  includeRescueGroups: layerUsesRescueGroups(activeLayer),
                  includeResolved: nextFilters.showResolved,
                  adoptFilters: nextAdoptFilters,
                });
              }
            } else if (patch.showResolved !== undefined) {
              if (hasSearched) {
                fetchListings({
                  lat: searchCoords?.lat ?? null,
                  lng: searchCoords?.lng ?? null,
                  q: searchInput,
                  radius: requestedRadius,
                  autoWiden: false,
                  includeRescueGroups: layerUsesRescueGroups(activeLayer),
                  includeResolved: patch.showResolved,
                  adoptFilters: nextAdoptFilters,
                });
              }
            } else if (adoptServerFilterChanged && activeLayer === 'adopt' && hasSearched && (baseQueryRef.current ?? lastQueryRef.current)) {
              const q = (baseQueryRef.current ?? lastQueryRef.current)!;
              const key = buildQueryKey({ ...q, adoptFilters: nextAdoptFilters });
              if (rgLoadedKey !== key) {
                const cachedRg = rgCacheRef.current.get(key);
                if (cachedRg) {
                  setRgItems(cachedRg.items);
                  setRgLoadedKey(key);
                  setAppliedRadius(cachedRg.appliedRadius);
                  setWidenedFrom(cachedRg.widenedFrom);
                  setFilters((prev) =>
                    prev.distanceMiles === cachedRg.appliedRadius
                      ? prev
                      : { ...prev, distanceMiles: cachedRg.appliedRadius }
                  );
                } else {
                  setRgItems([]);
                  fetchListings({
                    ...q,
                    includeRescueGroups: true,
                    includeResolved: nextFilters.showResolved,
                    adoptFilters: nextAdoptFilters,
                  });
                }
              }
            }
          }}
          onReset={() => {
            const resetFilters: UnifiedMapFiltersState = {
              ...INITIAL_UNIFIED_MAP_FILTERS,
              distanceMiles: Math.min(100, initialRadius),
            };
            filtersRef.current = resetFilters;
            setFilters(resetFilters);
            setRequestedRadius(Math.min(100, initialRadius));
            setSelectedItem(null);
            if (hasSearched) {
              fetchListings({
                lat: searchCoords?.lat ?? null,
                lng: searchCoords?.lng ?? null,
                q: searchInput,
                radius: Math.min(100, initialRadius),
                autoWiden: true,
                includeRescueGroups: layerUsesRescueGroups(activeLayer),
                adoptFilters: {
                  species: resetFilters.adoptSpecies,
                  age: resetFilters.adoptAge,
                  size: resetFilters.adoptSize,
                  sex: resetFilters.adoptSex,
                },
              });
            }
          }}
        />
      )}
      {renderFilterPanel &&
        renderFilterPanel({
          activeLayer,
          allItems: rawItems,
          filteredItems: visibleItems,
        })}
    </>
  );

  const statusLineJsx = hasSearched ? (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold text-[#3C2415]" data-testid="unified-map-count-line">
          {activeLayer === 'adopt' && isLoadingRg
            ? `Loading adoptable pets${activeLocationLabel ? ` near ${activeLocationLabel}` : ''}...`
            : summaryLine}
        </span>
        {visibleItems.some((item) => item.source === 'rescuegroups') && (
          <span className="text-[11px] font-medium text-[#6B5646]" data-testid="rescuegroups-attribution">
            • External rescue listings via RescueGroups
          </span>
        )}
      </div>
      {activeLayer === 'adopt' && hasSearched && (
        <div className="pt-1">
          <UnifiedMapLegendChips items={adoptLegendItems} testId="adopt-source-legend" />
        </div>
      )}
      {activeLayer === 'lost' && hasSearched && (
        <div className="pt-1">
          <UnifiedMapLegendChips
            testId="lost-pets-source-legend"
            items={[
              {
                label: 'Lost & Found',
                dotColor: UNIFIED_MAP_COLORS.lost,
                count: visibleItems.filter((i) => i.status !== 'resolved').length,
                isLoading,
              },
              ...(filters.showResolved
                ? [
                    {
                      label: 'Resolved',
                      dotColor: UNIFIED_MAP_COLORS.resolved,
                      count: visibleItems.filter((i) => i.status === 'resolved').length,
                      isLoading,
                    },
                  ]
                : []),
            ]}
          />
        </div>
      )}
      {widenedFrom !== null && (
        <span className="text-[#5E4B3C] font-semibold bg-[#FDFAF7] border border-[#E8DDD4] px-3 py-0.5 rounded-full">
          No listings within {widenedFrom} miles — widened search to {appliedRadius} miles (max 100 mi)
        </span>
      )}
    </div>
  ) : (
    <p className="text-xs text-[#6B5646] px-1" data-testid="unified-map-location-prompt">
      {locationDeclined
        ? 'Location access is off — enter your city or ZIP code above to view lost pets, shelters, and sitters nearby.'
        : 'Enter a city or ZIP code, or choose Use My Location to see lost pets, adoptable animals, and ID-checked sitters near you.'}
    </p>
  );

  const layerActionsJsx = !lockedLayer ? (
    activeLayer === 'adopt' ? <HappyEndingsStrip /> : activeLayer === 'lost' ? (
      <HappyEndingsStrip />
    ) : activeLayer === 'sitter' ? (
      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs" data-testid="unified-layer-actions-sitter">
        <Link
          href="/petsitting?tab=sitter"
          className="inline-flex items-center gap-1.5 bg-[#FAF3EC] hover:bg-[#F2E5D5] text-[#3C2415] border border-[#E8DDD4] font-bold px-3 py-1.5 rounded-full no-underline transition-colors"
        >
          <PawPrint className="w-3.5 h-3.5 text-[#C4622A]" />
          <span>{isKnownSitter ? 'Sitter Dashboard' : 'Become a Sitter'}</span>
        </Link>
      </div>
    ) : null
  ) : null;

  const mapStageJsx = (
    <div
      ref={mapStageRef}
      className={`relative w-full ${mapVisible ? '' : 'hidden'} ${
        isMobileLayout
          ? 'h-full'
          : hasSearched && visibleItems.length > 0
          ? 'h-[460px] xl:h-[calc(100vh-116px)] xl:max-h-[680px] xl:min-h-[440px]'
          : 'h-[460px]'
      } ${isMobileLayout ? 'rounded-none' : 'rounded-[20px] border border-[#E8DDD4] shadow-[0_8px_28px_-10px_rgba(60,36,21,0.1)]'} overflow-hidden bg-[#FAF6F0]`}
      data-testid="unified-map-stage"
    >
      {mapInView ? (
        <UnifiedPetMapCanvas
          items={visibleItems}
          searchCoords={searchCoords}
          searchRadiusMiles={filters.distanceMiles}
          selectedItem={selectedItem}
          highlightedId={hoveredId}
          matchedIds={aiMatchedIds}
          onSelectItem={setSelectedItem}
          onActionItem={handleUnifiedActionItem}
          compactMobile={isMobileLayout}
          staggerOverlappingCoords={false}
          onGoogleGeocodeReady={(fn) => {
            googleGeocodeRef.current = fn;
          }}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-5 text-center">
          <p className="text-xs font-bold text-[#3C2415]">
            {isMobileLayout
              ? 'Loading the neighborhood map...'
              : 'Preparing neighborhood map...'}
          </p>
          {isMobileLayout && (
            <button
              type="button"
              data-testid="mobile-load-live-map-btn"
              onClick={() => setMapInView(true)}
              className="bg-white hover:bg-[#FAF3EC] border border-[#DFC9B4] text-[#3C2415] font-bold text-xs px-4 py-2 rounded-full cursor-pointer transition-colors"
            >
              Load live map
            </button>
          )}
        </div>
      )}

      {/* Loading Spinner Overlay */}
      {isLoading && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 bg-white/95 border border-[#E8DDD4] px-4 py-1.5 rounded-full shadow-sm text-xs font-bold text-[#3C2415] flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#C4622A]" />
          <span>{isLoadingRg ? 'Loading adoptable pets...' : 'Updating map...'}</span>
        </div>
      )}

      {/* Empty-Map Friendly CTA Overlay */}
      {!hasSearched && !isLoading && mapInView && (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-3 z-10">
          <div className="pointer-events-auto bg-white/95 backdrop-blur-xs border border-[#E8DDD4] rounded-full px-4 py-2 shadow-[0_8px_24px_-6px_rgba(60,36,21,0.16)] flex flex-wrap items-center justify-center gap-2.5 text-xs">
            <span className="font-bold text-[#3C2415] text-center">
              Enter a city or ZIP code to load live pins within up to 100 miles.
            </span>
            {!isMobileLayout && (
              <Link
                href="/lost-pets/post"
                className="bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold px-4 py-2 rounded-full no-underline shrink-0 transition-colors"
              >
                Report Lost Pet — Free
              </Link>
            )}
          </div>
        </div>
      )}

      {hasSearched && !isLoading && !isLoadingRg && visibleItems.length === 0 && activeLayer !== 'event' && (
        <div
          className="absolute inset-0 bg-white/75 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6 z-20"
          data-testid="unified-map-empty-state"
        >
          <div className="max-w-md bg-white border border-[#E8DDD4] rounded-[20px] p-5 sm:p-6 text-center shadow-[0_12px_36px_-10px_rgba(60,36,21,0.18)] space-y-3">
            <PawPrint className="w-8 h-8 text-[#C4622A] mx-auto" />
            <h3 className="text-base font-extrabold text-brand-espresso">
              {aiSearchActive && aiRequestedLabel
                ? `No ${aiRequestedLabel} found${activeLocationLabel && activeLocationLabel !== 'Not set' ? ` near ${activeLocationLabel}` : ` within ${appliedRadius} miles`}`
                : `No ${activeLayer === 'all' ? 'listings' : activeLayer === 'lost' ? 'lost or found pets' : activeLayer === 'adopt' ? 'adoptable pets' : 'sitters'} found within ${appliedRadius} miles`}
            </h3>
            <p className="text-xs text-[#6B5646] leading-relaxed">
              {appliedRadius < 100
                ? 'Try widening your radius up to 100 miles or searching a neighboring city.'
                : 'We searched up to 100 miles around this location and did not find matching listings yet.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {rawItems.length > 0 && (
                <button
                  type="button"
                  data-testid="empty-reset-filters-btn"
                  onClick={() => {
                    setFilters({ ...INITIAL_UNIFIED_MAP_FILTERS, distanceMiles: appliedRadius });
                    setActiveLayer('all');
                    setAiMatchedIds([]);
                    setAiSummary(null);
                    setAiSearchActive(false);
                    setAiRequestedLabel(null);
                  }}
                  className="bg-[#FDFAF7] hover:bg-[#FAF3EC] border border-[#DFC9B4] text-[#3C2415] font-bold text-xs px-4 py-2 rounded-full cursor-pointer transition-colors"
                >
                  Reset filters
                </button>
              )}
              {appliedRadius < 100 && searchCoords && (
                <button
                  type="button"
                  onClick={() => {
                    setRequestedRadius(100);
                    fetchListings({
                      lat: searchCoords.lat,
                      lng: searchCoords.lng,
                      q: searchInput,
                      radius: 100,
                    });
                  }}
                  className="bg-[#FDFAF7] hover:bg-[#FAF3EC] border border-[#DFC9B4] text-[#3C2415] font-bold text-xs px-4 py-2 rounded-full cursor-pointer transition-colors"
                >
                  Widen to 100 miles
                </button>
              )}
              {activeLayer === 'sitter' ? (
                <Link
                  href="/petsitting?tab=sitter"
                  className="bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs px-4 py-2 rounded-full no-underline transition-colors"
                >
                  Be the first sitter near you
                </Link>
              ) : activeLayer === 'adopt' ? (
                <Link
                  href="/adoption/shelter"
                  className="bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs px-4 py-2 rounded-full no-underline transition-colors"
                >
                  List a shelter pet
                </Link>
              ) : (
                <Link
                  href="/lost-pets/post"
                  className="bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs px-4 py-2 rounded-full no-underline transition-colors"
                >
                  Report Lost Pet — Free
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const resetAllFilters = useCallback(() => {
    setFilters({
      ...INITIAL_UNIFIED_MAP_FILTERS,
      distanceMiles: appliedRadius,
    });
    setSelectedItem(null);
  }, [appliedRadius]);

  const resultsListInnerJsx = renderResultsList ? (
    renderResultsList({
      visibleItems,
      isLoading,
      isLoadingRg,
      hasSearched,
      selectedItem,
      onSelectItem: setSelectedItem,
      activeLocationLabel,
      filters,
      resetFilters: resetAllFilters,
    })
  ) : hasSearched && visibleItems.length > 0 && (
    <div
      className={
        isMobileLayout
          ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4'
          : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-2 gap-4'
      }
      data-testid="unified-map-list"
    >
      {visibleItems.map((item) => {
        const isHighlighted = selectedItem?.id === item.id || hoveredId === item.id;
        return (
          <div
            key={item.id}
            data-testid={`unified-map-card-${item.id}`}
            onMouseEnter={() => setHoveredId(item.id)}
            onMouseLeave={() => setHoveredId(null)}
            onClick={() => setSelectedItem(item)}
            className={`bg-white rounded-[18px] border p-4 flex flex-col justify-between gap-3.5 transition-all cursor-pointer ${
              isHighlighted
                ? 'border-[#C4622A] ring-2 ring-[#C4622A]/20 shadow-[0_10px_28px_-8px_rgba(60,36,21,0.14)]'
                : 'border-[#E8DDD4] shadow-[0_4px_18px_-6px_rgba(60,36,21,0.06)] hover:shadow-[0_10px_28px_-8px_rgba(60,36,21,0.12)]'
            }`}
          >
            <div className="flex gap-3 items-start">
              <div className="w-20 h-20 rounded-2xl overflow-hidden bg-[#FDFAF7] border border-[#E8DDD4] shrink-0 flex items-center justify-center">
                {item.photo ? (
                  <img src={item.photo} alt={item.title} className="w-full h-full object-cover" />
                ) : (
                  <PawPrint className="w-7 h-7 text-[#C1A388]" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                  <span
                    className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full text-white ${
                      item.layer === 'lost'
                        ? 'bg-red-700'
                        : item.layer === 'adopt'
                        ? 'bg-emerald-700'
                        : item.layer === 'event'
                        ? 'bg-orange-700'
                        : 'bg-blue-700'
                    }`}
                  >
                    {item.layer === 'lost'
                      ? item.petType === 'found'
                        ? 'Found'
                        : 'Lost'
                      : item.layer === 'adopt'
                      ? 'Adopt'
                      : item.layer === 'event'
                      ? 'Event'
                      : 'Sitter'}
                  </span>
                  {item.layer === 'sitter' && item.isIdChecked && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                      <ShieldCheck className="w-3 h-3" /> ID-checked
                    </span>
                  )}
                  {aiMatchedIds.includes(item.id) && (
                    <span
                      data-testid={`ai-match-badge-${item.id}`}
                      className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#C4622A] bg-[#FAF3EC] border border-[#E8DDD4] px-2 py-0.5 rounded-full"
                    >
                      <Sparkles className="w-2.5 h-2.5" /> AI Match
                    </span>
                  )}
                  {item.distance !== null && (
                    <span className="text-[11px] font-bold text-[#6B5646]">
                      ~{item.distance.toFixed(1)} mi
                    </span>
                  )}
                </div>
                <h4 className="font-extrabold text-sm text-brand-espresso truncate">{item.title}</h4>
                {item.layer === 'event' && (
                  <p data-testid="event-when" className="text-xs font-extrabold text-orange-800 truncate">
                    {formatEventWhen(item.eventStartsAt, item.eventEndsAt)}
                  </p>
                )}
                <p className="text-xs text-[#6B5646] truncate">{item.subtitle}</p>
                {item.layer === 'event' && item.eventLocation && (
                  <p className="text-[11px] text-[#5E4B3C] truncate">{item.eventLocation}</p>
                )}
                <p className="text-[11px] text-[#5E4B3C] flex items-center gap-1 mt-1 truncate">
                  <MapPin className="w-3 h-3 text-[#C4622A] shrink-0" />
                  <span>{item.city}</span>
                </p>
                {item.traits && item.traits.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1.5" data-testid="pet-traits">
                    {item.traits.slice(0, 4).map((t) => (
                      <span key={t} className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5">
                        {t}
                      </span>
                    ))}
                  </div>
                )}
                {item.layer === 'adopt' && (
                  <>
                    <p className="text-[11px] text-[#6B5646] mt-1 flex items-center gap-1 truncate">
                      <Building2 className="w-3 h-3 shrink-0 text-[#8B5E3C]" />
                      <span className="truncate">
                        {item.shelterName}
                        {item.source === 'rescuegroups' ? ' • via RescueGroups' : ''}
                        {item.updatedAt
                          ? ` • Updated ${formatDistanceToNow(new Date(item.updatedAt), { addSuffix: true })}`
                          : ''}
                      </span>
                    </p>
                    {item.source !== 'rescuegroups' && item.shelterId && (
                      <button
                        type="button"
                        data-testid={`unified-shelter-reviews-${item.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setShelterReviewsTarget({
                            id: item.shelterId!,
                            name: item.shelterName || 'Rescue Partner',
                          });
                        }}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-[#8B5E3C] hover:underline bg-transparent border-none p-0 cursor-pointer"
                      >
                        <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                        <span>
                          {item.avgRating && item.avgRating > 0
                            ? `${Number(item.avgRating).toFixed(1)} (${item.reviewCount || 0} reviews)`
                            : 'Shelter Reviews'}
                        </span>
                      </button>
                    )}
                    {item.trackerImageUrl && (
                      <img src={item.trackerImageUrl} width={0} height={0} alt="" aria-hidden="true" className="hidden" />
                    )}
                  </>
                )}
                {item.layer === 'sitter' && (
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#5E4B3C]">
                    {item.ratePerNight != null && (
                      <span className="font-extrabold text-[#3C2415]">From ${item.ratePerNight}/night</span>
                    )}
                    {item.avgRating != null && item.avgRating > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-amber-700 font-bold">
                        <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                        {Number(item.avgRating).toFixed(1)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {item.layer === 'sitter' ? (
              <button
                type="button"
                data-testid={`unified-card-book-${item.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setSitterModalState({ item, mode: 'profile' });
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs py-2.5 px-4 rounded-full border-none cursor-pointer transition-colors"
              >
                <span>{item.actionLabel || 'Request sitter'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : item.layer === 'adopt' && item.source !== 'rescuegroups' && !item.externalHref ? (
              <button
                type="button"
                data-testid={`unified-card-ask-${item.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenAdoptChat(item);
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs py-2.5 px-4 rounded-full border-none cursor-pointer transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Ask About {item.title}</span>
              </button>
            ) : item.externalHref ? (
              <a
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="w-full inline-flex items-center justify-center gap-1.5 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs py-2.5 px-4 rounded-full no-underline transition-colors"
              >
                <span>{item.actionLabel}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : (
              <Link
                href={item.href}
                onClick={(e) => e.stopPropagation()}
                className="w-full inline-flex items-center justify-center gap-1.5 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs py-2.5 px-4 rounded-full no-underline transition-colors"
              >
                <span>{item.actionLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>
        );
      })}
    </div>
  );

  // On the Events tab, the AI-found city list shows above any shelter events.
  const resultsListJsx =
    activeLayer === 'event' ? (
      <div className="space-y-4">
        <CityEventsPanel locationLabel={activeLocationLabel} onCount={setCityEventCount} />
        {resultsListInnerJsx}
      </div>
    ) : (
      resultsListInnerJsx
    );


  return (
    <div ref={containerRef} className={isMobileLayout ? 'w-full h-full' : 'w-full space-y-6'} data-testid="unified-pet-map-root">
      {isMobileLayout ? (
        <>
          {/* Mobile map-first: the map fills the screen; search + layer chips float on top;
              Report CTA and the Filters & list button float at the bottom. */}
          <div
            data-testid="mobile-map-first-stage"
            className="relative w-full"
            style={{ height: '100%' }}
          >
            <div className="absolute inset-0">{mapStageJsx}</div>

            <div
              className="absolute inset-x-2 z-20 space-y-2"
              style={{ top: 'calc(var(--lumo-safe-top, env(safe-area-inset-top, 0px)) + 80px)' }}
              data-testid="mobile-map-first-top"
            >
              <div className="bg-white/95 backdrop-blur-md border border-[#E8DDD4] rounded-[28px] px-2 py-1 shadow-[0_8px_28px_-10px_rgba(60,36,21,0.25)] space-y-1.5">
                {searchAndLocateJsx}
                {(showMobileAi || isAiSearching || !!aiSummary) && (
                  <div className="pb-1.5 border-t border-[#F0E8E0] pt-1.5">{aiSearchBarJsx}</div>
                )}
              </div>
              {layerTabsJsx}
            </div>

            <div
              className="absolute inset-x-2 z-20 bg-[#FBF8F4] border border-[#E8DDD4] rounded-[28px] px-4 pt-2 pb-3 shadow-[0_-8px_28px_-10px_rgba(60,36,21,0.25)]"
              style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 92px)' }}
              data-testid="mobile-map-first-bottom"
            >
              <button
                type="button"
                data-testid="mobile-open-sheet-btn"
                onClick={() => setMobileSheetOpen(true)}
                aria-label="Open filters and list"
                className="w-full flex flex-col items-center gap-2 bg-transparent border-none p-0 cursor-pointer"
              >
                <span className="w-9 h-1 rounded-full bg-[#D9CCBF]" />
              </button>
              <div className="flex items-center justify-between gap-3 mt-1">
                <button
                  type="button"
                  onClick={() => setMobileSheetOpen(true)}
                  className="text-left bg-transparent border-none p-0 cursor-pointer"
                >
                  <span className="block text-[17px] font-extrabold text-[#24160E] leading-tight">
                    {hasSearched ? `${visibleItems.length} nearby` : 'Filters & list'}
                  </span>
                  <span className="block text-[11px] text-[#6B5646]">Tap for filters and list</span>
                </button>
                {mobileFloatingCta}
              </div>
            </div>
          </div>

          {mobileSheetOpen && (
            <>
              <div
                className="lg:hidden fixed inset-0 bg-black/35 z-[8990]"
                onClick={() => setMobileSheetOpen(false)}
                aria-hidden="true"
              />
              <div
                role="dialog"
                aria-label="Filters and list"
                data-testid="mobile-filters-sheet"
                className="lg:hidden fixed inset-x-0 bottom-0 z-[9000] bg-[#FBF8F4] rounded-t-3xl border border-[#E8DDD4] shadow-2xl flex flex-col"
                style={{ height: '82dvh' }}
              >
                <div className="flex items-center justify-between px-4 pt-3 pb-2">
                  <div className="w-9 h-1 rounded-full bg-[#D9CCBF] mx-auto absolute left-1/2 -translate-x-1/2 top-2" />
                  <h2 className="text-base font-extrabold text-[#24160E] mt-2">Filters &amp; list</h2>
                  <button
                    type="button"
                    aria-label="Close"
                    data-testid="mobile-close-sheet-btn"
                    onClick={() => setMobileSheetOpen(false)}
                    className="mt-2 text-sm font-bold text-[#8B5E3C] bg-white border border-[#E8DDD4] rounded-full px-3 py-1 cursor-pointer"
                  >
                    Done
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto px-3 space-y-2.5" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 120px)' }}>
                  {mobileActions}
                  <div className="bg-white border border-[#E8DDD4] rounded-[20px] p-3 space-y-2.5">
                    {filterPanelJsx}
                    {statusLineJsx}
                    {layerActionsJsx}
                  </div>
                  {resultsListJsx}
                  {mobileSheetFooter}
                </div>
              </div>
            </>
          )}

          {false && showMobileBackToMap && (
            <button
              type="button"
              data-testid="mobile-back-to-map-pill"
              aria-label="Scroll back to map"
              onClick={() => {
                const mapEl = mapStageRef.current;
                if (!mapEl || typeof window === 'undefined') return;
                const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                const targetY = Math.max(0, window.scrollY + mapEl.getBoundingClientRect().top - 84);
                window.scrollTo({ top: targetY, behavior: prefersReduced ? 'auto' : 'smooth' });
              }}
              style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 108px)' }}
              className="lg:hidden fixed right-4 z-40 inline-flex items-center gap-1.5 bg-[#3C2415] hover:bg-[#523420] text-white font-bold text-xs px-4 py-2.5 rounded-full border border-white/20 shadow-lg cursor-pointer transition-transform active:scale-95"
            >
              ↑ Map
            </button>
          )}
        </>
      ) : (
        <>
          {/* Flattened Desktop Search + Layers + Filters Bar */}
          <div
            id={filterBarId}
            className="bg-white border border-[#E8DDD4] rounded-[20px] p-4 shadow-[0_6px_24px_-8px_rgba(60,36,21,0.08)] space-y-3"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              {searchAndLocateJsx}
              {layerTabsJsx && (
                <>
                  <div className="hidden xl:block h-6 w-px bg-[#E8DDD4] mx-0.5" aria-hidden="true" />
                  {layerTabsJsx}
                </>
              )}
            </div>
            {aiSearchBarJsx}
            {filterPanelJsx}
            {statusLineJsx}
            {layerActionsJsx}
          </div>

          {/* Below 1280px stays stacked; at >= 1280px (xl) list scrolls left and map sticks right (keep mapStageJsx at stable tree position so Google Maps never remounts mid-init) */}
          {(() => {
            const showTwoCol =
              mapVisible &&
              (hasSearched || (includeLocalAdoptBeforeSearch && visibleItems.length > 0)) &&
              visibleItems.length > 0;
            const showResults = Boolean(renderResultsList) || (hasSearched && visibleItems.length > 0);
            return (
              <div
                className={showTwoCol ? 'flex flex-col xl:flex-row xl:items-start gap-6' : 'flex flex-col gap-6'}
                data-testid={showTwoCol ? 'desktop-results-layout' : undefined}
              >
                {showResults && (
                  <div className={showTwoCol ? 'order-2 xl:order-1 w-full xl:w-[54%] min-w-0' : 'order-2 w-full min-w-0'}>
                    {resultsListJsx}
                  </div>
                )}
                <div
                  className={
                    showTwoCol
                      ? 'order-1 xl:order-2 w-full xl:w-[46%] xl:sticky xl:top-[88px] xl:self-start'
                      : 'order-1 w-full'
                  }
                  data-testid={showTwoCol ? 'desktop-sticky-map-column' : undefined}
                >
                  {mapStageJsx}
                </div>
              </div>
            );
          })()}

          {/* Reuse existing ScrollToTopButton at >= 1280px only, positioned left of FloatingQRCode */}
          <ScrollToTopButton threshold={320} desktopOnlyClass="hidden xl:flex right-24 bottom-8" />
        </>
      )}
      <AiLimitModal
        isOpen={isAiLimitOpen}
        onClose={() => setIsAiLimitOpen(false)}
        reason={aiLimitReason}
        isPro={aiLimitIsPro}
      />
      {isPhotoSearchOpen && (
        <LazyHomePhotoSearchModal
          isOpen={isPhotoSearchOpen}
          initialMode={photoSearchMode}
          onClose={() => setIsPhotoSearchOpen(false)}
          searchCoords={searchCoords}
          activeLocationLabel={activeLocationLabel}
          searchRadiusMiles={filters.distanceMiles}
          onRequireSignIn={() => {
            setIsPhotoSearchOpen(false);
            setAiLimitReason('Please sign in to use AI features.');
            setAiLimitIsPro(undefined);
            setIsAiLimitOpen(true);
          }}
          onLimitReached={(reason, isPro) => {
            setIsPhotoSearchOpen(false);
            setAiLimitReason(reason);
            setAiLimitIsPro(isPro);
            setIsAiLimitOpen(true);
          }}
          onMatchesFound={handlePhotoMatchesFound}
          onAdoptMatchesFound={handleAdoptPhotoMatchesFound}
          onOpenChat={(pet) => {
            const signedIn = getSignedInUserEmail();
            if (!signedIn) {
              setIsPhotoSearchOpen(false);
              setAiLimitReason('Please sign in to message this finder.');
              setAiLimitIsPro(undefined);
              setIsAiLimitOpen(true);
              return;
            }
            setIsPhotoSearchOpen(false);
            setLostChatPet(pet);
          }}
          onOpenAdoptChat={(match) => {
            setIsPhotoSearchOpen(false);
            handleOpenAdoptChat({
              id: `adopt-${match.pet.id}`,
              layer: 'adopt',
              title: match.pet.name,
              subtitle: match.pet.breed || match.pet.species,
              species: match.pet.species,
              status: 'available',
              city: match.pet.city || 'Local Rescue',
              lat: match.pet.lat ?? null,
              lng: match.pet.lng ?? null,
              distance: null,
              photo: match.pet.photo && match.pet.photo !== '/placeholder-pet.png' ? match.pet.photo : '',
              photoUrls: match.pet.photo && match.pet.photo !== '/placeholder-pet.png' ? [match.pet.photo] : [],
              href: `/adoption?pet=${match.pet.id}`,
              actionLabel: 'Meet this pet',
              updatedAt: null,
              isApproximateLocation: true,
              shelterName: match.pet.shelter_name || 'Local Rescue',
              shelterId: match.pet.shelter_id,
              source: 'lumo_bites',
              age: match.pet.age,
              size: match.pet.size,
              sex: match.pet.sex,
              breed: match.pet.breed,
            });
          }}
        />
      )}
      {lostChatPet && (
        <LazyChatModal
          isOpen={true}
          onClose={() => setLostChatPet(null)}
          bookingId={lostChatPet.id}
          bookingDetails={`${lostChatPet.type === 'lost' ? 'Lost' : 'Found'} ${lostChatPet.species} • ${lostChatPet.city}`}
          currentUserEmail={currentUserEmail || getSignedInUserEmail()}
          otherUserName={lostChatPet.type === 'lost' ? 'Pet Owner' : 'Finder'}
          otherUserEmail=""
          otherUserType="user"
          chatType="lost_pets"
          petDetails={{
            id: lostChatPet.id,
            pet_name: lostChatPet.pet_name,
            species: lostChatPet.species,
            type: lostChatPet.type,
            city: lostChatPet.city,
            description: lostChatPet.description,
            photo_url: lostChatPet.photo_url,
            photos: lostChatPet.photos,
            status: lostChatPet.status,
          }}
          onReport={() => {}}
        />
      )}
      {sitterModalState && (
        <LazyHomeSitterModal
          item={sitterModalState.item}
          initialMode={sitterModalState.mode}
          onClose={() => setSitterModalState(null)}
          onRequireSignIn={(targetItem) => {
            setSitterModalState(null);
            triggerSignInAndReturn('book_sitter', targetItem);
          }}
        />
      )}
      {adoptChatPet && (
        <LazyChatModal
          isOpen={true}
          onClose={() => setAdoptChatPet(null)}
          bookingId={adoptChatPet.id.replace(/^adopt-/, '')}
          bookingDetails={`Adoption Inquiry • ${adoptChatPet.title}`}
          currentUserEmail={currentUserEmail || getSignedInUserEmail()}
          otherUserName={adoptChatPet.shelterName || 'Rescue Partner'}
          otherUserEmail=""
          otherUserType="shelter"
          chatType="adoption"
          shelterId={adoptChatPet.shelterId}
          petDetails={{
            id: adoptChatPet.id.replace(/^adopt-/, ''),
            name: adoptChatPet.title,
            species: adoptChatPet.species,
            breed: adoptChatPet.breed,
            age: adoptChatPet.age,
            size: adoptChatPet.size,
            sex: adoptChatPet.sex,
            temperament: adoptChatPet.temperament,
            description: adoptChatPet.descriptionSummary,
            photo_urls: adoptChatPet.photoUrls || (adoptChatPet.photo ? [adoptChatPet.photo] : []),
            shelter_id: adoptChatPet.shelterId,
            status: adoptChatPet.status,
          }}
          onReport={async (email, type) => {
            const reason = window.prompt('Please state the reason for reporting this organization/conversation:');
            if (!reason || !reason.trim()) return;
            try {
              const reporter = getSignedInUserEmail() || 'anonymous@lumobites.net';
              const res = await fetch('/api/reports', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  reported_email: email || adoptChatPet.shelterId || '',
                  reporter_email: reporter,
                  reason: reason.trim(),
                  details: `Adoption inquiry report for pet: ${adoptChatPet.title}`,
                  reported_type: type || 'shelter',
                }),
              });
              if (res.ok) alert('Thank you. Your report has been submitted for admin review.');
            } catch {
              alert('Failed to submit report.');
            }
          }}
        />
      )}
      {isLifestyleOpen && (
        <LazyAdoptionLifestyleModal
          isOpen={isLifestyleOpen}
          onClose={() => setIsLifestyleOpen(false)}
          adoptPets={aiScopedItems
            .filter((i) => i.layer === 'adopt')
            .map((i) => ({
              id: i.id.replace(/^adopt-/, ''),
              name: i.title,
              species: i.species,
              source: i.source === 'rescuegroups' ? 'rescuegroups' : 'lumo_bites',
              url: i.href,
              shelter_id: i.shelterId,
            }))}
        />
      )}
      {shelterReviewsTarget && (
        <LazyPartnerReviewsListModal
          isOpen={true}
          onClose={() => setShelterReviewsTarget(null)}
          partnerId={shelterReviewsTarget.id}
          partnerName={shelterReviewsTarget.name}
          partnerType="shelter"
          currentUserEmail={currentUserEmail || getSignedInUserEmail()}
        />
      )}
    </div>
  );
}
