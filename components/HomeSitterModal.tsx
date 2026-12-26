'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  CheckCircle,
  Footprints,
  Home,
  Lock,
  Moon,
  PawPrint,
  Plus,
  ShieldCheck,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type { UnifiedMapListing } from '@/app/api/map/listings/route';
import { formatPublicCity } from '@/lib/formatCity';
import { getSessionAuthHeaders, getSignedInUserEmail } from '@/lib/authHelper';
import { useScrollLock } from '@/lib/useScrollLock';

const LazyBookingLimitModal = dynamic(() => import('@/components/BookingLimitModal'), {
  ssr: false,
});

interface HomeSitterModalProps {
  item: UnifiedMapListing;
  initialMode?: 'profile' | 'book';
  onClose: () => void;
  onRequireSignIn: (item: UnifiedMapListing) => void;
}

interface FullSitterDetail {
  id: string;
  name?: string;
  photo_url?: string;
  bio?: string;
  city?: string;
  pet_types?: string | string[];
  rate_per_night?: number | null;
  rate_type?: string;
  rate_dropins?: number | null;
  rate_walking?: number | null;
  rate_overnight?: number | null;
  rate_boarding?: number | null;
  rate_daycare?: number | null;
  avg_rating?: number;
  review_count?: number;
  approval_status?: string;
  available_days?: string[];
  available_times?: string[];
  service_types?: string[];
  completed_bookings?: number;
  is_self?: boolean;
}

interface SitterReviewItem {
  id: string;
  owner_name: string;
  rating: number;
  review_text: string;
  created_at: string;
}

interface OwnerPetItem {
  id: string;
  pet_name: string;
  pet_type: string;
  breed?: string;
  age?: string;
}

