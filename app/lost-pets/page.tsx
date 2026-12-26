'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Geolocation } from '@capacitor/geolocation';
import { Capacitor } from '@capacitor/core';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { formatDistanceToNow } from 'date-fns';
import PostReactions from '@/components/PostReactions';
import { Megaphone, Footprints, MapPin, Check, RefreshCw, Loader2, LayoutList, Search, Camera, AlertTriangle, Sparkles, PenLine, PawPrint, Lock, Key, MessageSquare, ChevronDown, ChevronUp, Heart } from 'lucide-react';
import { getSignedInUserEmail, isManualPageReload, getSessionAuthHeaders } from '@/lib/authHelper';
import { formatPublicCity } from '@/lib/formatCity';
import AiLimitModal from '@/components/AiLimitModal';
import MobileFloatingAction from '@/components/MobileFloatingAction';
import FacebookReactionPicker from '@/components/FacebookReactionPicker';
import FacebookStyleCommentThread from '@/components/FacebookStyleCommentThread';
import LostPetCardCarousel from '@/components/LostPetCardCarousel';
import ChatModal from '@/components/ChatModal';
import ScrollToTopButton from '@/components/ScrollToTopButton';
import CityBoardSection from '@/components/CityBoardSection';
import type { UnifiedMapListing } from '@/app/api/map/listings/route';
import { UNIFIED_MAP_COLORS } from '@/lib/unifiedMapStyle';

const UnifiedPetMapCanvas = dynamic(() => import('@/components/UnifiedPetMapCanvas'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-80 rounded-2xl bg-[#FAF6F4] border border-[#E8DDD4] animate-pulse flex flex-col items-center justify-center gap-2 text-[#8B5E3C]">
      <Loader2 className="w-6 h-6 animate-spin text-[#8B5E3C]" />
      <span className="text-xs font-semibold">Loading interactive map...</span>
    </div>
  ),
});

