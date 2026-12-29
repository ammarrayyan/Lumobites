'use client';

import { createPortal } from 'react-dom';
import React, { useRef, useState } from 'react';
import Link from 'next/link';
import {
  Camera,
  Upload,
  X,
  Sparkles,
  Loader2,
  MapPin,
  MessageSquare,
  ArrowRight,
  Footprints,
  PawPrint,
  AlertTriangle,
  Heart,
  Building2,
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { useScrollLock } from '@/lib/useScrollLock';
import { getSessionAuthHeaders, getSignedInUserEmail } from '@/lib/authHelper';
import { formatPublicCity } from '@/lib/formatCity';

export type PhotoSearchMode = 'lost' | 'adopt';

export interface PublicPhotoMatchPet {
  id: string;
  type: string;
  pet_type?: string;
  pet_name: string;
  species: string;
  description: string;
  photo_url?: string;
  photos?: string[];
  city: string;
  latitude: number | null;
  longitude: number | null;
  is_approximate_location?: boolean;
  distance: number | null;
  date_lost_found?: string;
  created_at?: string;
  status?: string;
  score: number;
  matchSummary: string;
}

export interface PublicAdoptVisualMatch {
  pet: {
    id: string;
    name: string;
    species: string;
    breed?: string;
    age?: string;
    size?: string;
    sex?: string;
    photo?: string;
    shelter_id?: string;
    shelter_name?: string;
    city?: string;
    lat?: number | null;
    lng?: number | null;
    is_approximate_location?: boolean;
  };
  similarityScore: number;
  reason: string;
}

export interface HomePhotoSearchModalProps {
  isOpen: boolean;
  initialMode?: PhotoSearchMode;
  onClose: () => void;
  searchCoords: { lat: number; lng: number } | null;
  activeLocationLabel: string;
  searchRadiusMiles: number;
  onRequireSignIn: () => void;
  onLimitReached: (reason: string, isPro?: boolean) => void;
  onMatchesFound: (matches: PublicPhotoMatchPet[]) => void;
  onAdoptMatchesFound: (matches: PublicAdoptVisualMatch[]) => void;
  onOpenChat: (pet: PublicPhotoMatchPet) => void;
  onOpenAdoptChat: (match: PublicAdoptVisualMatch) => void;
}

/** Downscale a photo to at most 1280px on the long side and re-encode as JPEG (keeps it well under 1 MB). */
function shrinkPhoto(dataUrl: string, maxSide = 1280, quality = 0.82): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(dataUrl);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export default function HomePhotoSearchModal({
  isOpen,
  initialMode = 'lost',
  onClose,
  searchCoords,
  activeLocationLabel,
  searchRadiusMiles,
  onRequireSignIn,
  onLimitReached,
  onMatchesFound,
  onAdoptMatchesFound,
  onOpenChat,
  onOpenAdoptChat,
}: HomePhotoSearchModalProps) {
  useScrollLock(isOpen);

  const [mode, setMode] = useState<PhotoSearchMode>(initialMode);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [species, setSpecies] = useState<'all' | 'dog' | 'cat' | 'other'>('all');
  const [timeframe, setTimeframe] = useState<'today' | '3days' | 'week' | 'month' | 'any'>('any');
  const [useMapRadius, setUseMapRadius] = useState(true);
  const [isSearching, setIsSearching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lostMatches, setLostMatches] = useState<PublicPhotoMatchPet[]>([]);
  const [adoptMatches, setAdoptMatches] = useState<PublicAdoptVisualMatch[]>([]);
  const [adoptEmptyMessage, setAdoptEmptyMessage] = useState<string | null>(null);
  const [searchDone, setSearchDone] = useState(false);

  const uploadInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const [prevInitialMode, setPrevInitialMode] = useState<PhotoSearchMode>(initialMode);
  if (initialMode !== prevInitialMode) {
    setPrevInitialMode(initialMode);
    setMode(initialMode);
    setSearchDone(false);
    setErrorMsg(null);
  }

  if (!isOpen) return null;

  const handleModeSwitch = (nextMode: PhotoSearchMode) => {
    setMode(nextMode);
    setSearchDone(false);
    setErrorMsg(null);
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Please choose a photo under 5MB.');
      return;
    }
    setErrorMsg(null);
    const reader = new FileReader();
    reader.onloadend = async () => {
      if (typeof reader.result === 'string') {
        // Shrink big phone photos first so they always fit the server upload limit (about 4.5 MB).
        const small = await shrinkPhoto(reader.result);
        setPhotoDataUrl(small);
        setSearchDone(false);
        setLostMatches([]);
        setAdoptMatches([]);
        setAdoptEmptyMessage(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoDataUrl || isSearching) return;

    const email = getSignedInUserEmail();
    if (!email) {
      onRequireSignIn();
      return;
    }

    setIsSearching(true);
    setErrorMsg(null);
    setSearchDone(false);
    setAdoptEmptyMessage(null);

    try {
      if (mode === 'adopt') {
        const res = await fetch('/api/adoption/visual-match', {
          method: 'POST',
          headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            photo: photoDataUrl,
            email,
          }),
        });
        const data = await res.json().catch(() => ({}));

        if (res.status === 401 || data.requireAuth) {
          onRequireSignIn();
          return;
        }
        if (res.status === 429) {
          onLimitReached(
            data.error || "You've used both of your free AI checks. Upgrade to Membership for 5 checks a day!",
            typeof data.isPro === 'boolean' ? data.isPro : undefined
          );
          return;
        }
        if (!res.ok) {
          setErrorMsg(
            data.error || 'Could not complete adoption visual search right now. Your allowance was not counted.'
          );
          return;
        }

        const foundAdopt: PublicAdoptVisualMatch[] = Array.isArray(data.matches) ? data.matches : [];
        setAdoptMatches(foundAdopt);
        setLostMatches([]);
        if (foundAdopt.length === 0 && typeof data.message === 'string') {
          setAdoptEmptyMessage(data.message);
        }
        setSearchDone(true);
        if (foundAdopt.length > 0) {
          onAdoptMatchesFound(foundAdopt);
        }
        return;
      }

      const payload: Record<string, unknown> = {
        photo: photoDataUrl,
        species,
        timeframe,
        minMatchScore: 5,
        radius: searchCoords && useMapRadius ? String(searchRadiusMiles || 25) : 'any',
      };
      if (searchCoords && useMapRadius) {
        payload.lat = searchCoords.lat;
        payload.lng = searchCoords.lng;
      }

      const res = await fetch('/api/lost-pets/search-by-photo', {
        method: 'POST',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 401 || data.requireAuth) {
        onRequireSignIn();
        return;
      }
      if (res.status === 429) {
        onLimitReached(
          data.error || "You've used both of your free AI checks. Upgrade to Membership for 5 checks a day!",
          typeof data.isPro === 'boolean' ? data.isPro : undefined
        );
        return;
      }
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not complete photo search right now. Your allowance was not counted.');
        return;
      }

      const foundMatches: PublicPhotoMatchPet[] = Array.isArray(data.matches) ? data.matches : [];
      setLostMatches(foundMatches);
      setAdoptMatches([]);
      setSearchDone(true);
      onMatchesFound(foundMatches);
    } catch {
      setErrorMsg('Unable to reach photo search right now. Please try again soon.');
    } finally {
      setIsSearching(false);
    }
  };

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[2147483000] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="home-photo-search-title"
      data-testid="home-photo-search-modal"
    >
      <div className="bg-[#FDFAF7] w-full sm:max-w-2xl max-h-[92dvh] sm:max-h-[88vh] rounded-t-3xl sm:rounded-3xl border border-[#E8DDD4] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 bg-white border-b border-[#E8DDD4] shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-[#FAF3EC] border border-[#E8DDD4] flex items-center justify-center text-[#C4622A] shrink-0">
              <Camera className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="home-photo-search-title"
                className="text-base sm:text-lg font-extrabold text-[#3C2415] leading-tight"
              >
                {mode === 'adopt' ? 'Find a Pet Like This to Adopt' : 'Search Lost & Found by Photo'}
              </h2>
              <p className="text-xs text-[#6B5646] leading-snug mt-0.5">
                {mode === 'adopt'
                  ? 'Upload or snap a photo to check local rescue pets for visually similar possible matches.'
                  : 'Upload or snap a pet photo to check recent community posts for possible matches.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo search"
            data-testid="home-photo-search-close"
            className="p-2 rounded-full text-[#6B5646] hover:text-[#3C2415] hover:bg-[#FAF3EC] transition-colors bg-transparent border-none cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto p-5 pb-6 space-y-4">
          {/* Two-Choice Goal Selector */}
          <div
            role="radiogroup"
            aria-label="Choose what you are looking for"
            className="grid grid-cols-2 gap-1 p-1 bg-[#F2E9DF] rounded-2xl"
            data-testid="home-photo-mode-group"
          >
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'lost'}
              data-testid="home-photo-mode-lost"
              onClick={() => handleModeSwitch('lost')}
              className={`flex items-center justify-center gap-2 px-3 py-3 rounded-xl border text-center transition-colors cursor-pointer ${
                mode === 'lost'
                  ? 'bg-white text-[#3C2415] border-[#E8DDD4] shadow-sm'
                  : 'bg-transparent text-[#6B5646] border-transparent hover:bg-white/60'
              }`}
            >
              <Footprints className={`w-4 h-4 shrink-0 text-[#DC2626]`} />
              <span className="text-sm font-extrabold leading-tight">Lost pet</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={mode === 'adopt'}
              data-testid="home-photo-mode-adopt"
              onClick={() => handleModeSwitch('adopt')}
              className={`flex items-center justify-center gap-2 px-3 py-3 rounded-xl border text-center transition-colors cursor-pointer ${
                mode === 'adopt'
                  ? 'bg-white text-[#3C2415] border-[#E8DDD4] shadow-sm'
                  : 'bg-transparent text-[#6B5646] border-transparent hover:bg-white/60'
              }`}
            >
              <Heart className={`w-4 h-4 shrink-0 text-[#16A34A]`} />
              <span className="text-sm font-extrabold leading-tight">Adopt</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Hidden File Inputs (Gallery Upload + Camera Capture) */}
            <input
              ref={uploadInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileSelected}
              data-testid="home-photo-upload-input"
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileSelected}
              data-testid="home-photo-camera-input"
              className="hidden"
            />

            {/* Upload / Preview Box */}
            <div className="bg-white border-2 border-dashed border-[#DFC9B4] rounded-2xl p-4 sm:p-5 text-center">
              {photoDataUrl ? (
                <div className="flex flex-col items-center gap-3">
                  <img
                    src={photoDataUrl}
                    alt="Uploaded pet preview"
                    data-testid="home-photo-preview"
                    className="max-h-52 rounded-xl object-contain shadow-xs border border-[#E8DDD4]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoDataUrl(null);
                      setLostMatches([]);
                      setAdoptMatches([]);
                      setAdoptEmptyMessage(null);
                      setSearchDone(false);
                    }}
                    data-testid="home-photo-remove-btn"
                    className="text-xs font-bold text-red-700 hover:underline bg-transparent border-none cursor-pointer"
                  >
                    Remove photo
                  </button>
                </div>
              ) : (
                <div className="space-y-3 py-2">
                  <Camera className="w-9 h-9 text-[#C4622A] mx-auto" />
                  <p className="text-xs sm:text-sm font-bold text-[#3C2415]">
                    Choose a clear photo (JPEG, PNG, or WebP, max 5MB)
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => uploadInputRef.current?.click()}
                      data-testid="home-photo-choose-btn"
                      className="inline-flex flex-col items-center justify-center gap-1.5 bg-[#8B5E3C] hover:bg-[#734A2E] text-white text-sm font-bold px-4 py-5 rounded-2xl border-none cursor-pointer transition-colors"
                    >
                      <Upload className="w-6 h-6" />
                      <span>Upload Photo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      data-testid="home-photo-take-btn"
                      className="inline-flex flex-col items-center justify-center gap-1.5 bg-[#FAF3EC] hover:bg-[#F2E5D5] text-[#3C2415] border border-[#E8DDD4] text-sm font-bold px-4 py-5 rounded-2xl cursor-pointer transition-colors"
                    >
                      <Camera className="w-6 h-6 text-[#C4622A]" />
                      <span>Take Photo</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="pt-1">
              <button
                type="submit"
                disabled={!photoDataUrl || isSearching}
                data-testid="home-photo-submit-btn"
                className="w-full inline-flex items-center justify-center gap-2 bg-[#C4622A] hover:bg-[#A85020] disabled:opacity-50 text-white font-bold text-sm px-5 py-3.5 rounded-2xl border-none cursor-pointer transition-colors"
              >
                {isSearching ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{mode === 'adopt' ? 'Checking adoptable pets...' : 'Checking posts...'}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>{mode === 'adopt' ? 'Find Possible Adoptable Matches' : 'Check Possible Matches'}</span>
                  </>
                )}
              </button>
            </div>

            {/* Compact Lost-Mode Filters */}
            {mode === 'lost' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-[#6B5646] mb-1">Species</label>
                  <select
                    value={species}
                    onChange={(e) => setSpecies(e.target.value as 'all' | 'dog' | 'cat' | 'other')}
                    aria-label="Species filter"
                    className="w-full bg-white border border-[#E8DDD4] rounded-xl px-2.5 py-2 text-xs text-[#3C2415] font-semibold"
                  >
                    <option value="all">All Species</option>
                    <option value="dog">Dogs</option>
                    <option value="cat">Cats</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#6B5646] mb-1">Posted Within</label>
                  <select
                    value={timeframe}
                    onChange={(e) => setTimeframe(e.target.value as 'today' | '3days' | 'week' | 'month' | 'any')}
                    aria-label="Posted timeframe"
                    className="w-full bg-white border border-[#E8DDD4] rounded-xl px-2.5 py-2 text-xs text-[#3C2415] font-semibold"
                  >
                    <option value="any">Any time</option>
                    <option value="today">Today</option>
                    <option value="3days">Last 3 days</option>
                    <option value="week">Last week</option>
                    <option value="month">Last month</option>
                  </select>
                </div>
                <div className="col-span-2 sm:col-span-1 flex items-end">
                  <label className="flex items-center gap-2 bg-white border border-[#E8DDD4] rounded-xl px-3 py-2 w-full text-[11px] font-semibold text-[#3C2415] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(searchCoords && useMapRadius)}
                      disabled={!searchCoords}
                      onChange={(e) => setUseMapRadius(e.target.checked)}
                      className="accent-[#8B5E3C]"
                    />
                    <span className="truncate">
                      {searchCoords
                        ? `Within ${searchRadiusMiles} mi${activeLocationLabel ? ` (${activeLocationLabel})` : ''}`
                        : 'All areas (no city set)'}
                    </span>
                  </label>
                </div>
              </div>
            )}

            {errorMsg && (
              <div
                data-testid="home-photo-error"
                className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-800 rounded-xl px-3 py-2 text-xs font-semibold"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

          </form>

          {/* Lost Mode Results Section */}
          {mode === 'lost' && searchDone && !isSearching && (
            <div className="pt-2 border-t border-[#E8DDD4] space-y-3" data-testid="home-photo-results">
              {lostMatches.length === 0 ? (
                <div
                  data-testid="home-photo-no-match"
                  className="bg-white border border-[#E8DDD4] rounded-2xl p-5 text-center space-y-3"
                >
                  <Footprints className="w-9 h-9 text-[#8B5E3C] mx-auto" />
                  <div className="space-y-1">
                    <h3 className="text-base font-extrabold text-[#3C2415]">
                      No close possible matches right now
                    </h3>
                    <p className="text-xs text-[#6B5646] max-w-md mx-auto leading-relaxed">
                      We did not see a close visual match in the current posts yet. If you have this pet with you, share a free found report so nearby families can see them.
                    </p>
                  </div>
                  <Link
                    href="/lost-pets/post?type=found"
                    onClick={onClose}
                    data-testid="home-photo-report-found-btn"
                    className="inline-flex items-center gap-2 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs sm:text-sm px-5 py-2.5 rounded-full no-underline transition-colors"
                  >
                    <PawPrint className="w-4 h-4" />
                    <span>Report this pet as found</span>
                  </Link>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-[#3C2415] flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-[#C4622A]" />
                      <span>Possible Matches ({lostMatches.length})</span>
                    </h3>
                    <button
                      type="button"
                      onClick={onClose}
                      data-testid="home-photo-view-on-map-btn"
                      className="text-xs font-bold text-[#C4622A] hover:underline bg-transparent border-none cursor-pointer"
                    >
                      View highlighted pins on map &rarr;
                    </button>
                  </div>

                  <div className="space-y-3">
                    {lostMatches.map((pet) => {
                      const img = pet.photos?.[0] || pet.photo_url || '';
                      const cityText = formatPublicCity(pet.city) || pet.city || 'Nearby';
                      return (
                        <div
                          key={pet.id}
                          data-testid={`home-photo-match-card-${pet.id}`}
                          className="bg-white border border-[#E8DDD4] rounded-2xl p-3.5 shadow-2xs space-y-2.5"
                        >
                          <div className="flex gap-3 items-start">
                            <div className="w-20 h-20 rounded-xl overflow-hidden bg-[#FAF6F0] border border-[#E8DDD4] shrink-0 flex items-center justify-center">
                              {img ? (
                                <img src={img} alt={pet.pet_name} className="w-full h-full object-cover" />
                              ) : (
                                <PawPrint className="w-6 h-6 text-[#C1A388]" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="font-extrabold text-sm text-[#3C2415] truncate">
                                  {pet.pet_name || 'Found Pet'}
                                </span>
                                <span
                                  data-testid={`home-photo-confidence-${pet.id}`}
                                  className="text-[11px] font-extrabold text-[#C4622A] bg-[#FAF3EC] border border-[#E8DDD4] px-2.5 py-0.5 rounded-full shrink-0"
                                >
                                  {pet.score}% confidence
                                </span>
                              </div>
                              <p
                                data-testid={`home-photo-reason-${pet.id}`}
                                className="text-xs font-semibold text-[#3C2415] bg-[#FDFAF7] border border-[#E8DDD4] rounded-lg px-2.5 py-1.5"
                              >
                                {pet.matchSummary}
                              </p>
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#6B5646]">
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-[#C4622A]" />
                                  {cityText}
                                </span>
                                {pet.distance !== null && pet.distance !== undefined && (
                                  <span className="font-bold">~{pet.distance.toFixed(1)} mi</span>
                                )}
                                {pet.created_at && (
                                  <span>{formatDistanceToNow(new Date(pet.created_at))} ago</span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <Link
                              href={`/lost-pets/${pet.id}`}
                              onClick={onClose}
                              data-testid={`home-photo-match-details-${pet.id}`}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 bg-[#FAF3EC] hover:bg-[#F2E5D5] border border-[#E8DDD4] text-[#3C2415] font-bold text-xs py-2 px-3 rounded-full no-underline transition-colors"
                            >
                              <span>View Details</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </Link>
                            <button
                              type="button"
                              onClick={() => onOpenChat(pet)}
                              data-testid={`home-photo-match-chat-${pet.id}`}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs py-2 px-3 rounded-full border-none cursor-pointer transition-colors"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              <span>Message</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Adopt Mode Results Section */}
          {mode === 'adopt' && searchDone && !isSearching && (
            <div className="pt-2 border-t border-[#E8DDD4] space-y-3" data-testid="home-photo-adopt-results">
              {adoptMatches.length === 0 ? (
                <div
                  data-testid="home-photo-adopt-no-match"
                  className="bg-white border border-[#E8DDD4] rounded-2xl p-5 text-center space-y-3"
                >
                  <Heart className="w-9 h-9 text-[#16A34A] mx-auto" />
                  <div className="space-y-1">
                    <h3 className="text-base font-extrabold text-[#3C2415]">
                      No close adoptable matches right now
                    </h3>
                    <p className="text-xs text-[#6B5646] max-w-md mx-auto leading-relaxed">
                      {adoptEmptyMessage ||
                        'We did not see a close visual match among local rescues right now. Try the AI Lifestyle Matcher on the Adoption page or browse nearby shelters.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Link
                      href="/adoption"
                      onClick={onClose}
                      className="inline-flex items-center gap-2 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs sm:text-sm px-5 py-2.5 rounded-full no-underline transition-colors"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>Try AI Lifestyle Matcher</span>
                    </Link>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-[#3C2415] flex items-center gap-1.5">
                      <Heart className="w-4 h-4 text-[#16A34A]" />
                      <span>Possible Adoptable Matches ({adoptMatches.length})</span>
                    </h3>
                    <button
                      type="button"
                      onClick={onClose}
                      data-testid="home-photo-adopt-view-map-btn"
                      className="text-xs font-bold text-[#16A34A] hover:underline bg-transparent border-none cursor-pointer"
                    >
                      View highlighted pins on map &rarr;
                    </button>
                  </div>

                  <div className="space-y-3">
                    {adoptMatches.map((m) => {
                      const img = m.pet.photo && m.pet.photo !== '/placeholder-pet.png' ? m.pet.photo : '';
                      const cityText = formatPublicCity(m.pet.city || '') || m.pet.city || 'Local Rescue';
                      return (
                        <div
                          key={m.pet.id}
                          data-testid={`home-photo-adopt-card-${m.pet.id}`}
                          className="bg-white border border-[#E8DDD4] rounded-2xl p-3.5 shadow-2xs space-y-2.5"
                        >
                          <div className="flex gap-3 items-start">
                            <div className="w-20 h-20 rounded-xl overflow-hidden bg-[#FAF6F0] border border-[#E8DDD4] shrink-0 flex items-center justify-center">
                              {img ? (
                                <img src={img} alt={m.pet.name} className="w-full h-full object-cover" />
                              ) : (
                                <PawPrint className="w-6 h-6 text-[#C1A388]" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="font-extrabold text-sm text-[#3C2415] truncate">
                                  {m.pet.name}
                                </span>
                                <span
                                  data-testid={`home-photo-adopt-confidence-${m.pet.id}`}
                                  className="text-[11px] font-extrabold text-[#16A34A] bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full shrink-0"
                                >
                                  {m.similarityScore}% match
                                </span>
                              </div>
                              <p
                                data-testid={`home-photo-adopt-reason-${m.pet.id}`}
                                className="text-xs font-semibold text-[#3C2415] bg-[#FDFAF7] border border-[#E8DDD4] rounded-lg px-2.5 py-1.5"
                              >
                                {m.reason}
                              </p>
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#6B5646]">
                                <span className="inline-flex items-center gap-1">
                                  <Building2 className="w-3 h-3 text-[#8B5E3C]" />
                                  {m.pet.shelter_name || 'Local Rescue'}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-[#16A34A]" />
                                  {cityText}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <Link
                              href={`/adoption?pet=${m.pet.id}`}
                              onClick={onClose}
                              data-testid={`home-photo-adopt-details-${m.pet.id}`}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 bg-[#FAF3EC] hover:bg-[#F2E5D5] border border-[#E8DDD4] text-[#3C2415] font-bold text-xs py-2 px-3 rounded-full no-underline transition-colors"
                            >
                              <span>View Pet</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </Link>
                            <button
                              type="button"
                              onClick={() => onOpenAdoptChat(m)}
                              data-testid={`home-photo-adopt-chat-${m.pet.id}`}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs py-2 px-3 rounded-full border-none cursor-pointer transition-colors"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              <span>Ask About {m.pet.name}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