function formatShortSitterName(fullName?: string): string {
  if (!fullName) return 'Sitter';
  const clean = fullName.trim();
  if (!clean) return 'Sitter';
  if (clean.includes('@')) {
    const userPart = clean.split('@')[0].trim();
    return userPart ? `${userPart.charAt(0).toUpperCase()}.` : 'Sitter';
  }
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`;
}

export default function HomeSitterModal({
  item,
  initialMode = 'profile',
  onClose,
  onRequireSignIn,
}: HomeSitterModalProps) {
  useScrollLock(true);

  const rawId = item.id.replace(/^sitter-/, '');
  const [signedInEmail, setSignedInEmail] = useState<string>(() =>
    typeof window !== 'undefined' ? getSignedInUserEmail() : ''
  );
  const [mode, setMode] = useState<'profile' | 'book'>(
    initialMode === 'book' && signedInEmail ? 'book' : 'profile'
  );

  const [detail, setDetail] = useState<FullSitterDetail | null>(null);
  const [reviews, setReviews] = useState<SitterReviewItem[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(false);

  // Booking state
  const [ownerPets, setOwnerPets] = useState<OwnerPetItem[]>([]);
  const [selectedPetIds, setSelectedPetIds] = useState<string[]>([]);
  const [showQuickAddPet, setShowQuickAddPet] = useState(false);
  const [quickPetName, setQuickPetName] = useState('');
  const [quickPetType, setQuickPetType] = useState<'dog' | 'cat'>('dog');
  const [addingPet, setAddingPet] = useState(false);

  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [serviceType, setServiceType] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [timeSlot, setTimeSlot] = useState('');
  const [notes, setNotes] = useState('');
  const [blockedDates, setBlockedDates] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bookingSuccess, setBookingSuccess] = useState(false);
  const [bookingLimitInfo, setBookingLimitInfo] = useState<{ used: number; limit: number } | null>(null);

  useEffect(() => {
    const syncAuth = () => setSignedInEmail(getSignedInUserEmail());
    window.addEventListener('lumo-pro-update', syncAuth);
    window.addEventListener('storage', syncAuth);
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('lumo-pro-update', syncAuth);
      window.removeEventListener('storage', syncAuth);
      window.removeEventListener('keydown', onEsc);
    };
  }, [onClose]);

  // Hydrate reviews + sitter profile + owner pets when opened
  useEffect(() => {
    let active = true;
    const loadProfileData = async () => {
      if (signedInEmail) {
        setLoadingReviews(true);
        try {
          const [revRes, sitRes, petsRes, profRes, availRes] = await Promise.all([
            fetch(`/api/petsitting/reviews?sitter_id=${encodeURIComponent(rawId)}&t=${Date.now()}`),
            fetch(`/api/petsitting/sitters?id=${encodeURIComponent(rawId)}&t=${Date.now()}`, {
              headers: getSessionAuthHeaders(),
            }),
            fetch(`/api/petsitting/pets?email=${encodeURIComponent(signedInEmail)}`, {
              headers: getSessionAuthHeaders(),
            }),
            fetch(`/api/petsitting/owner-profile?email=${encodeURIComponent(signedInEmail)}`, {
              headers: getSessionAuthHeaders(),
            }),
            fetch(`/api/petsitting/sitter/availability?sitter_id=${encodeURIComponent(rawId)}`),
          ]);

          if (!active) return;

          if (revRes.ok) {
            const revJson = await revRes.json().catch(() => ({}));
            setReviews(Array.isArray(revJson.reviews) ? revJson.reviews : []);
          }
          if (sitRes.ok) {
            const sitJson = await sitRes.json().catch(() => ({}));
            const matched = sitJson.sitters?.find((s: FullSitterDetail) => s.id === rawId) || sitJson.sitter;
            if (matched) setDetail(matched);
          }
          if (petsRes.ok) {
            const petsJson = await petsRes.json().catch(() => ({}));
            const list: OwnerPetItem[] = Array.isArray(petsJson.pets) ? petsJson.pets : [];
            setOwnerPets(list);
            if (list.length === 1) setSelectedPetIds([list[0].id]);
          }
          if (profRes.ok) {
            const profJson = await profRes.json().catch(() => ({}));
            const p = profJson.profile;
            if (p) {
              if (p.owner_name) setOwnerName(String(p.owner_name));
              if (p.phone_number) setOwnerPhone(String(p.phone_number));
            }
          }
          if (availRes.ok) {
            const avJson = await availRes.json().catch(() => ({}));
            setBlockedDates(Array.isArray(avJson.blockedDates) ? avJson.blockedDates : []);
          }
        } catch {
          // Safe fallback to listing preview fields
        } finally {
          if (active) setLoadingReviews(false);
        }
      }
    };
    void loadProfileData();
    return () => {
      active = false;
    };
  }, [rawId, signedInEmail]);

  const displayName = formatShortSitterName(detail?.name || item.title);
  const displayPhoto = detail?.photo_url || item.photo;
  const displayCity = formatPublicCity(detail?.city || item.city);
  const displayBio = detail?.bio || item.bioSummary || '';
  const serviceTypes = detail?.service_types || item.serviceTypes || [];
  const availableDays = detail?.available_days || item.availableDays || [];
  const availableTimes = detail?.available_times || item.availableTimes || [];
  const rateDropins = detail?.rate_dropins ?? item.rateDropins;
  const rateWalking = detail?.rate_walking ?? item.rateWalking;
  const rateOvernight = detail?.rate_overnight ?? item.rateOvernight;
  const rateBoarding = detail?.rate_boarding ?? item.rateBoarding;
  const rateDaycare = detail?.rate_daycare ?? item.rateDaycare;
  const ratePerNight = detail?.rate_per_night ?? item.ratePerNight ?? 35;
  const reviewCount = detail?.review_count ?? item.reviewCount ?? 0;
  const avgRating = detail?.avg_rating ?? item.avgRating ?? 0;
  const petTypesRaw = detail?.pet_types ?? item.petTypes ?? item.species ?? '';
  const petTypesStr = Array.isArray(petTypesRaw) ? petTypesRaw.join(', ').toLowerCase() : String(petTypesRaw).toLowerCase();

  const handleQuickAddPet = async () => {
    if (!quickPetName.trim() || !signedInEmail) return;
    setAddingPet(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/petsitting/pets', {
        method: 'POST',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          email: signedInEmail,
          pet_name: quickPetName.trim(),
          pet_type: quickPetType,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.pet) {
        setOwnerPets((prev) => [...prev, data.pet]);
        setSelectedPetIds((prev) => [...prev, data.pet.id]);
        setQuickPetName('');
        setShowQuickAddPet(false);
      } else {
        setErrorMsg(data.error || 'Could not add pet profile.');
      }
    } catch {
      setErrorMsg('Failed to add pet profile.');
    } finally {
      setAddingPet(false);
    }
  };

  const handleBookClick = () => {
    const email = signedInEmail || getSignedInUserEmail();
    if (!email) {
      onRequireSignIn(item);
      return;
    }
    setSignedInEmail(email);
    setMode('book');
  };

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!signedInEmail) {
      onRequireSignIn(item);
      return;
    }
    if (!startDate) {
      setErrorMsg('Please select a start date.');
      return;
    }
    if (!serviceType) {
      setErrorMsg('Please choose a service type.');
      return;
    }
    const chosenPets = ownerPets.filter((p) => selectedPetIds.includes(p.id));
    if (chosenPets.length === 0) {
      setErrorMsg('Please select or add at least one pet.');
      return;
    }
    const finalEnd = endDate && endDate >= startDate ? endDate : startDate;
    if (blockedDates.some((d) => d >= startDate && d <= finalEnd)) {
      setErrorMsg('One or more selected dates are unavailable for this sitter.');
      return;
    }

    setSubmitting(true);
    try {
      const datesLabel = finalEnd === startDate ? startDate : `${startDate} to ${finalEnd}`;
      const primaryPet = chosenPets[0];
      const res = await fetch('/api/petsitting/request', {
        method: 'POST',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          sitter_id: rawId,
          owner_email: signedInEmail,
          owner_name: ownerName.trim() || 'Pet Owner',
          pet_name: chosenPets.map((p) => p.pet_name).join(', '),
          pet_type: primaryPet?.pet_type || 'dog',
          dates: datesLabel,
          special_notes: `${serviceType ? `Service Requested: ${serviceType}\n\n` : ''}${notes}`.trim(),
          phone_number: ownerPhone.trim() || null,
          time_slot: timeSlot || null,
          pet_id: primaryPet?.id || null,
          pet_details: {
            pets: chosenPets,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setBookingSuccess(true);
      } else if (res.status === 403 && data.error === 'monthly_limit_reached') {
        setBookingLimitInfo({
          used: typeof data.used === 'number' ? data.used : 3,
          limit: typeof data.limit === 'number' ? data.limit : 3,
        });
        setErrorMsg(
          data.message ||
            "You've reached your free monthly sitter inquiry limit. Upgrade to Membership for unlimited bookings."
        );
      } else {
        setErrorMsg(data.message || data.error || 'Could not submit booking request.');
      }
    } catch {
      setErrorMsg('Network error submitting request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (typeof window === 'undefined') return null;

  return createPortal(
    <div
      data-testid="home-sitter-modal"
      className="fixed inset-0 z-[100000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-hidden"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl w-full max-w-xl max-h-[90dvh] flex flex-col shadow-2xl relative overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {mode === 'profile' ? (
          <>
            <div className="px-4 sm:px-6 pt-8 pb-6 border-b border-[#E8DDD4] relative bg-[#FAF6F4] flex flex-col items-center text-center">
              <button
                type="button"
                aria-label="Close sitter modal"
                onClick={onClose}
                className="absolute top-4 right-4 w-9 h-9 flex items-center justify-center rounded-full bg-white hover:bg-[#E8DDD4] text-[#4A3E3D] transition-colors cursor-pointer text-base font-bold shadow-xs border border-[#E8DDD4]"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="relative mb-3">
                {displayPhoto ? (
                  <img
                    src={displayPhoto}
                    alt={displayName}
                    className="w-[110px] h-[110px] rounded-full object-cover border-4 border-white shadow-md pointer-events-none"
                  />
                ) : (
                  <div className="w-[110px] h-[110px] rounded-full bg-[#E8DDD4] flex items-center justify-center text-[#8B5E3C] font-black text-4xl shadow-md border-4 border-white">
                    {displayName.charAt(0)}
                  </div>
                )}
              </div>

              <h3 className="text-2xl font-black text-[#4A3E3D] mb-1">{displayName}</h3>
              {item.isIdChecked && (
                <div className="inline-flex items-center gap-1 bg-[#D1FAE5] text-[#065F46] text-xs font-bold px-3 py-1 rounded-full border border-[#A7F3D0] mb-2">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" /> ID-checked
                </div>
              )}

              <div className="flex items-center justify-center gap-3 text-xs sm:text-sm flex-wrap text-[#8B7E7D]">
                {!signedInEmail ? (
                  <span className="font-semibold select-none">🔒 Reviews locked</span>
                ) : reviewCount > 0 ? (
                  <span className="text-[#D97706] font-bold flex items-center gap-1">
                    <Star className="w-4 h-4 fill-current text-amber-500" />
                    {Number(avgRating || 0).toFixed(1)} ({reviewCount}{' '}
                    {reviewCount === 1 ? 'review' : 'reviews'})
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-[#8B7E7D] font-medium bg-white px-2.5 py-0.5 rounded-full border border-[#E8DDD4]">
                    <Sparkles className="w-3.5 h-3.5 text-[#8B5E3C]" /> New Sitter • No reviews yet
                  </span>
                )}
                <span className="text-[#E8DDD4]">•</span>
                <span className="font-semibold">📍 {displayCity}</span>
              </div>

              <div className="mt-3 px-3.5 py-2 bg-white/90 border border-[#E8DDD4] rounded-xl text-[11px] text-[#666666] leading-snug max-w-sm">
                Sitters are ID-checked by Lumo. Lumo does not perform background checks or provide insurance.
              </div>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto flex-1 bg-[#FDFAF7] space-y-5 text-left">
              {displayBio && (
                <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#E8DDD4] shadow-xs">
                  <h4 className="text-xs font-bold text-[#8B5E3C] uppercase tracking-wider mb-2">About Me</h4>
                  <p className={`text-sm text-[#4A3E3D] leading-relaxed ${!signedInEmail ? 'blur-[3px] select-none' : ''}`}>
                    {displayBio}
                  </p>
                </div>
              )}

              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#E8DDD4] shadow-xs grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <h4 className="text-xs font-bold text-[#8B7E7D] uppercase tracking-wider mb-2">Service Rates</h4>
                  <div className="flex flex-col gap-1.5 text-sm font-bold text-[#4A3E3D]">
                    {rateDropins != null && <div className="flex justify-between"><span>Drop-in visit</span><span>${rateDropins}/visit</span></div>}
                    {rateWalking != null && <div className="flex justify-between"><span>Dog walking</span><span>${rateWalking}/walk</span></div>}
                    {rateOvernight != null && <div className="flex justify-between"><span>Overnight stay</span><span>${rateOvernight}/night</span></div>}
                    {rateBoarding != null && <div className="flex justify-between"><span>Home boarding</span><span>${rateBoarding}/night</span></div>}
                    {rateDaycare != null && <div className="flex justify-between"><span>Full day sitting</span><span>${rateDaycare}/day</span></div>}
                    {rateDropins == null && rateWalking == null && rateOvernight == null && rateBoarding == null && rateDaycare == null && (
                      <p className="text-lg font-black text-[#4A3E3D]">${ratePerNight}/night</p>
                    )}
                  </div>
                </div>
                <div>
                  <h4 className="text-xs font-bold text-[#8B7E7D] uppercase tracking-wider mb-1">Pets Allowed</h4>
                  <p className="text-xs font-semibold text-[#8B5E3C] bg-[#FAF6F4] px-2.5 py-1 rounded-lg inline-block">
                    {petTypesStr.includes('dog') && petTypesStr.includes('cat')
                      ? '🐶 Dogs & 🐱 Cats'
                      : petTypesStr.includes('cat')
                      ? '🐱 Cats'
                      : '🐶 Dogs'}
                  </p>
                  {availableDays.length > 0 && (
                    <p className="text-xs text-[#4A3E3D] font-medium mt-2">
                      📅 {availableDays.length === 7 ? 'All Week' : availableDays.join(', ')}
                    </p>
                  )}
                  {availableTimes.length > 0 && (
                    <p className="text-xs text-[#6B5646] mt-1">⏰ {availableTimes.join(', ')}</p>
                  )}
                </div>
              </div>

              {serviceTypes.length > 0 && (
                <div className="bg-white p-4 sm:p-5 rounded-2xl border border-[#E8DDD4] shadow-xs">
                  <h4 className="text-xs font-bold text-[#8B7E7D] uppercase tracking-wider mb-2">Offered Services</h4>
                  <div className="flex flex-wrap gap-2">
                    {serviceTypes.map((st) => (
                      <span
                        key={st}
                        className="text-xs font-bold uppercase tracking-wider text-[#8B5E3C] bg-[#FAF6F4] px-3 py-1 rounded-xl border border-[#E8DDD4] inline-flex items-center gap-1"
                      >
                        {st === 'Overnight stays' ? (
                          <Moon className="w-3.5 h-3.5" />
                        ) : st === 'Dog walking' ? (
                          <Footprints className="w-3.5 h-3.5" />
                        ) : (
                          <Home className="w-3.5 h-3.5" />
                        )}
                        {st}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h4 className="text-xs font-bold text-[#8B5E3C] uppercase tracking-wider mb-2">Reviews ({reviewCount})</h4>
                {!signedInEmail ? (
                  <div className="bg-[#FAF6F4] border border-[#E8DDD4] rounded-2xl p-4 text-center">
                    <Lock className="w-6 h-6 text-[#8B5E3C] mx-auto mb-2" />
                    <p className="text-xs font-bold text-[#4A3E3D]">Sign in to read reviews &amp; book</p>
                  </div>
                ) : loadingReviews ? (
                  <p className="text-xs text-[#8B7E7D]">Loading reviews...</p>
                ) : reviews.length === 0 ? (
                  <p className="text-xs text-[#8B7E7D] bg-white border border-[#E8DDD4] rounded-2xl p-4 text-center">
                    No reviews yet for {displayName}.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {reviews.map((rev) => (
                      <div key={rev.id} className="bg-white p-4 rounded-2xl border border-[#E8DDD4] shadow-xs">
                        <div className="flex items-center justify-between mb-1">
                          <span className="font-bold text-xs text-[#4A3E3D]">{rev.owner_name}</span>
                          <span className="text-[10px] text-[#8B7E7D]">{new Date(rev.created_at).toLocaleDateString()}</span>
                        </div>
                        <div className="text-[#D97706] text-xs mb-1">
                          {'★'.repeat(rev.rating)}
                          {'☆'.repeat(Math.max(0, 5 - rev.rating))}
                        </div>
                        <p className="text-xs text-[#555555]">{rev.review_text}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-[#E8DDD4] bg-white flex flex-col-reverse sm:flex-row gap-3">
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto bg-[#FAF6F4] hover:bg-[#E8DDD4] text-[#4A3E3D] font-bold px-5 py-3 rounded-full cursor-pointer border-none"
              >
                Close
              </button>
              <button
                type="button"
                data-testid="home-sitter-request-btn"
                disabled={Boolean(detail?.is_self)}
                onClick={handleBookClick}
                className={`w-full sm:flex-1 bg-[#8B5E3C] hover:bg-[#7A5234] text-white font-bold py-3 rounded-full transition-colors shadow-sm cursor-pointer border-none ${
                  detail?.is_self ? 'opacity-50 cursor-not-allowed' : ''
                }`}
              >
                {detail?.is_self ? 'Your Sitter Listing' : signedInEmail ? 'Request Sitter' : 'Sign in to Request'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="p-4 sm:p-6 border-b border-[#E8DDD4] bg-white flex items-start justify-between gap-3">
              <div>
                <h3 className="text-xl font-black text-[#4A3E3D]">Request {displayName}</h3>
                <p className="text-xs text-[#8B7E7D] mt-0.5">
                  Send a booking request. Rates are set by the sitter and paid directly to them.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close booking form"
                onClick={onClose}
                className="w-9 h-9 flex items-center justify-center rounded-full bg-[#FAF6F4] hover:bg-[#E8DDD4] text-[#4A3E3D] cursor-pointer border-none"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto flex-1 bg-[#FDFAF7]">
              {bookingSuccess ? (
                <div className="text-center py-8 space-y-4">
                  <CheckCircle className="w-14 h-14 text-green-600 mx-auto" />
                  <h4 className="text-xl font-bold text-green-700">Request Sent!</h4>
                  <p className="text-sm text-[#5E4B3C]">
                    Your request has been sent to {displayName}. Track replies anytime in your Owner Dashboard.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    <Link
                      href="/petsitting?tab=owner"
                      onClick={onClose}
                      data-testid="home-sitter-view-messages-link"
                      className="bg-[#FAF6F4] hover:bg-[#E8DDD4] text-[#4A3E3D] font-bold px-5 py-2.5 rounded-full no-underline border border-[#E8DDD4] text-sm transition-colors"
                    >
                      View Bookings &amp; Messages &rarr;
                    </Link>
                    <button
                      type="button"
                      onClick={onClose}
                      className="bg-[#8B5E3C] hover:bg-[#7A5234] text-white font-bold px-6 py-2.5 rounded-full cursor-pointer border-none text-sm"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleBookingSubmit} className="space-y-4 text-left" data-testid="home-sitter-booking-form">
                  {errorMsg && (
                    <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-semibold p-3 rounded-xl">
                      {errorMsg}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#4A3E3D] mb-1">Your Name</label>
                      <input
                        type="text"
                        required
                        value={ownerName}
                        onChange={(e) => setOwnerName(e.target.value)}
                        placeholder="Jane Doe"
                        className="w-full bg-white border border-[#E8DDD4] rounded-xl px-3 py-2 text-sm text-[#4A3E3D]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#4A3E3D] mb-1">Phone (Optional)</label>
                      <input
                        type="tel"
                        value={ownerPhone}
                        onChange={(e) => setOwnerPhone(e.target.value)}
                        placeholder="(555) 555-5555"
                        className="w-full bg-white border border-[#E8DDD4] rounded-xl px-3 py-2 text-sm text-[#4A3E3D]"
                      />
                    </div>
                  </div>

                  <div className="bg-white border border-[#E8DDD4] rounded-2xl p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#4A3E3D] flex items-center gap-1">
                        <PawPrint className="w-3.5 h-3.5 text-[#8B5E3C]" /> Select Pets *
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowQuickAddPet((p) => !p)}
                        className="text-xs font-bold text-[#8B5E3C] hover:underline flex items-center gap-1 bg-transparent border-none cursor-pointer p-0"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Pet
                      </button>
                    </div>
                    {showQuickAddPet && (
                      <div className="flex gap-2 items-center pt-1">
                        <input
                          type="text"
                          value={quickPetName}
                          onChange={(e) => setQuickPetName(e.target.value)}
                          placeholder="Pet name"
                          className="flex-1 bg-[#FAF6F4] border border-[#E8DDD4] rounded-lg px-2.5 py-1.5 text-xs"
                        />
                        <select
                          value={quickPetType}
                          onChange={(e) => setQuickPetType(e.target.value as 'dog' | 'cat')}
                          className="bg-[#FAF6F4] border border-[#E8DDD4] rounded-lg px-2 py-1.5 text-xs"
                        >
                          <option value="dog">Dog</option>
                          <option value="cat">Cat</option>
                        </select>
                        <button
                          type="button"
                          disabled={addingPet}
                          onClick={handleQuickAddPet}
                          className="bg-[#8B5E3C] text-white text-xs font-bold px-3 py-1.5 rounded-lg border-none cursor-pointer"
                        >
                          {addingPet ? '...' : 'Save'}
                        </button>
                      </div>
                    )}
                    {ownerPets.length === 0 ? (
                      <p className="text-xs text-[#8B7E7D]">No saved pets yet — click Add Pet above.</p>
                    ) : (
                      <div className="space-y-1.5 max-h-32 overflow-y-auto">
                        {ownerPets.map((p) => (
                          <label key={p.id} className="flex items-center gap-2 text-xs font-semibold text-[#4A3E3D] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={selectedPetIds.includes(p.id)}
                              onChange={(e) => {
                                setSelectedPetIds((prev) =>
                                  e.target.checked ? [...prev, p.id] : prev.filter((x) => x !== p.id)
                                );
                              }}
                              className="accent-[#8B5E3C]"
                            />
                            <span>{p.pet_name}</span>
                            <span className="text-[10px] text-[#8B5E3C] uppercase">({p.pet_type})</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#4A3E3D] mb-1">Service Needed *</label>
                    <select
                      required
                      value={serviceType}
                      onChange={(e) => setServiceType(e.target.value)}
                      className="w-full bg-white border border-[#E8DDD4] rounded-xl px-3 py-2 text-sm text-[#4A3E3D]"
                    >
                      <option value="">Select a service</option>
                      {(serviceTypes.length > 0 ? serviceTypes : ['Overnight stays', 'Home visits', 'Dog walking']).map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#4A3E3D] mb-1">Start Date *</label>
                      <input
                        type="date"
                        required
                        min={new Date().toISOString().split('T')[0]}
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="w-full bg-white border border-[#E8DDD4] rounded-xl px-3 py-2 text-sm text-[#4A3E3D]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#4A3E3D] mb-1">End Date (Optional)</label>
                      <input
                        type="date"
                        min={startDate || new Date().toISOString().split('T')[0]}
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="w-full bg-white border border-[#E8DDD4] rounded-xl px-3 py-2 text-sm text-[#4A3E3D]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#4A3E3D] mb-1">Preferred Time (Optional)</label>
                    <select
                      value={timeSlot}
                      onChange={(e) => setTimeSlot(e.target.value)}
                      className="w-full bg-white border border-[#E8DDD4] rounded-xl px-3 py-2 text-sm text-[#4A3E3D]"
                    >
                      <option value="">Any time</option>
                      <option value="Morning (8am - 12pm)">Morning (8am - 12pm)</option>
                      <option value="Afternoon (12pm - 5pm)">Afternoon (12pm - 5pm)</option>
                      <option value="Evening (5pm - 9pm)">Evening (5pm - 9pm)</option>
                      <option value="Overnight (9pm - 8am)">Overnight (9pm - 8am)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#4A3E3D] mb-1">Care Instructions / Notes</label>
                    <textarea
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Feeding schedule, medications, walk preferences..."
                      className="w-full bg-white border border-[#E8DDD4] rounded-xl px-3 py-2 text-sm text-[#4A3E3D]"
                    />
                  </div>

                  <div className="flex gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setMode('profile')}
                      className="bg-[#FAF6F4] hover:bg-[#E8DDD4] text-[#4A3E3D] font-bold px-4 py-3 rounded-full cursor-pointer border-none text-xs"
                    >
                      &larr; Back
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex-1 bg-[#8B5E3C] hover:bg-[#7A5234] text-white font-bold py-3 rounded-full cursor-pointer border-none text-sm shadow-sm disabled:opacity-60"
                    >
                      {submitting ? 'Sending Request...' : 'Send Booking Request'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </>
        )}
      </div>
      {bookingLimitInfo && (
        <LazyBookingLimitModal
          isOpen={true}
          onClose={() => setBookingLimitInfo(null)}
          used={bookingLimitInfo.used}
          limit={bookingLimitInfo.limit}
        />
      )}
    </div>,
    document.body
  );
}