export default function LostPetsFeed() {
  const router = useRouter();

  // ── Page Tab ──────────────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<'board' | 'ai' | 'community'>('board');
  const [isAiLimitModalOpen, setIsAiLimitModalOpen] = useState(false);
  const [aiLimitReason, setAiLimitReason] = useState<string | null>(null);
  const [aiLimitIsPro, setAiLimitIsPro] = useState<boolean | undefined>(undefined);
  const [showDonationSuccessToast, setShowDonationSuccessToast] = useState(false);
  const [selectedMapItem, setSelectedMapItem] = useState<UnifiedMapListing | null>(null);

  // ── Tab 1: Lost & Found Board ─────────────────────────────────────────────
  const [pets, setPets] = useState<any[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = sessionStorage.getItem('lumo_lost_pets_feed_cache');
        if (cached) return JSON.parse(cached);
      } catch (e) {}
    }
    return [];
  });
  const [loading, setLoading] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = sessionStorage.getItem('lumo_lost_pets_feed_cache');
        if (cached && JSON.parse(cached).length > 0) return false;
      } catch (e) {}
    }
    return true;
  });

  // Mobile Inline Expandable Comments State
  const [expandedPetIds, setExpandedPetIds] = useState<Record<string, boolean>>({});
  const [petCommentsMap, setPetCommentsMap] = useState<Record<string, any[]>>({});
  const [loadingCommentsMap, setLoadingCommentsMap] = useState<Record<string, boolean>>({});
  const [activeChatPet, setActiveChatPet] = useState<any | null>(null);

  const handleOpenChat = (e: React.MouseEvent, pet: any) => {
    e.stopPropagation();
    const currentEmail = userEmail || (typeof window !== 'undefined' ? getSignedInUserEmail() : '');
    if (!currentEmail) {
      window.dispatchEvent(new Event('lumo-open-signin'));
      return;
    }
    if (pet.is_own_post || (pet.contact_email && currentEmail.toLowerCase().trim() === pet.contact_email.toLowerCase().trim())) {
      return;
    }
    setActiveChatPet(pet);
  };

  const saveNavigationState = (petId?: string) => {
    if (typeof window === 'undefined') return;
    try {
      const stateToSave = {
        searchQuery: currentContextRef.current.searchQuery,
        searchRadius: currentContextRef.current.searchRadius,
        filterType: currentContextRef.current.filterType,
        filterSpecies: currentContextRef.current.filterSpecies,
        searchCoords: currentContextRef.current.searchCoords,
        searchLocationName,
        locationVerified,
        activeTab,
        expandedPetIds,
        targetPetId: petId,
        scrollY: window.scrollY
      };
      sessionStorage.setItem('lumo_lost_pets_search_state', JSON.stringify(stateToSave));
    } catch (err) {}
  };

  const handleCardClick = (e: React.MouseEvent, petId: string) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, a, input, select, textarea, [data-interactive="true"]')) {
      return;
    }
    saveNavigationState(petId);
    router.push(`/lost-pets/${petId}`);
  };

  const handleCardKeyDown = (e: React.KeyboardEvent, petId: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const target = e.target as HTMLElement;
      if (target.closest('button, a, input, select, textarea, [data-interactive="true"]')) {
        return;
      }
      e.preventDefault();
      saveNavigationState(petId);
      router.push(`/lost-pets/${petId}`);
    }
  };

  const toggleExpandPet = async (petId: string) => {
    const isCurrentlyExpanded = !!expandedPetIds[petId];
    setExpandedPetIds(prev => ({ ...prev, [petId]: !isCurrentlyExpanded }));

    if (!isCurrentlyExpanded && !petCommentsMap[petId]) {
      setLoadingCommentsMap(prev => ({ ...prev, [petId]: true }));
      try {
        const res = await fetch(`/api/lost-pets/comments?lost_pet_id=${petId}`);
        const data = await res.json();
        if (data.comments) {
          setPetCommentsMap(prev => ({ ...prev, [petId]: data.comments }));
        }
      } catch (err) {
        console.error('Failed to fetch comments for lost pet:', err);
      } finally {
        setLoadingCommentsMap(prev => ({ ...prev, [petId]: false }));
      }
    }
  };

  const handleCommentClick = (e: React.MouseEvent, petId: string) => {
    e.stopPropagation();
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      // Laptop / Desktop: navigate cleanly to full detail page without shifting feed layout
      try {
        const stateToSave = {
          searchQuery: currentContextRef.current.searchQuery,
          searchRadius: currentContextRef.current.searchRadius,
          filterType: currentContextRef.current.filterType,
          filterSpecies: currentContextRef.current.filterSpecies,
          searchCoords: currentContextRef.current.searchCoords,
          searchLocationName,
          locationVerified,
          activeTab,
          scrollY: window.scrollY
        };
        sessionStorage.setItem('lumo_lost_pets_search_state', JSON.stringify(stateToSave));
      } catch (err) {}
      router.push(`/lost-pets/${petId}#comments`);
    } else {
      // Mobile: restore original inline comment thread expansion
      toggleExpandPet(petId);
    }
  };

  const [searchQuery, setSearchQuery] = useState('');
  const skipGeocodeRef = useRef(false);
  const [searchRadius, setSearchRadius] = useState('25');
  const [filterType, setFilterType] = useState('all');
  const [filterSpecies, setFilterSpecies] = useState('all');
  const [searchCoords, setSearchCoords] = useState<{lat: number, lng: number} | null>(null);
  const [searchLocationName, setSearchLocationName] = useState('');
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [locationVerified, setLocationVerified] = useState(false);

  // Refresh state
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pullDownY, setPullDownY] = useState(0);
  const isPullingRef = useRef(false);
  const pullStartYRef = useRef(0);

  const currentContextRef = useRef({ filterType, filterSpecies, searchQuery, searchCoords, searchRadius });
  currentContextRef.current = { filterType, filterSpecies, searchQuery, searchCoords, searchRadius };

  // ── Tab 2: AI Pet Search ──────────────────────────────────────────────────
  const [aiSearchTab, setAiSearchTab] = useState<'photo' | 'text'>('photo');
  const [uploadedPhoto, setUploadedPhoto] = useState<string | null>(null);
  const [petDescription, setPetDescription] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiLoadingStep, setAiLoadingStep] = useState('');
  const [aiMatches, setAiMatches] = useState<any[]>([]);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSearchDone, setAiSearchDone] = useState(false);

  const [blockedEmails, setBlockedEmails] = useState<string[]>([]);
  const [userEmail, setUserEmail] = useState<string>('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const emailVal = localStorage.getItem('lumo_pro_email') || localStorage.getItem('lumo_sitter_email') || '';
      setUserEmail(emailVal);
      const blocked = localStorage.getItem('lumo_blocked_emails');
      if (blocked) {
        try {
          setBlockedEmails(JSON.parse(blocked));
        } catch (e) {}
      }

      // Check URL query parameters for tab selection
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      if (tabParam === 'ai' || tabParam === 'ai-search' || tabParam === 'search') {
        setActiveTab('ai');
      } else if (tabParam === 'community' || tabParam === 'city-board') {
        setActiveTab('community');
      }

      // On manual refresh (F5/pull-to-refresh), reset to clean defaults; on back navigation, restore state
      if (isManualPageReload()) {
        try {
          sessionStorage.removeItem('lumo_lost_pets_search_state');
        } catch (e) {}
      } else {
        // Restore saved filters, expanded comments, and scroll state from sessionStorage
        try {
          const saved = sessionStorage.getItem('lumo_lost_pets_search_state');
          if (saved) {
            const parsed = JSON.parse(saved);
            if (parsed.searchQuery) {
              skipGeocodeRef.current = true;
              setSearchQuery(parsed.searchQuery);
            }
            if (parsed.searchRadius) setSearchRadius(parsed.searchRadius);
            if (parsed.filterType) setFilterType(parsed.filterType);
            if (parsed.filterSpecies) setFilterSpecies(parsed.filterSpecies);
            if (parsed.searchCoords) setSearchCoords(parsed.searchCoords);
            if (parsed.searchLocationName) setSearchLocationName(parsed.searchLocationName);
            if (parsed.locationVerified !== undefined) setLocationVerified(parsed.locationVerified);
            if (parsed.activeTab && !tabParam) setActiveTab(parsed.activeTab);
            if (parsed.expandedPetIds) setExpandedPetIds(parsed.expandedPetIds);

            // Scroll restoration: Multi-frame attempt to guarantee precision
            const restoreScroll = () => {
              if (parsed.targetPetId) {
                const el = document.getElementById(`lost-pet-${parsed.targetPetId}`);
                if (el) {
                  el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
                  return;
                }
              }
              if (parsed.scrollY !== undefined && parsed.scrollY > 0) {
                window.scrollTo({ top: parsed.scrollY, behavior: 'instant' });
              }
            };

            restoreScroll();
            requestAnimationFrame(restoreScroll);
            setTimeout(restoreScroll, 50);
            setTimeout(restoreScroll, 200);
          }
        } catch (e) {}
      }

      if (params.get('donation') === 'success') {
        setShowDonationSuccessToast(true);
        const url = new URL(window.location.href);
        url.searchParams.delete('donation');
        window.history.replaceState({}, '', url.toString());
      }
    }
  }, []);

  // Sync state changes to sessionStorage
  useEffect(() => {
    saveNavigationState();
  }, [searchQuery, searchRadius, filterType, filterSpecies, searchCoords, searchLocationName, locationVerified, activeTab, expandedPetIds]);

  const handleTabSwitch = (tab: 'board' | 'ai' | 'community') => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (tab === 'ai') {
        url.searchParams.set('tab', 'ai');
      } else if (tab === 'community') {
        url.searchParams.set('tab', 'community');
      } else {
        url.searchParams.delete('tab');
      }
      window.history.replaceState(null, '', url.pathname + url.search);
    }
  };

  const handleBlockUser = (emailToBlock: string) => {
    if (!emailToBlock) return;
    if (emailToBlock.toLowerCase().trim() === userEmail.toLowerCase().trim()) {
      alert("You cannot block yourself.");
      return;
    }
    if (!window.confirm("Are you sure you want to block this user? You will no longer see their posts.")) return;

    const nextBlocked = [...blockedEmails, emailToBlock.toLowerCase().trim()];
    setBlockedEmails(nextBlocked);
    if (typeof window !== 'undefined') {
      localStorage.setItem('lumo_blocked_emails', JSON.stringify(nextBlocked));
    }
    alert("User blocked successfully.");
  };

  const handleReportPost = async (postId: string, reportedEmail: string) => {
    if (!postId) return;
    const reason = window.prompt("Please enter the reason for reporting this post (e.g. Inappropriate Content, Spam, Harassment):");
    if (!reason || !reason.trim()) return;

    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reported_by_email: userEmail || 'guest@lumobitespet.com',
          reporter_email: userEmail || 'guest@lumobitespet.com',
          reported_email: reportedEmail || 'unknown@lumobitespet.com',
          reported_type: 'lost_pet',
          post_id: postId,
          post_type: 'lost_pet',
          reason: reason.trim(),
          details: `Reported Lost Pet Post ID: ${postId}`,
          status: 'pending'
        })
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to submit report');
      }

      alert("Thank you. The report has been submitted to administrators for review.");
    } catch (err: any) {
      alert(err.message || "Failed to submit report. Please try again.");
    }
  };

  const handleDeletePostDirectly = async (postId: string) => {
    if (!window.confirm("Are you sure you want to delete your post immediately? This cannot be undone.")) return;
    try {
      const res = await fetch('/api/lost-pets/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: postId, email: userEmail })
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to delete post');
      }
      alert("Post deleted successfully.");
      setPets(prev => prev.filter(p => p.id !== postId));
      setAiMatches(prev => prev.filter(p => p.id !== postId));
    } catch (err: any) {
      alert(err.message || "Failed to delete post. Please try again.");
    }
  };

  const [aiRadius, setAiRadius] = useState('10');
  const [aiTimeframe, setAiTimeframe] = useState('any');
  const [aiSpecies, setAiSpecies] = useState('all');
  const [aiMinScore, setAiMinScore] = useState(20);

  // Separate location state for AI tab
  const [aiSearchCoords, setAiSearchCoords] = useState<{lat: number, lng: number} | null>(null);
  const [aiLocationName, setAiLocationName] = useState('');
  const [aiLocationVerified, setAiLocationVerified] = useState(false);
  const [isDetectingAiLocation, setIsDetectingAiLocation] = useState(false);

  // ── Tab 1: Geocode on searchQuery change ──────────────────────────────────
  useEffect(() => {
    if (skipGeocodeRef.current) {
      skipGeocodeRef.current = false;
      return;
    }

    if (!searchQuery.trim()) {
      setSearchCoords(null);
      setLocationVerified(false);
      return;
    }

    const geocode = async () => {
      setIsGeocoding(true);
      setLocationVerified(false);
      try {
        const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
        if (!apiKey) return;
        const res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(searchQuery)}&key=${apiKey}`);
        const data = await res.json();
        if (data.results && data.results.length > 0) {
          const lat = data.results[0].geometry.location.lat;
          const lng = data.results[0].geometry.location.lng;
          setSearchCoords({ lat, lng });
          setSearchLocationName(data.results[0].formatted_address);
          setLocationVerified(true);
        } else {
          setSearchCoords(null);
          setSearchLocationName('');
        }
      } catch (err) {
        setSearchCoords(null);
        setSearchLocationName('');
      } finally {
        setIsGeocoding(false);
      }
    };

    const delay = setTimeout(geocode, 600);
    return () => clearTimeout(delay);
  }, [searchQuery]);

  // ── Tab 1: Use My Location ────────────────────────────────────────────────
  const handleUseMyLocation = async () => {
    try {
      setIsDetectingLocation(true);
      setIsGeocoding(true);
      setLocationVerified(false);

      if (Capacitor.isNativePlatform()) {
        const permission = await Geolocation.requestPermissions();
        if (permission.location !== 'granted') {
          alert('Location permission is required to use this feature. Please enable it in your device settings.');
          setIsGeocoding(false);
          setIsDetectingLocation(false);
          return;
        }
      }

      const position = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000 });
      const lat = position.coords.latitude;
      const lng = position.coords.longitude;

      try {
        const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
        if (!apiKey) return;
        const res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${apiKey}`);
        const data = await res.json();
        if (data.results && data.results.length > 0) {
          const locationName = data.results[0].formatted_address || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
          skipGeocodeRef.current = true;
          setSearchQuery(locationName);
          setSearchCoords({ lat, lng });
          setSearchLocationName(locationName);
          setLocationVerified(true);
        } else {
          alert('Could not determine your location name.');
        }
      } catch (e) {
        console.error('Reverse geocoding error:', e);
        alert('Failed to parse your location name.');
      }
    } catch (error: any) {
      console.error('Geolocation error:', error);
      alert('Unable to get your location. Please enter your city manually.');
      document.getElementById('locationSearchInput')?.focus();
    } finally {
      setIsGeocoding(false);
      setIsDetectingLocation(false);
    }
  };

  // ── Tab 2: Use My Location (AI-only, separate state) ─────────────────────
  const handleUseMyLocationAI = async () => {
    try {
      setIsDetectingAiLocation(true);

      if (Capacitor.isNativePlatform()) {
        const permission = await Geolocation.requestPermissions();
        if (permission.location !== 'granted') {
          alert('Location permission is required. Please enable it in your device settings.');
          setIsDetectingAiLocation(false);
          return;
        }
      }

      const position = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 10000 });
      const lat = position.coords.latitude;
      const lng = position.coords.longitude;

      try {
        const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
        if (!apiKey) {
          setAiSearchCoords({ lat, lng });
          setAiLocationName(`${lat.toFixed(4)}, ${lng.toFixed(4)}`);
          setAiLocationVerified(true);
          return;
        }
        const res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${apiKey}`);
        const data = await res.json();
        const locationName = data.results?.[0]?.formatted_address || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
        setAiSearchCoords({ lat, lng });
        setAiLocationName(locationName);
        setAiLocationVerified(true);
      } catch (e) {
        setAiSearchCoords({ lat, lng });
        setAiLocationName(`${lat.toFixed(4)}, ${lng.toFixed(4)}`);
        setAiLocationVerified(true);
      }
    } catch (error: any) {
      console.error('AI geolocation error:', error);
      alert('Unable to get your location.');
    } finally {
      setIsDetectingAiLocation(false);
    }
  };

  // ── Tab 2: Photo upload ───────────────────────────────────────────────────
  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const MAX_WIDTH = 1200;
        const MAX_HEIGHT = 1200;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height = Math.round((height * MAX_WIDTH) / width);
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width = Math.round((width * MAX_HEIGHT) / height);
            height = MAX_HEIGHT;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const compressedBase64 = canvas.toDataURL('image/jpeg', 0.8);
          setUploadedPhoto(compressedBase64);
        } else {
          setUploadedPhoto(event.target?.result as string);
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  // ── Tab 2: AI Match Search ────────────────────────────────────────────────
  const handleAIMatchSearch = async () => {
    if (aiSearchTab === 'photo' && !uploadedPhoto) {
      alert('Please upload a photo first.');
      return;
    }
    if (aiSearchTab === 'text' && !petDescription.trim()) {
      alert('Please enter a description of your pet.');
      return;
    }

    const activeUserEmail = getSignedInUserEmail();
    if (!activeUserEmail) {
      setAiLimitReason('Please sign in to use AI features.');
      setIsAiLimitModalOpen(true);
      return;
    }

    setAiLoading(true);
    setAiError(null);
    setAiSearchDone(false);
    setAiLoadingStep(aiSearchTab === 'photo' ? 'AI is analyzing photo...' : 'AI is analyzing description...');

    try {
      const payload: any = {
        radius: aiSearchCoords ? aiRadius : 'any',
        timeframe: aiTimeframe,
        species: aiSpecies,
        minMatchScore: aiMinScore,
        email: activeUserEmail
      };

      if (aiSearchTab === 'photo') {
        payload.photo = uploadedPhoto;
      } else {
        payload.description = petDescription;
      }

      if (aiSearchCoords) {
        payload.lat = aiSearchCoords.lat;
        payload.lng = aiSearchCoords.lng;
      }

      setAiLoadingStep('Scanning & matching database...');

      const res = await fetch('/api/lost-pets/search-by-photo', {
        method: 'POST',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 429 || data.error?.toLowerCase().includes('limit') || data.error?.toLowerCase().includes('sign in') || data.error?.toLowerCase().includes('checks')) {
          setAiLimitReason(data.error || 'Limit reached');
          if (typeof data.isPro === 'boolean') setAiLimitIsPro(data.isPro);
          setIsAiLimitModalOpen(true);
          return;
        }
        throw new Error(data.error || 'Failed to search for matches.');
      }

      setAiMatches(data.matches || []);
      setAiSearchDone(true);
    } catch (err: any) {
      console.error(err);
      setAiError(err.message || 'An error occurred during search.');
    } finally {
      setAiLoading(false);
    }
  };

  const petsRef = useRef(pets);
  petsRef.current = pets;

  // Real-time continuous scroll tracker
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let timeoutId: any = null;
    const handleScroll = () => {
      if (timeoutId) clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        try {
          const existing = sessionStorage.getItem('lumo_lost_pets_search_state');
          const parsed = existing ? JSON.parse(existing) : {};
          parsed.scrollY = window.scrollY;
          if (window.scrollY === 0) {
            delete parsed.targetPetId;
          }
          sessionStorage.setItem('lumo_lost_pets_search_state', JSON.stringify(parsed));
        } catch (e) {}
      }, 50);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, []);

  // ── Tab 1: Fetch pets from DB ─────────────────────────────────────────────
  const fetchPets = useCallback(async (showRefreshIndicator = false) => {
    if (isGeocoding) return;
    if (showRefreshIndicator) {
      setIsRefreshing(true);
    } else if (petsRef.current.length === 0) {
      setLoading(true);
    }

    const ctx = currentContextRef.current;
    try {
      const params = new URLSearchParams();
      if (ctx.filterType !== 'all') params.append('type', ctx.filterType);
      if (ctx.filterSpecies !== 'all') params.append('species', ctx.filterSpecies);

      if (ctx.searchQuery) {
        if (ctx.searchCoords) {
          params.append('lat', ctx.searchCoords.lat.toString());
          params.append('lng', ctx.searchCoords.lng.toString());
          if (ctx.searchRadius !== 'any') params.append('radius', ctx.searchRadius);
        } else {
          params.append('q', ctx.searchQuery);
        }
      }

      const res = await fetch(`/api/lost-pets?${params.toString()}`, {
        headers: getSessionAuthHeaders(),
      });
      const data = await res.json();
      if (res.ok) {
        const fetched = data.pets || [];
        setPets(fetched);
        if (typeof window !== 'undefined') {
          try {
            sessionStorage.setItem('lumo_lost_pets_feed_cache', JSON.stringify(fetched));
          } catch (e) {}
        }
        // Multi-frame scroll restoration check after network data arrives
        requestAnimationFrame(() => {
          try {
            const saved = sessionStorage.getItem('lumo_lost_pets_search_state');
            if (saved) {
              const parsed = JSON.parse(saved);
              if (parsed.targetPetId) {
                const el = document.getElementById(`lost-pet-${parsed.targetPetId}`);
                if (el) {
                  el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
                  return;
                }
              }
              if (parsed.scrollY !== undefined && parsed.scrollY > 0) {
                window.scrollTo({ top: parsed.scrollY, behavior: 'instant' });
              }
            }
          } catch (e) {}
        });
      }
    } catch (err) {
      console.error(err);
    } finally {
      if (showRefreshIndicator) setIsRefreshing(false);
      else setLoading(false);
    }
  }, [isGeocoding]);

  useEffect(() => { fetchPets(false); }, [searchQuery, searchCoords, searchRadius, filterType, filterSpecies, isGeocoding, fetchPets]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') fetchPets(false);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [fetchPets]);

  useEffect(() => {
    const syncAuth = () => {
      const email = typeof window !== 'undefined' ? getSignedInUserEmail() : '';
      if (email !== userEmail) {
        setUserEmail(email);
        fetchPets(false);
      }
    };
    const handleStorageChange = (e: StorageEvent) => {
      syncAuth();
    };
    const handleFocus = () => {
      syncAuth();
    };
    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('lumo-pro-update', syncAuth);
    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('lumo-pro-update', syncAuth);
    };
  }, [userEmail, fetchPets]);

  // Pull-to-refresh
  const handleTouchStart = (e: React.TouchEvent) => {
    if (window.scrollY === 0) { isPullingRef.current = true; pullStartYRef.current = e.touches[0].clientY; }
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isPullingRef.current) return;
    const delta = e.touches[0].clientY - pullStartYRef.current;
    if (delta > 0 && window.scrollY === 0) setPullDownY(Math.min(delta * 0.4, 80));
    else { isPullingRef.current = false; setPullDownY(0); }
  };
  const handleTouchEnd = () => {
    if (pullDownY > 60 && !isRefreshing) fetchPets(true).finally(() => setPullDownY(0));
    else setPullDownY(0);
    isPullingRef.current = false;
  };

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[#F7F3EE] font-sans flex flex-col relative">
      
      <div
        className="flex-1 flex flex-col w-full relative pt-2 md:pt-20"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{ transform: `translateY(${pullDownY}px)`, transition: isPullingRef.current ? 'none' : 'transform 0.3s ease-out' }}
      >
        {(pullDownY > 0 || isRefreshing) && (
          <div className="absolute top-0 left-0 w-full flex justify-center pt-8 z-50 animate-fade-in" style={{ transform: isRefreshing ? 'none' : `translateY(${pullDownY}px)` }}>
            <div className="bg-white rounded-full shadow-md py-2.5 px-4 flex items-center justify-center gap-2 border border-[#E8DDD4] text-[#8B5E3C] font-bold text-xs">
              {isRefreshing ? (
                <><Loader2 className="w-4 h-4 text-[#8B5E3C] animate-spin" /><span>Refreshing...</span></>
              ) : (
                <RefreshCw className="w-4 h-4 text-[#8B5E3C]" style={{ transform: `rotate(${pullDownY * 3}deg)` }} />
              )}
            </div>
          </div>
        )}

        <main className="max-w-7xl mx-auto px-4 md:px-8 lg:px-12 py-8 md:py-12 w-full">

          {showDonationSuccessToast && (
            <div className="bg-amber-50 border border-amber-200 text-amber-900 p-4 sm:p-5 rounded-2xl mb-6 flex items-center justify-between gap-3.5 shadow-xs animate-fade-in">
              <div className="flex items-center gap-3">
                <span className="text-2xl">💖</span>
                <p className="text-xs sm:text-sm font-bold text-amber-950">
                  Thank you so much for supporting Lumo Bites! Your contribution keeps lost pet reunions 100% free for everyone.
                </p>
              </div>
              <button
                onClick={() => setShowDonationSuccessToast(false)}
                className="text-xs font-bold text-amber-800 hover:text-amber-950 px-2 py-1 rounded-lg hover:bg-amber-100 transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          {/* ── Page Header ── */}
          <div className="flex flex-col md:flex-row justify-between items-center mb-4 md:mb-8 gap-4 md:gap-6">
            <div className="text-center md:text-left">
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#2B231D] tracking-tight mb-2">Community Pet Board</h1>
              <p className="text-sm sm:text-base font-normal text-[#2B231D] leading-relaxed">Help reunite lost pets with their families in your neighborhood.</p>
            </div>
            <div className="flex items-center gap-2.5 flex-wrap justify-center sm:justify-end">
              <Link
                href="/lost-pets/support"
                className="bg-white hover:bg-[#FAF6F4] text-[#8B5E3C] hover:text-[#7A5234] border border-[#E8DDD4] font-bold py-2.5 px-4 md:py-3.5 md:px-5 text-xs md:text-sm rounded-xl transition-all shadow-2xs hover:shadow-xs flex items-center gap-1.5"
              >
                <Heart className="w-4 h-4 fill-amber-500 text-amber-500" />
                <span>Support Our Mission</span>
              </Link>
              <Link 
                href="/lost-pets/post" 
                className="bg-[#E05A47] hover:bg-[#C94735] text-white font-bold py-2.5 px-6 md:py-3.5 md:px-8 text-xs md:text-sm rounded-xl transition-all transform hover:scale-105 shadow-md hover:shadow-lg flex items-center gap-2 flex-shrink-0"
              >
                <PawPrint className="w-4 h-4" />
                <span>Report Lost/Found Pet</span>
              </Link>
            </div>
          </div>

          {/* ── Tab Switcher ── */}
          <div className="flex justify-center mb-6 border-b border-[#E8DDD4] pb-2 w-full">
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => handleTabSwitch('board')}
                className={`flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                  activeTab === 'board'
                    ? 'bg-[#8B5E3C] text-white shadow-sm'
                    : 'bg-[#FAF6F4] text-[#4A3E3D] hover:bg-[#E8DDD4]'
                }`}
              >
                <PawPrint className="w-4 h-4" />
                <span>Lost &amp; Found Board</span>
              </button>
              <button
                type="button"
                onClick={() => handleTabSwitch('ai')}
                className={`flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                  activeTab === 'ai'
                    ? 'bg-[#8B5E3C] text-white shadow-sm'
                    : 'bg-[#FAF6F4] text-[#4A3E3D] hover:bg-[#E8DDD4]'
                }`}
              >
                <Search className="w-4 h-4" />
                <span>AI Pet Search</span>
              </button>
              <button
                type="button"
                data-testid="lost-pets-tab-community"
                onClick={() => handleTabSwitch('community')}
                className={`flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                  activeTab === 'community'
                    ? 'bg-[#8B5E3C] text-white shadow-sm'
                    : 'bg-[#FAF6F4] text-[#4A3E3D] hover:bg-[#E8DDD4]'
                }`}
              >
                <MessageSquare className="w-4 h-4" />
                <span>Community</span>
              </button>
            </div>
          </div>


          {/* ══════════════════════════════════════════════════════════════════
              TAB 1 — Lost & Found Board
          ══════════════════════════════════════════════════════════════════ */}
          {activeTab === 'board' && (
            <>
              {/* Filter Bar */}
              <div className="flex flex-col md:flex-row gap-4 bg-white border border-[#E8DDD4] rounded-2xl p-4 shadow-sm mb-8">
                <div className="flex-1 flex gap-2">
                  <div className="flex-1 relative">
                    <input
                      id="locationSearchInput"
                      type="text"
                      placeholder="Search by city or zip code..."
                      value={searchQuery}
                      onChange={(e) => { setSearchQuery(e.target.value); setLocationVerified(false); }}
                      className={`w-full bg-white border ${locationVerified ? 'border-green-500' : 'border-[#E8DDD4]'} rounded-xl px-3 py-2 md:px-4 md:py-3 text-xs md:text-sm text-[#2B231D] focus:outline-none focus:border-[#8B5E3C] font-medium pr-12 shadow-2xs`}
                    />
                    {isGeocoding && (
                      <div className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 border-2 border-[#8B5E3C] border-t-transparent rounded-full animate-spin" />
                    )}
                    {locationVerified && !isGeocoding && (
                      <div className="absolute right-4 top-1/2 -translate-y-1/2 text-green-500">
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>
                      </div>
                    )}
                    {locationVerified && !isGeocoding && searchCoords && (
                      <p className="mt-2 text-sm font-bold text-green-600 flex items-center gap-1 absolute -bottom-6 left-1">
                        <Check className="w-4 h-4 text-green-600 stroke-[3]" /> {searchLocationName}
                      </p>
                    )}
                  </div>
                  <button
                    onClick={handleUseMyLocation}
                    type="button"
                    disabled={isDetectingLocation}
                    className={`bg-white hover:bg-[#FAF6F4] border border-[#E8DDD4] rounded-xl px-3 py-2 md:px-4 md:py-3 text-[16px] md:text-sm text-[#8B5E3C] font-semibold flex items-center gap-2 transition duration-200 shrink-0 shadow-2xs ${isDetectingLocation ? 'opacity-70 cursor-not-allowed' : ''}`}
                    title="Use my current location"
                  >
                    {isDetectingLocation ? (
                      <><RefreshCw className="w-4 h-4 animate-spin text-[#8B5E3C]" /><span className="hidden sm:inline">Detecting location...</span></>
                    ) : (
                      <><MapPin className="w-4 h-4" /><span className="hidden sm:inline">Use My Location</span></>
                    )}
                  </button>
                </div>
                <select value={searchRadius} onChange={(e) => setSearchRadius(e.target.value)} className={`bg-white border border-[#E8DDD4] rounded-xl px-3 py-2 md:px-4 md:py-3 text-xs md:text-sm text-[#2B231D] focus:outline-none focus:border-[#8B5E3C] font-medium shadow-2xs ${!searchCoords && searchQuery ? 'opacity-50 cursor-not-allowed' : ''}`} disabled={!searchCoords && !!searchQuery}>
                  <option value="10">Within 10 miles</option>
                  <option value="25">Within 25 miles</option>
                  <option value="50">Within 50 miles</option>
                  <option value="100">Within 100 miles</option>
                </select>
                <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className="bg-white border border-[#E8DDD4] rounded-xl px-3 py-2 md:px-4 md:py-3 text-xs md:text-sm text-[#2B231D] focus:outline-none focus:border-[#8B5E3C] font-medium shadow-2xs">
                  <option value="all">All Types</option>
                  <option value="lost">Lost Pets</option>
                  <option value="found">Found Pets</option>
                </select>
                <select value={filterSpecies} onChange={(e) => setFilterSpecies(e.target.value)} className="bg-white border border-[#E8DDD4] rounded-xl px-3 py-2 md:px-4 md:py-3 text-xs md:text-sm text-[#2B231D] focus:outline-none focus:border-[#8B5E3C] font-medium shadow-2xs">
                  <option value="all">All Species</option>
                  <option value="dog">Dogs</option>
                  <option value="cat">Cats</option>
                  <option value="other">Other</option>
                </select>
              </div>

              {/* Pet Results */}
              <div>
                {loading ? (
                  <div className="text-center py-20 text-[#8B5E3C] font-bold text-lg animate-pulse">Loading pets...</div>
                ) : pets.length === 0 ? (
                  <div className="text-center bg-white p-16 rounded-3xl border border-[#E8DDD4] shadow-sm">
                    <Footprints className="w-12 h-12 text-[#8B5E3C] mx-auto mb-4" />
                    <h3 className="text-2xl font-bold text-[#4A3E3D] mb-2">
                      {searchCoords && searchRadius !== 'any' ? `No pets found within ${searchRadius} miles of this location` : 'No pets found'}
                    </h3>
                    <p className="text-[#8B7E7D]">Try expanding your search distance or adjusting filters.</p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-8">
                    {/* Full-Width Interactive Map */}
                    <div
                      data-testid="lost-pets-map-container"
                      className="w-full h-[300px] md:h-[420px] rounded-2xl md:rounded-3xl overflow-hidden shadow-sm border border-[#E8DDD4]"
                    >
                      <LostPetsUnifiedMapWrapper
                        pets={pets}
                        searchCoords={searchCoords}
                        searchRadius={searchRadius}
                        selectedItem={selectedMapItem}
                        onSelectItem={setSelectedMapItem}
                      />
                    </div>

                    {/* Pets Grid */}
                    <div className="w-full">
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
                        {pets
                          .filter(pet => !pet.contact_email || !blockedEmails.includes(pet.contact_email.toLowerCase().trim()))
                          .map((pet) => (
                          <div 
                            key={pet.id} 
                            id={`lost-pet-${pet.id}`}
                            tabIndex={0}
                            role="link"
                            aria-label={`View details for ${pet.pet_name || 'Lost Pet'}`}
                            onClick={(e) => handleCardClick(e, pet.id)}
                            onKeyDown={(e) => handleCardKeyDown(e, pet.id)}
                            style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
                            className="bg-white rounded-2xl sm:rounded-3xl overflow-hidden border border-[#DFD3C7] shadow-xs hover:shadow-xl transition-all duration-300 transform hover:-translate-y-1 hover:border-[#8B5E3C]/50 flex flex-col cursor-pointer group focus:outline-none focus:ring-2 focus:ring-[#8B5E3C]"
                          >
                            {/* Multi-Photo Carousel Container with dots & full uncropped display */}
                            <LostPetCardCarousel 
                              photos={pet.photos && pet.photos.length > 0 ? pet.photos : (pet.photo_url ? [pet.photo_url] : [])} 
                              petName={pet.pet_name} 
                              status={pet.status} 
                              petType={pet.type || pet.pet_type} 
                            />

                            {/* Card Details: tight & compact */}
                            <div className="p-3.5 sm:p-4 flex flex-col flex-1">
                              <div className="flex justify-between items-start mb-1">
                                <h3 className="text-lg sm:text-xl font-black text-[#4A3E3D] truncate pr-2 group-hover:text-[#8B5E3C] transition-colors">{pet.pet_name || 'Unknown Pet'}</h3>
                                <span className="text-[10px] font-bold text-[#8B5E3C] bg-[#FAF6F4] border border-[#E8DDD4] px-1.5 py-0.5 rounded capitalize">{pet.species}</span>
                              </div>
                              <p className="text-xs font-semibold text-[#8B7E7D] mb-2 flex flex-col gap-0.5">
                                <span className="flex items-center gap-1 truncate"><MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" /> {formatPublicCity(pet.city) || pet.city}{pet.zip_code && `, ${pet.zip_code}`}</span>
                                {pet.distance !== undefined && pet.distance !== null && (
                                  <span className="inline-flex w-fit text-[#8B5E3C] font-black text-[10px] bg-[#F5EDE4] px-1.5 py-0.5 rounded uppercase tracking-wide">
                                    {pet.distance < 0.1 ? '< 0.1 mi away' : `${pet.distance.toFixed(1)} mi away`}
                                  </span>
                                )}
                              </p>
                              <p className="text-[#555] text-xs leading-relaxed mb-3 line-clamp-2 flex-1">{pet.description}</p>
                              <div className="border-t border-[#E8DDD4] pt-2.5 mt-auto">
                                <div className="flex justify-between items-center mb-2 text-[11px] text-[#8B7E7D]">
                                  <span className="font-semibold">
                                    {pet.type === 'lost' ? 'Lost:' : 'Found:'} {new Date(pet.date_lost_found).toLocaleDateString()}
                                  </span>
                                  <span>{formatDistanceToNow(new Date(pet.created_at))} ago</span>
                                </div>
                                <div className="flex gap-2 w-full">
                                  <Link 
                                    href={`/lost-pets/${pet.id}`} 
                                    onClick={() => saveNavigationState(pet.id)}
                                    className="flex-1 text-center bg-[#FAF6F4] hover:bg-[#F0E6DD] border border-[#E8DDD4] text-[#8B5E3C] font-bold py-2 rounded-xl transition-colors text-xs"
                                  >
                                    View Details &amp; Help
                                  </Link>
                                  {pet.status !== 'resolved' && !(pet.is_own_post || (userEmail && pet.contact_email && userEmail.toLowerCase().trim() === pet.contact_email.toLowerCase().trim())) && (
                                    <button 
                                      type="button"
                                      onClick={(e) => handleOpenChat(e, pet)}
                                      className="px-3 bg-[#8B5E3C] hover:bg-[#70482D] text-white font-bold py-2 rounded-xl transition-colors text-xs flex items-center gap-1 cursor-pointer shadow-xs"
                                      title={`Message ${pet.type === 'lost' ? 'Owner' : 'Finder'}`}
                                    >
                                      <MessageSquare className="w-3.5 h-3.5 text-white" /> Message
                                    </button>
                                  )}
                                  {pet.is_own_post || (userEmail && pet.contact_email && pet.contact_email.toLowerCase().trim() === userEmail.toLowerCase().trim()) ? (
                                    <button 
                                      onClick={() => handleDeletePostDirectly(pet.id)}
                                      className="px-2.5 border border-red-200 text-red-600 bg-red-50 hover:bg-red-100 rounded-xl transition-colors font-bold text-xs cursor-pointer"
                                      title="Delete immediately"
                                    >
                                      Delete
                                    </button>
                                  ) : (
                                    <>
                                      <button 
                                        onClick={() => handleReportPost(pet.id, pet.contact_email)}
                                        className="px-2 border border-gray-200 text-gray-500 hover:text-red-600 rounded-xl transition-colors font-bold text-xs cursor-pointer"
                                        title="Report post"
                                      >
                                        Flag
                                      </button>
                                      {pet.contact_email && (
                                        <button 
                                          onClick={() => handleBlockUser(pet.contact_email)}
                                          className="px-2 border border-gray-200 text-gray-500 hover:text-red-600 rounded-xl transition-colors font-bold text-xs cursor-pointer"
                                          title="Block poster"
                                        >
                                          Block
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                                
                                {/* Lighter Threads/Instagram Style Engagement Row */}
                                <div className="flex items-center gap-4 mt-3 pt-2.5 border-t border-[#F0E6DA]" onClick={e => e.stopPropagation()}>
                                  <FacebookReactionPicker
                                    itemId={pet.id}
                                    initialHelpfulCount={pet.reaction_count || 0}
                                    size="sm"
                                    showSummary={true}
                                    minimalHeartStyle={true}
                                    targetType="lost-pets"
                                  />

                                  <button
                                    type="button"
                                    onClick={(e) => handleCommentClick(e, pet.id)}
                                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6B5E57] hover:text-[#191919] transition-colors cursor-pointer select-none border-none bg-transparent p-1.5 rounded-lg hover:bg-black/[0.03]"
                                    title="View updates and comments"
                                  >
                                    <MessageSquare className="w-4 h-4 stroke-[1.8]" />
                                    <span>
                                      {pet.comment_count || 0}
                                    </span>
                                    <span className="md:hidden flex items-center">
                                      {expandedPetIds[pet.id] ? (
                                        <ChevronUp className="w-3.5 h-3.5 ml-0.5" />
                                      ) : null}
                                    </span>
                                  </button>
                                </div>

                                {/* Mobile-only Inline Expandable Comment Thread Section */}
                                {expandedPetIds[pet.id] && (
                                  <div className="md:hidden border-t border-[#E8DDD4] pt-4 mt-4 animate-fade-in text-left" onClick={e => e.stopPropagation()}>
                                    {loadingCommentsMap[pet.id] ? (
                                      <div className="py-6 text-center text-xs text-[#8B5E3C] font-bold flex items-center justify-center gap-2 animate-pulse">
                                        <Loader2 className="w-4 h-4 animate-spin" /> Loading updates...
                                      </div>
                                    ) : (
                                      <div>
                                        <FacebookStyleCommentThread
                                          comments={petCommentsMap[pet.id] || []}
                                          currentUserEmail={userEmail}
                                          currentUserName={userEmail ? userEmail.split('@')[0] : ''}
                                          postAuthorEmail={pet.contact_email || ''}
                                          isPostAuthor={!!(pet.is_own_post || (userEmail && pet.contact_email && userEmail.toLowerCase().trim() === pet.contact_email.toLowerCase().trim()))}
                                          title={`Updates (${(petCommentsMap[pet.id] || []).length})`}
                                          placeholder="Share a sighting or update..."
                                          allowPhoto={true}
                                          signInPromptText="Sign in to post a sighting or comment"
                                          requireAuth={true}
                                          onAddComment={async (text, photoUrl, parentId, replyToName) => {
                                            let payloadText = text;
                                            if (parentId && replyToName) {
                                              payloadText = `[[reply_to:${parentId}:${replyToName}]] ${text}`;
                                            }

                                            const res = await fetch('/api/lost-pets/comments', {
                                              method: 'POST',
                                              headers: { 'Content-Type': 'application/json' },
                                              body: JSON.stringify({
                                                lost_pet_id: pet.id,
                                                author_name: userEmail ? userEmail.split('@')[0] : 'Community Member',
                                                comment_text: payloadText,
                                                author_email: userEmail,
                                                photo_url: photoUrl
                                              })
                                            });
                                            const data = await res.json();
                                            if (!res.ok) throw new Error(data.error || 'Failed to post update');
                                            if (data.comment) {
                                              setPetCommentsMap(prev => ({
                                                ...prev,
                                                [pet.id]: [...(prev[pet.id] || []), data.comment]
                                              }));
                                              setPets(prev => prev.map(p => p.id === pet.id ? { ...p, comment_count: (p.comment_count || 0) + 1 } : p));
                                            }
                                          }}
                                          onDeleteComment={async (commentId) => {
                                            if (!window.confirm("Are you sure you want to delete this comment?")) return;

                                            const res = await fetch('/api/lost-pets/comments', {
                                              method: 'DELETE',
                                              headers: { 'Content-Type': 'application/json' },
                                              body: JSON.stringify({ comment_id: commentId, email: userEmail })
                                            });

                                            if (!res.ok) {
                                              const data = await res.json();
                                              throw new Error(data.error || 'Failed to delete comment');
                                            }

                                            setPetCommentsMap(prev => ({
                                              ...prev,
                                              [pet.id]: (prev[pet.id] || []).filter(c => c.id !== commentId)
                                            }));
                                            setPets(prev => prev.map(p => p.id === pet.id ? { ...p, comment_count: Math.max(0, (p.comment_count || 1) - 1) } : p));
                                          }}
                                        />

                                        <div className="pt-3 text-center">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              toggleExpandPet(pet.id);
                                            }}
                                            className="text-xs font-bold text-gray-400 hover:text-gray-600 transition-colors cursor-pointer border-none bg-transparent"
                                          >
                                            ▲ Hide comments
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              TAB 2 — AI Pet Search
          ══════════════════════════════════════════════════════════════════ */}
          {activeTab === 'ai' && (
            !userEmail ? (
              <div className="text-center py-12">
                <p className="text-gray-500 mb-4">Sign in to use AI Pet Matching</p>
                <button
                  onClick={() => window.dispatchEvent(new Event('lumo-open-signin'))}
                  className="bg-[#8B5E3C] text-white px-6 py-3 rounded-xl font-medium"
                >
                  Sign In — It's Free
                </button>
              </div>
            ) : (
            <div className="space-y-6">
              {/* AI Panel Card */}
              <div style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
                className="bg-white border border-[#DFD3C7] rounded-3xl p-6 shadow-xs animate-fade-in text-left">
                <div className="flex items-center gap-2.5 mb-5">
                  <Search className="w-6 h-6 text-[#8B5E3C]" />
                  <div>
                    <h3 className="text-xl font-black text-[#4A3E3D]">AI Pet Matching</h3>
                    <p className="text-xs text-[#8B7E7D] mt-0.5">
                      Upload a photo or describe your lost pet → AI searches all found pet reports for matches
                    </p>
                  </div>
                </div>

                {/* Photo / Text tabs */}
                <div className="flex gap-2 mb-6 border-b border-[#E8DDD4] pb-2">
                  <button
                    type="button"
                    onClick={() => setAiSearchTab('photo')}
                    className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
                      aiSearchTab === 'photo'
                        ? 'bg-[#8B5E3C] text-white shadow-sm'
                        : 'bg-white text-[#4A3E3D] border border-[#E8DDD4] hover:bg-[#FAF6F4] shadow-2xs'
                    }`}
                  >
                    <Camera className="w-3.5 h-3.5" /> Search by Photo
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiSearchTab('text')}
                    className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
                      aiSearchTab === 'text'
                        ? 'bg-[#8B5E3C] text-white shadow-sm'
                        : 'bg-white text-[#4A3E3D] border border-[#E8DDD4] hover:bg-[#FAF6F4] shadow-2xs'
                    }`}
                  >
                    <PenLine className="w-3.5 h-3.5" /> Describe Pet instead
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {/* Input column */}
                  <div className="md:col-span-2 space-y-4">
                    {aiSearchTab === 'photo' ? (
                      <div className="flex flex-col items-center justify-center border-2 border-dashed border-[#E8DDD4] rounded-2xl p-6 bg-white relative hover:bg-[#FAF6F4] transition-colors shadow-2xs">
                        {uploadedPhoto ? (
                          <div className="flex flex-col items-center gap-3">
                            <img src={uploadedPhoto} alt="Uploaded pet preview" className="max-h-48 object-contain rounded-xl shadow-sm" />
                            <button type="button" onClick={() => setUploadedPhoto(null)} className="text-xs font-bold text-red-600 hover:underline cursor-pointer">Remove Photo</button>
                          </div>
                        ) : (
                          <label className="flex flex-col items-center gap-2 cursor-pointer w-full h-full py-6">
                            <Camera className="w-10 h-10 text-[#8B5E3C]" />
                            <span className="text-sm font-bold text-[#8B5E3C]">Upload Photo</span>
                            <span className="text-xs text-[#8B7E7D]">JPEG or PNG image of your pet</span>
                            <input type="file" accept="image/*" onChange={handlePhotoChange} className="hidden" />
                          </label>
                        )}
                      </div>
                    ) : (
                      <textarea
                        value={petDescription}
                        onChange={(e) => setPetDescription(e.target.value)}
                        placeholder="e.g. Golden retriever, red collar, white spot on chest, friendly"
                        className="w-full h-40 bg-white border border-[#E8DDD4] rounded-2xl p-4 text-[#4A3E3D] focus:outline-none focus:border-[#8B5E3C] text-sm resize-none shadow-2xs"
                      />
                    )}

                    {/* Location for radius search */}
                    <div>
                      <label className="text-[11px] font-black text-[#4A3E3D] uppercase tracking-wider block mb-2">Search Location (for radius filter)</label>
                      <div className="flex gap-2">
                        <div className="flex-1 relative">
                          <div className={`w-full bg-[#FAF6F4] border ${aiLocationVerified ? 'border-green-500' : 'border-[#E8DDD4]'} rounded-xl px-4 py-3 text-sm text-[#4A3E3D]`}>
                            {aiLocationVerified ? (
                              <span className="flex items-center gap-2 font-semibold">
                                <Check className="w-4 h-4 text-green-600 stroke-[3]" />
                                <span className="truncate text-green-700">{aiLocationName}</span>
                              </span>
                            ) : (
                              <span className="text-[#8B7E7D]">No location set — distance filter disabled</span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleUseMyLocationAI}
                          disabled={isDetectingAiLocation}
                          className={`bg-[#FAF6F4] hover:bg-[#E8DDD4] border border-[#E8DDD4] rounded-xl px-4 py-3 text-[#8B5E3C] font-semibold flex items-center gap-2 transition duration-200 shrink-0 ${isDetectingAiLocation ? 'opacity-70 cursor-not-allowed' : ''}`}
                        >
                          {isDetectingAiLocation ? (
                            <><RefreshCw className="w-4 h-4 animate-spin text-[#8B5E3C]" /><span className="hidden sm:inline text-sm">Detecting...</span></>
                          ) : (
                            <><MapPin className="w-4 h-4" /><span className="hidden sm:inline text-sm">Use My Location</span></>
                          )}
                        </button>
                        {aiLocationVerified && (
                          <button type="button" onClick={() => { setAiSearchCoords(null); setAiLocationName(''); setAiLocationVerified(false); }} className="text-xs font-bold text-red-500 hover:underline px-2">Clear</button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Filters column */}
                  <div className="space-y-4">
                    <h4 className="text-xs font-black text-[#4A3E3D] uppercase tracking-wider">AI Search Options</h4>
                    <div className="space-y-3">
                      <div>
                        <label className="text-[11px] font-bold text-[#8B7E7D] block mb-1">Search Distance</label>
                        <select value={aiRadius} onChange={(e) => setAiRadius(e.target.value)} disabled={!aiLocationVerified} className={`w-full bg-[#FAF6F4] border border-[#E8DDD4] rounded-xl px-3 py-2 text-xs text-[#4A3E3D] focus:outline-none focus:border-[#8B5E3C] ${!aiLocationVerified ? 'opacity-50 cursor-not-allowed' : ''}`}>
                          <option value="5">Within 5 miles</option>
                          <option value="10">Within 10 miles</option>
                          <option value="25">Within 25 miles</option>
                          <option value="50">Within 50 miles</option>
                        </select>
                        {!aiLocationVerified && <p className="text-[10px] text-[#8B7E7D] mt-1">Set location above to enable</p>}
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-[#8B7E7D] block mb-1">Found Within</label>
                        <select value={aiTimeframe} onChange={(e) => setAiTimeframe(e.target.value)} className="w-full bg-[#FAF6F4] border border-[#E8DDD4] rounded-xl px-3 py-2 text-xs text-[#4A3E3D] focus:outline-none focus:border-[#8B5E3C]">
                          <option value="today">Today</option>
                          <option value="3days">Last 3 days</option>
                          <option value="week">Last week</option>
                          <option value="month">Last month</option>
                          <option value="any">Any time</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-[#8B7E7D] block mb-1">Species</label>
                        <select value={aiSpecies} onChange={(e) => setAiSpecies(e.target.value)} className="w-full bg-[#FAF6F4] border border-[#E8DDD4] rounded-xl px-3 py-2 text-xs text-[#4A3E3D] focus:outline-none focus:border-[#8B5E3C]">
                          <option value="all">All Species</option>
                          <option value="dog">Dogs</option>
                          <option value="cat">Cats</option>
                          <option value="other">Other</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-[#8B7E7D] block mb-1">Min Match Score</label>
                        <select value={aiMinScore} onChange={(e) => setAiMinScore(parseInt(e.target.value))} className="w-full bg-[#FAF6F4] border border-[#E8DDD4] rounded-xl px-3 py-2 text-xs text-[#4A3E3D] focus:outline-none focus:border-[#8B5E3C]">
                          <option value="10">Any match (10%+)</option>
                          <option value="20">Broad match (20%+)</option>
                          <option value="30">Fair match (30%+)</option>
                          <option value="50">Good match (50%+)</option>
                          <option value="70">Strong match (70%+)</option>
                          <option value="85">Excellent match (85%+)</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Action row */}
                <div className="mt-6 pt-4 border-t border-[#E8DDD4] flex flex-col sm:flex-row items-center justify-between gap-4">
                  {aiError && <span className="text-xs font-bold text-red-600 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> {aiError}</span>}
                  {!aiError && !aiLocationVerified && (
                    <span className="text-sm text-gray-500">
                      Please use "Use My Location" or enter a city to search
                    </span>
                  )}
                  {!aiError && aiLocationVerified && (
                    <span className="text-xs text-[#8B7E7D]">
                      {aiSearchTab === 'photo'
                        ? 'Note: Max size 5MB. AI will analyze the picture characteristics.'
                        : 'Note: Provide details like collar color, special markings, eye color, etc.'}
                    </span>
                  )}
                  {aiLoading ? (
                    <div className="flex items-center gap-2 bg-[#8B5E3C] text-white py-3 px-8 rounded-full font-bold text-sm shadow-md">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{aiLoadingStep}</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleAIMatchSearch}
                      disabled={!aiLocationVerified}
                      className={`bg-[#8B5E3C] hover:bg-[#7A5234] text-white font-bold py-3 px-8 rounded-full transition-transform transform shadow-md flex items-center gap-2 text-sm ${!aiLocationVerified ? 'opacity-50 cursor-not-allowed' : 'hover:scale-105 cursor-pointer'}`}
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>Scan &amp; Match Pet</span>
                    </button>
                  )}
                </div>
              </div>

              {/* AI Results */}
              {aiSearchDone && !aiLoading && (
                <div>
                  {aiMatches.length === 0 ? (
                    <div className="text-center bg-white p-16 rounded-3xl border border-[#E8DDD4] shadow-sm">
                      <Footprints className="w-12 h-12 text-[#8B5E3C] mx-auto mb-4" />
                      <h3 className="text-2xl font-bold text-[#4A3E3D] mb-2">No matching found pets for your criteria</h3>
                      <p className="text-[#8B7E7D]">Try lowering the match score threshold, widening the radius, or using &quot;Any time&quot; for timeframe.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {aiMatches
                        .filter(pet => !pet.contact_email || !blockedEmails.includes(pet.contact_email.toLowerCase().trim()))
                        .map((pet) => (
                        <div 
                          key={pet.id} 
                          tabIndex={0}
                          role="link"
                          aria-label={`View details for ${pet.pet_name || 'Lost Pet'}`}
                          onClick={(e) => handleCardClick(e, pet.id)}
                          onKeyDown={(e) => handleCardKeyDown(e, pet.id)}
                          style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
                          className="bg-white rounded-2xl sm:rounded-3xl overflow-hidden border border-[#E8DDD4] shadow-sm hover:shadow-xl transition-all duration-300 transform hover:-translate-y-1 hover:border-[#8B5E3C]/40 flex flex-col cursor-pointer group focus:outline-none focus:ring-2 focus:ring-[#8B5E3C]"
                        >
                          {/* Multi-Photo Carousel Container */}
                          <LostPetCardCarousel 
                            photos={pet.photos && pet.photos.length > 0 ? pet.photos : (pet.photo_url ? [pet.photo_url] : [])} 
                            petName={pet.pet_name} 
                            status={pet.status} 
                            petType={pet.type || pet.pet_type} 
                          />

                          {/* Card Details: tight & compact */}
                          <div className="p-3.5 sm:p-4 flex flex-col flex-1">
                            {pet.matchSummary && (
                              <div className="mb-2 bg-[#FAF6F4] border border-[#E8DDD4] rounded-xl p-2 text-xs font-bold text-[#8B5E3C]">
                                <Sparkles className="w-3 h-3 inline mr-1" />{pet.matchSummary}
                              </div>
                            )}
                            <div className="flex justify-between items-start mb-1">
                              <h3 className="text-lg sm:text-xl font-black text-[#4A3E3D] truncate pr-2 group-hover:text-[#8B5E3C] transition-colors">{pet.pet_name || 'Unknown Pet'}</h3>
                              <span className="text-[10px] font-bold text-[#8B5E3C] bg-[#FAF6F4] border border-[#E8DDD4] px-1.5 py-0.5 rounded capitalize">{pet.species}</span>
                            </div>
                            <p className="text-xs font-semibold text-[#8B7E7D] mb-2 flex flex-col gap-0.5">
                              <span className="flex items-center gap-1 truncate"><MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" /> {formatPublicCity(pet.city) || pet.city}{pet.zip_code && `, ${pet.zip_code}`}</span>
                              {pet.distance !== undefined && pet.distance !== null && (
                                <span className="inline-flex w-fit text-[#8B5E3C] font-black text-[10px] bg-[#F5EDE4] px-1.5 py-0.5 rounded uppercase tracking-wide">
                                  {pet.distance < 0.1 ? '< 0.1 mi away' : `${pet.distance.toFixed(1)} mi away`}
                                </span>
                              )}
                            </p>
                            <p className="text-[#555] text-xs leading-relaxed mb-3 line-clamp-2 flex-1">{pet.description}</p>
                            <div className="border-t border-[#E8DDD4] pt-2.5 mt-auto">
                              <div className="flex justify-between items-center mb-2 text-[11px] text-[#8B7E7D]">
                                <span className="font-semibold">
                                  Found: {new Date(pet.date_lost_found).toLocaleDateString()}
                                </span>
                                <span>{formatDistanceToNow(new Date(pet.created_at))} ago</span>
                              </div>
                              <div className="flex gap-2 w-full">
                                <Link href={`/lost-pets/${pet.id}`} className="flex-1 text-center bg-[#FAF6F4] hover:bg-[#F0E6DD] border border-[#E8DDD4] text-[#8B5E3C] font-bold py-2 rounded-xl transition-colors text-xs">
                                  View Details &amp; Help
                                </Link>
                                {pet.status !== 'resolved' && !(userEmail && pet.contact_email && userEmail.toLowerCase().trim() === pet.contact_email.toLowerCase().trim()) && (
                                  <button 
                                    type="button"
                                    onClick={(e) => handleOpenChat(e, pet)}
                                    className="px-3 bg-[#8B5E3C] hover:bg-[#70482D] text-white font-bold py-2 rounded-xl transition-colors text-xs flex items-center gap-1 cursor-pointer shadow-xs"
                                    title={`Message ${pet.type === 'lost' ? 'Owner' : 'Finder'}`}
                                  >
                                    <MessageSquare className="w-3.5 h-3.5 text-white" /> Message
                                  </button>
                                )}
                                {userEmail && pet.contact_email && pet.contact_email.toLowerCase().trim() === userEmail.toLowerCase().trim() ? (
                                  <button 
                                    onClick={() => handleDeletePostDirectly(pet.id)}
                                    className="px-2.5 border border-red-200 text-red-600 bg-red-50 hover:bg-red-100 rounded-xl transition-colors font-bold text-xs cursor-pointer"
                                    title="Delete immediately"
                                  >
                                    Delete
                                  </button>
                                ) : (
                                  <>
                                    <button 
                                      onClick={() => handleReportPost(pet.id, pet.contact_email)}
                                      className="px-2 border border-gray-200 text-gray-500 hover:text-red-600 rounded-xl transition-colors font-bold text-xs cursor-pointer"
                                      title="Report post"
                                    >
                                      Flag
                                    </button>
                                    {pet.contact_email && (
                                      <button 
                                        onClick={() => handleBlockUser(pet.contact_email)}
                                        className="px-2 border border-gray-200 text-gray-500 hover:text-red-600 rounded-xl transition-colors font-bold text-xs cursor-pointer"
                                        title="Block poster"
                                      >
                                        Block
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                              <PostReactions postId={pet.id} />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            )
          )}

          {activeTab === 'community' && (
            <div data-testid="lost-pets-community-panel">
              <CityBoardSection embeddedInLostPets />
            </div>
          )}

          {/* Community Support Note (Spot 3) */}
          <div className="mt-10 mb-6 p-4 sm:p-5 rounded-2xl bg-white border border-[#E8DDD4] flex flex-col sm:flex-row items-center justify-between gap-3.5 text-center sm:text-left shadow-xs">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shrink-0">
                <Heart className="w-4 h-4 fill-amber-500 text-amber-500" />
              </div>
              <p className="text-xs sm:text-sm text-[#7A6B69] font-medium">
                <strong className="text-[#4A3E3D]">🐾 Lumo Bites Lost &amp; Found</strong> is 100% free for all pet parents. Want to help keep it running?
              </p>
            </div>
            <Link
              href="/lost-pets/support"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#8B5E3C] hover:text-[#7A5234] hover:underline px-3.5 py-2 rounded-xl bg-[#FAF6F4] hover:bg-[#F5ECE5] border border-[#E8DDD4] transition-colors shrink-0"
            >
              <span>Support our mission →</span>
            </Link>
          </div>

        <AiLimitModal
          isOpen={isAiLimitModalOpen}
          onClose={() => setIsAiLimitModalOpen(false)}
          reason={aiLimitReason}
          isPro={aiLimitIsPro}
        />

        {/* Mobile Floating Action Buttons (Side-by-Side Matched Pair) */}
        <MobileFloatingAction bottomOffset="92px">
          <div className="flex items-center gap-2">
            <ScrollToTopButton inline storageKey="lumo_lost_pets_search_state" />
            <Link
              href="/lost-pets/post"
              prefetch={true}
              className="pressable flex items-center gap-2 bg-[#E05A47] hover:bg-[#C94735] text-white font-bold text-xs py-3 px-4 rounded-full shadow-xl hover:shadow-2xl border border-white/30 active:scale-95 transition-transform select-none"
              style={{ textDecoration: 'none' }}
            >
              <PawPrint className="w-4 h-4" />
              <span>Report Pet</span>
            </Link>
          </div>
        </MobileFloatingAction>

        {/* Desktop Floating Scroll to Top Button */}
        <ScrollToTopButton storageKey="lumo_lost_pets_search_state" />

        {/* LOST PET IN-APP CHAT MODAL */}
        {activeChatPet && (() => {
          const currentSignedInEmail = (userEmail || (typeof window !== 'undefined' ? getSignedInUserEmail() : '')).toLowerCase().trim();
          const isOwner = !!(activeChatPet.contact_email && currentSignedInEmail && activeChatPet.contact_email.toLowerCase().trim() === currentSignedInEmail);
          const resolvedOtherEmail = !isOwner ? (activeChatPet.contact_email || '') : '';
          const resolvedOtherName = isOwner ? 'Neighbor' : (activeChatPet.type === 'lost' ? 'Pet Owner' : 'Finder');

          return (
            <ChatModal
              isOpen={true}
              onClose={() => setActiveChatPet(null)}
              bookingId={activeChatPet.id}
              currentUserEmail={currentSignedInEmail}
              otherUserName={resolvedOtherName}
              bookingDetails={`${activeChatPet.type === 'lost' ? 'Lost' : 'Found'} ${activeChatPet.species} • ${formatPublicCity(activeChatPet.city) || activeChatPet.city}`}
              otherUserEmail={resolvedOtherEmail}
              otherUserType="user"
              onReport={() => {}}
              petDetails={activeChatPet}
              chatType="lost_pets"
            />
          );
        })()}
        </main>

      </div>
    </div>
  );
}

interface LostPetMapRow {
  id: string;
  pet_name?: string;
  type?: string;
  pet_type?: string;
  species?: string;
  status?: string;
  latitude?: number | null;
  longitude?: number | null;
  city?: string;
  photo_url?: string;
  photos?: string[];
  breed?: string;
  created_at?: string;
}

function LostPetsUnifiedMapWrapper({
  pets,
  searchCoords,
  searchRadius,
  selectedItem,
  onSelectItem,
}: {
  pets: LostPetMapRow[];
  searchCoords: { lat: number; lng: number } | null;
  searchRadius: string;
  selectedItem: UnifiedMapListing | null;
  onSelectItem: (item: UnifiedMapListing | null) => void;
}) {
  const mapItems = useMemo<UnifiedMapListing[]>(
    () =>
      pets.map((pet) => {
        const rawType = (pet.type || pet.pet_type || 'lost').toLowerCase();
        const isResolved = pet.status === 'resolved';
        const isLost = rawType === 'lost';
        return {
          id: pet.id,
          layer: 'lost',
          title: pet.pet_name || 'Unknown Pet',
          subtitle: pet.breed || '',
          species: pet.species,
          petType: isLost ? 'lost' : 'found',
          status: pet.status || 'active',
          // Match homepage: Lost and Found both red, Resolved green (shared colors)
          pinColor: isResolved ? UNIFIED_MAP_COLORS.resolved : UNIFIED_MAP_COLORS.lost,
          badgeText: isResolved ? 'Resolved' : isLost ? 'LOST' : 'FOUND',
          badgeClassName: isResolved ? 'bg-[#10B981]' : 'bg-[#DC2626]',
          city: pet.city || '',
          lat: typeof pet.latitude === 'number' ? pet.latitude : pet.latitude ? Number(pet.latitude) : null,
          lng: typeof pet.longitude === 'number' ? pet.longitude : pet.longitude ? Number(pet.longitude) : null,
          distance: null,
          photo: pet.photo_url || (pet.photos && pet.photos[0]) || '',
          href: `/lost-pets/${pet.id}`,
          actionLabel: 'View Details',
          updatedAt: pet.created_at || null,
          isApproximateLocation: true,
        };
      }),
    [pets]
  );

  const radiusNum = searchRadius === 'any' ? 0 : parseFloat(searchRadius) || 0;

  return (
    <UnifiedPetMapCanvas
      items={mapItems}
      searchCoords={searchCoords}
      searchRadiusMiles={radiusNum}
      selectedItem={selectedItem}
      highlightedId={null}
      onSelectItem={onSelectItem}
    />
  );
}
