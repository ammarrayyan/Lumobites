'use client';

import React, { useState, useEffect, useRef, useMemo, Suspense } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { Heart, Search, Filter, Sparkles, Camera, ExternalLink, MessageSquare, Building2, PawPrint, ArrowLeft, Loader2, CheckCircle2, LayoutGrid, Map as MapIcon, Navigation, MapPin, ChevronDown, ChevronUp, Upload, Trash2, ChevronRight, X, ShieldAlert, Home, Info, LogOut, Star } from 'lucide-react';
import PetPhotoCarousel from '@/components/PetPhotoCarousel';
import CityAutocompleteInput from '@/components/CityAutocompleteInput';
import ChatModal from '@/components/ChatModal';
import { getSignedInUserEmail, signOutUser, isManualPageReload, getSessionAuthHeaders } from '@/lib/authHelper';
import AiLimitModal from '@/components/AiLimitModal';
import ScrollToTopButton from '@/components/ScrollToTopButton';
import MobileFloatingAction from '@/components/MobileFloatingAction';
import { useScrollLock } from '@/lib/useScrollLock';
import type { UnifiedMapListing } from '@/app/api/map/listings/route';
import UnifiedPetMap from '@/components/UnifiedPetMap';

const PartnerReviewsListModal = dynamic(() => import('@/components/PartnerReviewsListModal'), { ssr: false });
const PartnerReviewModal = dynamic(() => import('@/components/PartnerReviewModal'), { ssr: false });

interface PetListing {
  id: string;
  name: string;
  species: string;
  breed: string;
  age: string;
  size: string;
  sex: string;
  photo?: string;
  photo_urls?: string[];
  shelter_id?: string;
  shelter_email?: string;
  shelter_name: string;
  shelter_photo_url?: string;
  shelter_avg_rating?: number;
  shelter_review_count?: number;
  url?: string;
  description?: string;
  temperament?: string;
  city?: string;
  source: 'lumo_bites' | 'rescuegroups';
  tracker_image_url?: string;
  status?: string;
  latitude?: number | null;
  longitude?: number | null;
  lat?: number | null;
  lng?: number | null;
  updated_at?: string | null;
}

function AdoptionContent() {
  const router = useRouter();

  const [selectedShelterForReviews, setSelectedShelterForReviews] = useState<{ id: string; name: string } | null>(null);
  const [activeReviewShelter, setActiveReviewShelter] = useState<{ id: string; name: string } | null>(null);
  const [adopterConfirmModal, setAdopterConfirmModal] = useState<{
    isOpen: boolean;
    shelterId: string;
    shelterName: string;
    petId?: string;
    petName?: string;
    status: 'asking' | 'declined' | 'already_reviewed';
    existingReview?: {
      rating: number;
      reviewText: string;
      ownerName: string;
      createdAt?: string;
    };
  } | null>(null);

  // Inline Map & Filter State
  const [species] = useState('all');
  const [showMap, setShowMap] = useState(true);

  // AI Matcher Modals
  const [isLifestyleModalOpen, setIsLifestyleModalOpen] = useState(false);
  const [isAiLimitModalOpen, setIsAiLimitModalOpen] = useState(false);
  const [aiLimitReason, setAiLimitReason] = useState<string | null>(null);
  const [aiLimitIsPro, setAiLimitIsPro] = useState<boolean | undefined>(undefined);
  const [lifestylePrompt, setLifestylePrompt] = useState('');
  const [lifestyleMatches, setLifestyleMatches] = useState<any[]>([]);
  const [isLifestyleLoading, setIsLifestyleLoading] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  const saveNavigationState = (petId?: string) => {
    if (typeof window === 'undefined') return;
    try {
      const stateToSave = {
        showMap,
        targetPetId: petId,
        scrollY: window.scrollY
      };
      sessionStorage.setItem('lumo_adoption_search_state', JSON.stringify(stateToSave));
    } catch (e) {}
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const email = (
        localStorage.getItem('lumo_pro_email') ||
        localStorage.getItem('lumo_sitter_email') ||
        localStorage.getItem('lumo_shelter_email') ||
        ''
      ).trim();
      setIsLoggedIn(!!email);

      // On manual refresh (F5/pull-to-refresh), reset to clean defaults; on back navigation, restore state
      if (isManualPageReload()) {
        try {
          sessionStorage.removeItem('lumo_adoption_search_state');
        } catch (e) {}
      } else {
        // Restore saved adoption search and filter state
        try {
          const saved = sessionStorage.getItem('lumo_adoption_search_state');
          if (saved) {
            const parsed = JSON.parse(saved);
            if (parsed.showMap !== undefined) setShowMap(parsed.showMap);

            const restoreScroll = () => {
              if (parsed.targetPetId) {
                const el = document.getElementById(`adoption-pet-${parsed.targetPetId}`);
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
    }
  }, []);

  // Sync adoption search state to sessionStorage
  useEffect(() => {
    saveNavigationState();
  }, [showMap]);

  const [isVisualModalOpen, setIsVisualModalOpen] = useState(false);
  const [uploadedPhoto, setUploadedPhoto] = useState<string | null>(null);
  const [visualMatches, setVisualMatches] = useState<any[]>([]);
  const [isVisualLoading, setIsVisualLoading] = useState(false);
  const [visualEmptyMessage, setVisualEmptyMessage] = useState('');

  // Active Pet Chat Modal State
  const [activeChatPet, setActiveChatPet] = useState<any>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const reviewShelterId = sp.get('review_shelter');
    const petId = sp.get('pet_id') || undefined;
    const petName = sp.get('pet_name') || undefined;
    const confirmAdopter = sp.get('confirm_adopter') === 'true';

    if (reviewShelterId) {
      if (confirmAdopter || petId || petName) {
        const userEmail = (getSignedInUserEmail() || '').toLowerCase().trim();
        const declinedKey = `lumo_adoption_declined_${petId || reviewShelterId}_${userEmail}`;
        const isDeclined = !!(userEmail && localStorage.getItem(declinedKey) === 'true');

        setAdopterConfirmModal({
          isOpen: true,
          shelterId: reviewShelterId,
          shelterName: 'Rescue Partner',
          petId,
          petName: petName ? decodeURIComponent(petName) : undefined,
          status: isDeclined ? 'declined' : 'asking',
        });

        // Check if user already reviewed this shelter
        if (userEmail) {
          fetch(`/api/adoption/shelter-reviews?shelter_id=${encodeURIComponent(reviewShelterId)}`)
            .then(res => res.json())
            .then(data => {
              if (data && Array.isArray(data.reviews)) {
                const myReview = data.reviews.find((r: any) => (r.ownerEmail || '').toLowerCase().trim() === userEmail);
                if (myReview) {
                  setAdopterConfirmModal(prev => prev ? {
                    ...prev,
                    status: 'already_reviewed',
                    existingReview: {
                      rating: myReview.rating,
                      reviewText: myReview.reviewText,
                      ownerName: myReview.ownerName,
                      createdAt: myReview.createdAt,
                    }
                  } : null);
                }
              }
            })
            .catch(() => {});
        }
      } else {
        setSelectedShelterForReviews({
          id: reviewShelterId,
          name: 'Rescue Partner'
        });
      }
    }
  }, []);

  useEffect(() => {
    if (!adopterConfirmModal?.petId) return;
    fetch(`/api/adoption/pets?id=${encodeURIComponent(adopterConfirmModal.petId)}`, {
      headers: getSessionAuthHeaders(),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const matchedPet = Array.isArray(data?.pets) ? data.pets[0] : null;
        if (matchedPet) {
          const sName = matchedPet.shelters?.org_name;
          const pName = matchedPet.name;
          setAdopterConfirmModal((prev) =>
            prev
              ? {
                  ...prev,
                  shelterName: prev.shelterName === 'Rescue Partner' && sName ? sName : prev.shelterName,
                  petName: prev.petName || pName,
                }
              : null
          );
        }
      })
      .catch(() => {});
  }, [adopterConfirmModal?.petId]);

  const isOwnPet = (pet: any) => {
    if (!pet) return false;
    if (pet.is_own_shelter) return true;
    const activeEmail = (typeof window !== 'undefined' ? getSignedInUserEmail() : '') || (userShelter as any)?.email || '';
    if (!activeEmail) return false;
    const cleanUser = activeEmail.trim().toLowerCase();
    const cleanShelterEmail = (pet.shelter_email || pet.shelters?.email || '').trim().toLowerCase();
    if (cleanShelterEmail && cleanShelterEmail === cleanUser) return true;
    if (userShelter?.id && pet.shelter_id && String(userShelter.id) === String(pet.shelter_id)) return true;
    return false;
  };

  const handleInquirePet = async (pet: any) => {
    if (isOwnPet(pet)) {
      return;
    }
    if (typeof window !== 'undefined') {
      const activeEmail = getSignedInUserEmail();
      if (!activeEmail) {
        window.dispatchEvent(new Event('lumo-open-signin'));
        return;
      }
    }
    if (pet && pet.id && !pet.shelter_email && !pet.shelters?.email) {
      try {
        const res = await fetch(`/api/adoption/pets?id=${encodeURIComponent(pet.id)}`, {
          headers: getSessionAuthHeaders(),
        });
        if (res.ok) {
          const data = await res.json();
          const fullPet = Array.isArray(data.pets) ? data.pets[0] : null;
          if (fullPet) {
            setActiveChatPet({
              ...pet,
              shelter_email: fullPet.shelters?.email || '',
              shelter_name: fullPet.shelters?.org_name || pet.shelter_name,
              shelters: fullPet.shelters,
            });
            return;
          }
        }
      } catch {
        // Fallback to opening chat modal with existing pet summary
      }
    }
    setActiveChatPet(pet);
  };

  // Shelter Registration Modal & Persistent User Shelter
  const [isShelterRegOpen, setIsShelterRegOpen] = useState(false);

  useScrollLock(isLifestyleModalOpen || isVisualModalOpen || isShelterRegOpen || !!activeChatPet);
  const [shelterFormData, setShelterFormData] = useState({
    org_name: '',
    tax_id: '',
    email: '',
    phone: '',
    address: '',
    city: '',
    state: '',
    zip: '',
    website: ''
  });
  const [shelterRegSuccess, setShelterRegSuccess] = useState(false);
  const [userShelter, setUserShelter] = useState<{ id?: string; status: string; org_name: string; email?: string } | null>(null);

  // Shelter Registration & OTP Verification State
  const [shelterOtpStep, setShelterOtpStep] = useState<'email' | 'code' | 'form'>('email');
  const [shelterOtpEmail, setShelterOtpEmail] = useState('');
  const [shelterOtpCode, setShelterOtpCode] = useState('');
  const [shelterOtpSending, setShelterOtpSending] = useState(false);
  const [shelterOtpVerifying, setShelterOtpVerifying] = useState(false);
  const [shelterOtpError, setShelterOtpError] = useState('');
  const [shelterConflictMsg, setShelterConflictMsg] = useState('');

  const checkShelterEmailConflict = async (emailVal: string) => {
    const trimmed = emailVal.trim().toLowerCase();
    if (!trimmed || !trimmed.includes('@')) return true;
    try {
      const res = await fetch(`/api/partnerships/check-email?email=${encodeURIComponent(trimmed)}&target_type=shelter`);
      const data = await res.json();
      if (data.valid === false) {
        setShelterConflictMsg(data.error);
        return false;
      }
      setShelterConflictMsg('');
      return true;
    } catch (e) {
      return true;
    }
  };

  const handleOpenShelterModal = async () => {
    setShelterConflictMsg('');
    setShelterOtpError('');
    if (typeof window !== 'undefined') {
      const email = (
        localStorage.getItem('lumo_pro_email') ||
        localStorage.getItem('lumo_sitter_email') ||
        localStorage.getItem('lumo_shelter_email') ||
        ''
      ).trim();

      if (email) {
        setShelterOtpEmail(email);
        setShelterFormData(prev => ({ ...prev, email }));
        
        const isClean = await checkShelterEmailConflict(email);
        if (!isClean) {
          setIsShelterRegOpen(true);
          return;
        }

        setShelterOtpStep('form');
      } else {
        setShelterOtpStep('email');
      }
    }
    setIsShelterRegOpen(true);
  };

  const handleSendShelterOtp = async () => {
    const trimmed = shelterOtpEmail.trim().toLowerCase();
    if (!trimmed || !trimmed.includes('@')) {
      setShelterOtpError('Please enter a valid email address.');
      return;
    }
    setShelterOtpError('');
    setShelterOtpSending(true);
    try {
      const isClean = await checkShelterEmailConflict(trimmed);
      if (!isClean) {
        setShelterOtpSending(false);
        return;
      }

      const res = await fetch('/api/petsitting/auth/send-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmed, type: 'owner' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send verification code.');
      setShelterOtpStep('code');
    } catch (err: any) {
      setShelterOtpError(err.message || 'Error sending code.');
    } finally {
      setShelterOtpSending(false);
    }
  };

  const handleVerifyShelterOtp = async () => {
    const trimmedEmail = shelterOtpEmail.trim().toLowerCase();
    const trimmedCode = shelterOtpCode.trim();
    if (!trimmedCode || trimmedCode.length < 6) {
      setShelterOtpError('Please enter the 6-digit code.');
      return;
    }
    setShelterOtpError('');
    setShelterOtpVerifying(true);
    try {
      const res = await fetch('/api/petsitting/auth/verify-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmedEmail, code: trimmedCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invalid or expired code.');

      // Successfully authenticated!
      const mintedToken = data.sessionToken || data.token;
      if (mintedToken) {
        localStorage.setItem('lumo_account_session_token', mintedToken);
      }
      localStorage.setItem('lumo_pro_email', trimmedEmail);
      localStorage.setItem('lumo_shelter_email', trimmedEmail);
      document.cookie = `lumo_pro_email=${encodeURIComponent(trimmedEmail)}; path=/; max-age=${30 * 24 * 60 * 60}; SameSite=Lax`;
      window.dispatchEvent(new Event('lumo-pro-update'));

      setShelterFormData(prev => ({ ...prev, email: trimmedEmail }));

      const isClean = await checkShelterEmailConflict(trimmedEmail);
      if (!isClean) {
        setShelterOtpVerifying(false);
        return;
      }

      // Immediately check if this email is an existing approved shelter
      try {
        const shelterRes = await fetch(`/api/adoption/shelter?email=${encodeURIComponent(trimmedEmail)}`, {
          headers: getSessionAuthHeaders(),
        });
        if (shelterRes.ok) {
          const shelterData = await shelterRes.json();
          if (shelterData && shelterData.shelter) {
            setUserShelter(shelterData.shelter);
          }
        }
      } catch (e) {
        console.error('Failed to check shelter status after verification:', e);
      }

      setShelterOtpStep('form');
    } catch (err: any) {
      setShelterOtpError(err.message || 'Verification failed.');
    } finally {
      setShelterOtpVerifying(false);
    }
  };

  const handleShelterRegSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/adoption/shelter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(shelterFormData)
      });
      if (res.ok) {
        setShelterRegSuccess(true);
        setTimeout(() => {
          setIsShelterRegOpen(false);
        }, 1500);
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.error || 'Failed to submit registration application.');
      }
    } catch {
      alert('Error submitting shelter registration.');
    }
  };

  // Real-time continuous scroll tracker
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let timeoutId: any = null;
    const handleScroll = () => {
      if (timeoutId) clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        try {
          const existing = sessionStorage.getItem('lumo_adoption_search_state');
          const parsed = existing ? JSON.parse(existing) : {};
          parsed.scrollY = window.scrollY;
          if (window.scrollY === 0) {
            delete parsed.targetPetId;
          }
          sessionStorage.setItem('lumo_adoption_search_state', JSON.stringify(parsed));
        } catch (e) {}
      }, 50);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const isRegParam = urlParams.get('register') === 'shelter' || urlParams.get('shelter') === 'true';
      const email = (
        localStorage.getItem('lumo_pro_email') ||
        localStorage.getItem('lumo_sitter_email') ||
        localStorage.getItem('lumo_shelter_email') ||
        ''
      ).trim();

      if (email) {
        setShelterOtpEmail(email);
        setShelterFormData(prev => ({ ...prev, email }));
        
        checkShelterEmailConflict(email).then(isClean => {
          if (isClean) {
            setShelterOtpStep('form');
            fetch(`/api/adoption/shelter?email=${encodeURIComponent(email)}`, {
              headers: getSessionAuthHeaders(),
            })
              .then(r => (r.ok ? r.json() : null))
              .then(data => {
                if (data && data.shelter) {
                  setUserShelter(data.shelter);
                } else {
                  setUserShelter(null);
                }
              })
              .catch(() => setUserShelter(null));
          } else {
            setShelterOtpStep('email');
          }
        });
      } else {
        setShelterOtpStep('email');
        setUserShelter(null);
      }

      if (isRegParam) {
        router.replace('/adoption/shelter');
      }
    }
  }, [router]);

  // Helper to require sign-in for AI tools
  const checkAuthAndRun = (action: () => void) => {
    if (typeof window === 'undefined') return;
    const userEmail = (
      localStorage.getItem('lumo_pro_email') ||
      localStorage.getItem('lumo_sitter_email') ||
      localStorage.getItem('lumo_shelter_email') ||
      ''
    ).trim();

    if (!userEmail) {
      localStorage.setItem('lumo_redirect_after_login', '/adoption');
      window.location.href = '/?signin=true';
      return;
    }
    action();
  };

  // Run AI Text Matcher
  const handleRunLifestyleMatch = async () => {
    if (!lifestylePrompt.trim()) return;

    const userEmail = getSignedInUserEmail();
    if (!userEmail) {
      setAiLimitReason('Please sign in to use AI features.');
      setIsAiLimitModalOpen(true);
      return;
    }

    setIsLifestyleLoading(true);
    setLifestyleMatches([]);

    try {
      const res = await fetch('/api/adoption/ai-match', {
        method: 'POST',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          prompt: lifestylePrompt,
          species: species !== 'all' ? species : undefined,
          email: userEmail
        })
      });

      const data = await res.json();
      if (res.ok) {
        setLifestyleMatches(data.matches || []);
      } else {
        if (res.status === 429 || data.error?.toLowerCase().includes('limit') || data.error?.toLowerCase().includes('sign in') || data.error?.toLowerCase().includes('checks')) {
          setAiLimitReason(data.error || 'Limit reached');
          if (typeof data.isPro === 'boolean') setAiLimitIsPro(data.isPro);
          setIsAiLimitModalOpen(true);
          return;
        }
        alert(data.error || 'Failed to generate lifestyle matches.');
      }
    } catch (err: any) {
      console.error('AI match error:', err);
      alert(err.message || 'An error occurred while matching.');
    } finally {
      setIsLifestyleLoading(false);
    }
  };

  // Run AI Visual Matcher
  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxDim = 1200;
        let width = img.width;
        let height = img.height;

        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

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

  const handleRunVisualMatch = async () => {
    if (!uploadedPhoto) return;
    const userEmail = getSignedInUserEmail();

    if (!userEmail) {
      setAiLimitReason('Please sign in to use AI features.');
      setIsAiLimitModalOpen(true);
      return;
    }

    setIsVisualLoading(true);
    setVisualMatches([]);
    setVisualEmptyMessage('');

    try {
      const res = await fetch('/api/adoption/visual-match', {
        method: 'POST',
        headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ photo: uploadedPhoto, email: userEmail })
      });

      const data = await res.json();
      if (res.ok) {
        if (data.empty) {
          setVisualEmptyMessage(data.message || 'No local rescue photos yet to compare.');
        } else {
          setVisualMatches(data.matches || []);
        }
      } else {
        if (res.status === 429 || data.error?.toLowerCase().includes('limit') || data.error?.toLowerCase().includes('sign in') || data.error?.toLowerCase().includes('checks')) {
          setAiLimitReason(data.error || 'Limit reached');
          if (typeof data.isPro === 'boolean') setAiLimitIsPro(data.isPro);
          setIsAiLimitModalOpen(true);
          return;
        }
        alert(data.error || 'Failed to compare visual match.');
      }
    } catch (err: any) {
      console.error('Visual match error:', err);
      alert(err.message || 'An error occurred while running visual match.');
    } finally {
      setIsVisualLoading(false);
    }
  };

  // Submit Shelter Application
  const handleShelterRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/adoption/shelter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(shelterFormData)
      });
      if (res.ok) {
        const data = await res.json();
        setShelterRegSuccess(true);
        if (data.shelter) {
          setUserShelter(data.shelter);
        }
        setTimeout(() => {
          setShelterRegSuccess(false);
          setIsShelterRegOpen(false);
        }, 3000);
      } else {
        const err = await res.json().catch(() => ({}));
        alert(`Registration failed: ${err.error || 'Check fields'}`);
      }
    } catch {
      alert('An error occurred while submitting.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F3EE] text-[#2B231D] font-sans font-inter">
      {/* HERO SECTION */}
      <section className="bg-gradient-to-b from-[#FAF5EE] to-[#FDFAF7] border-b border-[#E8DDD4] px-6 py-12">
        <div className="max-w-5xl mx-auto text-center space-y-4">
          <div className="inline-flex items-center gap-2 bg-[#F5EDE4] text-[#8B5E3C] px-3.5 py-1.5 rounded-full text-xs font-extrabold uppercase tracking-wider shadow-2xs">
            <Heart className="w-4 h-4 fill-[#8B5E3C]" /> Pet Adoption Portal
          </div>
          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#2B231D] tracking-tight">
            Find Your New Best Friend
          </h1>
          <p className="text-sm sm:text-base font-normal text-[#2B231D] max-w-2xl mx-auto leading-relaxed">
            Search adoptable pets from verified local shelters and RescueGroups partners. Use AI lifestyle matching or visual photo recognition to find your match.
          </p>

          {/* AI MATCHERS TRIGGERS */}
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              onClick={() => checkAuthAndRun(() => setIsLifestyleModalOpen(true))}
              className="bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-3 px-5 rounded-2xl transition-all shadow-sm flex items-center gap-2 text-xs cursor-pointer border-none"
            >
              <Sparkles className="w-4 h-4 text-amber-300" /> AI Lifestyle Matcher
            </button>
            <button
              onClick={() => checkAuthAndRun(() => setIsVisualModalOpen(true))}
              className="bg-white hover:bg-amber-50 text-[#8B5E3C] font-bold py-3 px-5 rounded-2xl transition-all border border-[#E8DDD4] shadow-xs flex items-center gap-2 text-xs cursor-pointer"
            >
              <Camera className="w-4 h-4 text-[#8B5E3C]" /> AI Photo Visual Matcher
            </button>
          </div>
        </div>
      </section>

      {/* MAIN CONTENT FEED (UnifiedPetMap Adopt Layer + Synced Local & RescueGroups Lists) */}
      <main className="max-w-6xl mx-auto px-4 py-8 space-y-6">
        <UnifiedPetMap
          lockedLayer="adopt"
          initialLayer="adopt"
          includeLocalAdoptBeforeSearch={true}
          mapVisible={showMap}
          filterBarId="adoption-filters"
          toolbarExtra={
            <button
              type="button"
              data-testid="adoption-toggle-map-btn"
              onClick={() => setShowMap((prev) => !prev)}
              className="bg-white hover:bg-[#F5EDE4] text-[#8B5E3C] border border-[#E8DDD4] font-extrabold px-3.5 py-2 rounded-full text-xs flex items-center gap-1.5 cursor-pointer transition-all shadow-2xs"
            >
              <MapIcon className="w-4 h-4 text-[#8B5E3C]" />
              <span>{showMap ? 'Hide Map' : 'Show Map'}</span>
              {showMap ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          }
          renderResultsList={({ visibleItems, isLoading, isLoadingRg, hasSearched }) => {
            const unifiedLocalItems = visibleItems.filter((item) => item.source !== 'rescuegroups');
            const unifiedRgItems = visibleItems.filter((item) => item.source === 'rescuegroups');
            const totalCount = visibleItems.length;

            return (
              <div className="space-y-6">
                <div className="flex items-center justify-between flex-wrap gap-3 pb-2 border-b border-[#E8DDD4]">
                  <span className="text-xs text-gray-500 font-medium">
                    Interactive map pins and listings stay in sync with your selected filters
                  </span>
                  <span
                    data-testid="adoption-count-badge"
                    aria-live="polite"
                    className="bg-amber-100 text-amber-900 text-xs font-bold px-3 py-1 rounded-full inline-flex items-center gap-1.5"
                  >
                    {isLoading || isLoadingRg ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                        Loading adoptable pets…
                      </>
                    ) : (
                      `${totalCount} adoptable ${totalCount === 1 ? 'pet' : 'pets'} listed`
                    )}
                  </span>
                </div>

                {/* SECTION 1: LOCAL RESCUES ON LUMO BITES */}
                <section className="space-y-4 bg-amber-50/50 p-5 md:p-6 rounded-3xl border border-amber-200/80 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-xl md:text-2xl font-black text-gray-900 flex items-center gap-2">
                        <Building2 className="w-6 h-6 text-[#8B5E3C]" /> Local Rescues on Lumo Bites
                      </h2>
                      <p className="text-xs text-gray-600">Direct shelter partner listings — message shelter in-app</p>
                    </div>
                    <span className="bg-[#8B5E3C] text-white text-xs font-bold px-3 py-1 rounded-full shadow-2xs">
                      {unifiedLocalItems.length} local pets
                    </span>
                  </div>

                  {unifiedLocalItems.length === 0 ? (
                    <div className="bg-white p-8 rounded-3xl border border-[#E8DDD4] text-center space-y-2">
                      <PawPrint className="w-8 h-8 text-gray-300 mx-auto" />
                      <p className="font-bold text-sm text-gray-700">No local shelter listings matching your filter</p>
                      <p className="text-xs text-gray-400">Check back soon as local shelters add new pets, or browse RescueGroups listings below.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      {unifiedLocalItems.map((item) => {
                        const rawId = item.id.replace(/^adopt-/, '');
                        const petObj: PetListing = {
                          id: rawId,
                          name: item.title,
                          species: item.species || 'other',
                          breed: item.breed || item.subtitle.split('•')[0]?.trim() || 'Mixed',
                          age: item.age || '',
                          size: item.size || '',
                          sex: item.sex || '',
                          photo: item.photo,
                          photo_urls: item.photoUrls && item.photoUrls.length > 0 ? item.photoUrls : item.photo ? [item.photo] : [],
                          shelter_id: item.shelterId,
                          shelter_name: item.shelterName || 'Local Rescue Partner',
                          shelter_photo_url: item.shelterPhotoUrl,
                          shelter_avg_rating: item.avgRating || 0,
                          shelter_review_count: item.reviewCount || 0,
                          temperament: item.temperament,
                          city: item.city,
                          source: 'lumo_bites',
                          status: item.status,
                        };
                        return (
                          <div
                            key={item.id}
                            id={`adoption-pet-${rawId}`}
                            className="bg-white rounded-3xl border border-amber-200 hover:border-[#8B5E3C] overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
                          >
                            <div className="p-4 space-y-3">
                              <div className="relative">
                                <PetPhotoCarousel photoUrls={petObj.photo_urls || []} petType={petObj.species} className="w-full h-48 rounded-2xl" />
                                <span className="absolute top-2 left-2 bg-[#8B5E3C] text-white text-[10px] font-black px-2.5 py-1 rounded-full shadow-md flex items-center gap-1.5 z-10">
                                  <Home className="w-3 h-3" />
                                  <span>Lumo Bites Shelter</span>
                                </span>
                              </div>
                              <div>
                                <div className="flex items-center justify-between gap-2">
                                  <h3 className="font-extrabold text-base text-gray-900 truncate">{petObj.name}</h3>
                                  {petObj.age && (
                                    <span className="text-[11px] font-bold bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full capitalize shrink-0">{petObj.age}</span>
                                  )}
                                </div>
                                <p className="text-sm text-gray-500 font-medium">
                                  {[petObj.breed, petObj.size, petObj.sex].filter(Boolean).join(' • ')}
                                </p>
                                <div className="flex items-center justify-between gap-2 mt-1.5 flex-wrap">
                                  <div className="text-[11px] text-[#8B5E3C] font-bold flex items-center gap-1.5 min-w-0">
                                    {petObj.shelter_photo_url ? (
                                      <img src={petObj.shelter_photo_url} alt={petObj.shelter_name} className="w-4 h-4 rounded-full object-cover shrink-0 border border-amber-200" />
                                    ) : (
                                      <Building2 className="w-3.5 h-3.5 shrink-0 text-[#8B5E3C]" />
                                    )}
                                    <span className="truncate">{petObj.shelter_name}</span>
                                  </div>

                                  {petObj.shelter_id && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedShelterForReviews({ id: petObj.shelter_id!, name: petObj.shelter_name });
                                      }}
                                      className="flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200/80 px-2 py-0.5 rounded-full transition-colors cursor-pointer"
                                      title="View Shelter Reviews"
                                    >
                                      <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />
                                      <span>{Number(petObj.shelter_avg_rating || 0) > 0 ? Number(petObj.shelter_avg_rating).toFixed(1) : 'New'}</span>
                                      <span className="text-[#8B7E7D]">({petObj.shelter_review_count || 0})</span>
                                    </button>
                                  )}
                                </div>
                                {petObj.temperament && (
                                  <p className={`text-sm text-gray-700 bg-amber-50/70 p-2.5 rounded-xl border border-amber-100 mt-2 leading-relaxed ${!isLoggedIn ? 'blur-[3px] select-none' : ''}`}>
                                    {petObj.temperament}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="p-4 pt-0">
                              {isOwnPet(petObj) ? (
                                <div className="w-full bg-amber-50 text-[#8B5E3C] border border-amber-200/80 font-bold py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-1.5 select-none">
                                  <PawPrint className="w-4 h-4 text-[#8B5E3C]" /> Your Shelter Listing
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleInquirePet(petObj)}
                                  className="w-full bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer border-none transition-all shadow-xs"
                                >
                                  <MessageSquare className="w-4 h-4" /> Ask About {petObj.name}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* SECTION 2: MORE PETS NEARBY (VIA RESCUEGROUPS) */}
                <section className="space-y-4 bg-[#FAF6F0]/70 p-5 md:p-6 rounded-3xl border border-amber-300/40 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-xl md:text-2xl font-black text-gray-900 flex items-center gap-2">
                        <Heart className="w-6 h-6 text-amber-600" /> More Pets Nearby (via RescueGroups)
                      </h2>
                      <p className="text-sm text-gray-600">External partner listings — click full listing to contact rescue</p>
                      <p className="text-[10px] text-amber-600/80 mt-1 italic font-medium">*Note: Partner listings are periodically synced and may occasionally reflect pets that have just been adopted.</p>
                    </div>
                    <span className="bg-amber-600 text-white text-xs font-bold px-3 py-1 rounded-full shadow-2xs shrink-0">
                      {unifiedRgItems.length} pets
                    </span>
                  </div>

                  {!hasSearched && unifiedRgItems.length === 0 ? (
                    <div className="bg-white p-6 rounded-2xl border border-[#E8DDD4] text-center text-xs text-gray-600">
                      Enter a city or ZIP code above (or choose Use My Location) to load nearby RescueGroups partner pets.
                    </div>
                  ) : unifiedRgItems.length === 0 && !isLoadingRg ? (
                    <div className="bg-white p-6 rounded-2xl border border-[#E8DDD4] text-center text-xs text-gray-600">
                      No RescueGroups partner pets matched your current filters in this area.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      {unifiedRgItems.map((item) => (
                        <div
                          key={item.id}
                          style={{ boxShadow: '0 2px 8px rgba(139, 94, 60, 0.04), 0 1px 3px rgba(0, 0, 0, 0.02)' }}
                          className="bg-white rounded-3xl border border-[#DFD3C7] hover:border-[#8B5E3C] overflow-hidden shadow-xs hover:shadow-xl transition-all flex flex-col justify-between"
                        >
                          <div className="p-4 space-y-3">
                            <div className="relative">
                              <img src={item.photo || '/placeholder-pet.png'} alt={item.title} className="w-full h-48 rounded-2xl object-cover" />
                              <span className="absolute top-2 left-2 bg-amber-600 text-white text-[10px] font-black px-2.5 py-1 rounded-full shadow-md flex items-center gap-1.5 z-10">
                                <ExternalLink className="w-3 h-3" />
                                <span>RescueGroups Partner</span>
                              </span>
                            </div>
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <h3 className="font-extrabold text-base text-gray-900 truncate">{item.title}</h3>
                                {item.age && (
                                  <span className="text-[11px] font-bold bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full capitalize shrink-0">{item.age}</span>
                                )}
                              </div>
                              <p className="text-xs text-gray-500 font-medium">
                                {[item.breed || item.subtitle, item.size, item.sex].filter(Boolean).join(' • ')}
                              </p>
                              <p className="text-[11px] text-[#8B5E3C] font-bold mt-1 flex items-center gap-1 truncate">
                                <Building2 className="w-3.5 h-3.5 shrink-0" /> {item.shelterName || 'Local Rescue Partner'}
                              </p>
                              {item.descriptionSummary && (
                                <p className={`text-xs text-gray-600 line-clamp-2 mt-2 leading-relaxed ${!isLoggedIn ? 'blur-[3px] select-none' : ''}`}>
                                  {item.descriptionSummary}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="p-4 pt-0">
                            <a
                              href={item.href || 'https://rescuegroups.org'}
                              target="_blank"
                              rel="noreferrer"
                              className="w-full bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-2 border border-amber-200 no-underline transition-all"
                            >
                              <ExternalLink className="w-4 h-4" /> View Full Listing
                            </a>
                          </div>
                          {item.trackerImageUrl && (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={item.trackerImageUrl} width="0" height="0" alt="" aria-hidden="true" />
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            );
          }}
        />
      </main>

      {/* AI LIFESTYLE MATCHER MODAL */}
      {isLifestyleModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-gray-900 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#8B5E3C]" /> AI Lifestyle Matcher
              </h3>
              <button onClick={() => setIsLifestyleModalOpen(false)} className="text-xs font-bold text-gray-400 hover:text-gray-600 cursor-pointer border-none bg-transparent">Close</button>
            </div>

            <p className="text-xs text-gray-500">Describe your home, routine, and ideal companion.</p>

            <div className="space-y-3">
              <textarea
                rows={3}
                value={lifestylePrompt}
                onChange={e => setLifestylePrompt(e.target.value)}
                placeholder="e.g. 2-bedroom apartment, toddler at home. Looking for a calm, low-energy dog."
                className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-3 text-xs text-gray-800 focus:outline-none focus:border-[#8B5E3C]"
              />

              <button
                onClick={handleRunLifestyleMatch}
                disabled={!lifestylePrompt.trim() || isLifestyleLoading}
                className="w-full bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-3 rounded-xl text-xs cursor-pointer border-none flex items-center justify-center gap-2"
              >
                {isLifestyleLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {isLifestyleLoading ? 'Analyzing Listings…' : 'Find Matching Pets'}
              </button>
            </div>

            {/* RESULTS */}
            {lifestyleMatches.length > 0 && (
              <div className="space-y-3 pt-2 border-t border-gray-100">
                <h4 className="font-bold text-xs text-gray-800">Top AI Ranked Matches:</h4>
                <div className="space-y-3 max-h-60 overflow-y-auto">
                  {lifestyleMatches.map((match, idx) => (
                    <div key={idx} className="bg-amber-50/60 border border-amber-100 p-3 rounded-2xl flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h5 className="font-bold text-gray-900">{match.pet.name} ({match.pet.species})</h5>
                          <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full">{match.score}% Match</span>
                        </div>
                        <p className="text-[11px] text-gray-600 mt-0.5">{match.reason}</p>
                      </div>
                      {match.pet.source === 'lumo_bites' ? (
                        isOwnPet(match.pet) ? (
                          <span className="bg-amber-100 text-[#8B5E3C] font-bold text-[11px] py-1.5 px-3 rounded-xl shrink-0 select-none">
                            Your Pet
                          </span>
                        ) : (
                          <button
                            onClick={() => { setIsLifestyleModalOpen(false); handleInquirePet(match.pet); }}
                            className="bg-[#8B5E3C] text-white font-bold text-[11px] py-1.5 px-3 rounded-xl shrink-0 border-none cursor-pointer"
                          >
                            Inquire
                          </button>
                        )
                      ) : (
                        <a
                          href={match.pet.url || 'https://www.rescuegroups.org'}
                          target="_blank"
                          rel="noreferrer"
                          className="bg-gray-200 text-gray-800 font-bold text-[11px] py-1.5 px-3 rounded-xl shrink-0 no-underline"
                        >
                          View
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* AI PHOTO VISUAL MATCHER MODAL */}
      {isVisualModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold text-gray-900 flex items-center gap-2">
                <Camera className="w-5 h-5 text-[#8B5E3C]" /> AI Photo Visual Matcher
              </h3>
              <button
                onClick={() => {
                  setIsVisualModalOpen(false);
                  setUploadedPhoto(null);
                  setVisualMatches([]);
                  setVisualEmptyMessage('');
                }}
                className="text-xs font-bold text-gray-400 hover:text-gray-600 cursor-pointer border-none bg-transparent"
              >
                Close
              </button>
            </div>

            <p className="text-xs text-gray-500 leading-relaxed">
              Upload or snap a photo of a pet you love to find visually similar adoptable candidates from local shelters.
            </p>

            <div className="space-y-4">
              {/* Hidden file inputs for Camera and Gallery */}
              <input
                id="visual-camera-input"
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoUpload}
                className="hidden"
              />
              <input
                id="visual-file-input"
                type="file"
                accept="image/*"
                onChange={handlePhotoUpload}
                className="hidden"
              />

              {!uploadedPhoto ? (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => document.getElementById('visual-camera-input')?.click()}
                    className="p-4 rounded-2xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[#8B5E3C] font-bold text-xs flex flex-col items-center justify-center gap-2 cursor-pointer transition-all shadow-2xs"
                  >
                    <Camera className="w-6 h-6 text-[#8B5E3C]" />
                    <span>Take Photo (Camera)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => document.getElementById('visual-file-input')?.click()}
                    className="p-4 rounded-2xl bg-[#FAF6F0] hover:bg-[#F5EDE4] border border-gray-200 text-gray-700 font-bold text-xs flex flex-col items-center justify-center gap-2 cursor-pointer transition-all shadow-2xs"
                  >
                    <Upload className="w-6 h-6 text-gray-500" />
                    <span>Choose from Library</span>
                  </button>
                </div>
              ) : (
                <div className="relative bg-[#FAF6F0] p-3 rounded-2xl border border-gray-200 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <img src={uploadedPhoto} alt="Uploaded target" className="w-20 h-20 rounded-xl object-cover border border-amber-200" />
                    <div>
                      <p className="font-extrabold text-xs text-gray-900">Photo Attached</p>
                      <p className="text-[11px] text-gray-500">Ready for visual AI comparison</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUploadedPhoto(null);
                      setVisualMatches([]);
                      setVisualEmptyMessage('');
                    }}
                    className="p-2 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 text-xs font-bold border border-red-200 cursor-pointer flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                </div>
              )}

              <button
                onClick={handleRunVisualMatch}
                disabled={!uploadedPhoto || isVisualLoading}
                className={`w-full font-bold py-3 px-4 rounded-xl text-xs flex items-center justify-center gap-2 border-none transition-all ${
                  uploadedPhoto && !isVisualLoading
                    ? 'bg-[#8B5E3C] hover:bg-[#734A2E] text-white cursor-pointer shadow-xs'
                    : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                }`}
              >
                {isVisualLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Analyzing Visual Features…</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>{uploadedPhoto ? 'Find Visually Similar Pets' : 'Select or Take a Photo First'}</span>
                  </>
                )}
              </button>
            </div>

            {/* VISUAL RESULTS */}
            {visualEmptyMessage ? (
              <div className="bg-amber-50 border border-amber-200 p-3.5 rounded-2xl text-xs text-amber-900 font-medium text-center flex items-center justify-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>{visualEmptyMessage}</span>
              </div>
            ) : visualMatches.length > 0 ? (
              <div className="space-y-3 pt-2 border-t border-gray-100">
                <h4 className="font-bold text-xs text-gray-800">Visually Similar Local Shelter Candidates:</h4>
                <div className="grid grid-cols-2 gap-3 max-h-60 overflow-y-auto">
                  {visualMatches.map((m, idx) => (
                    <div key={idx} className="bg-white border border-[#E8DDD4] p-3 rounded-2xl space-y-2 text-xs">
                      <img src={m.pet.photo || '/placeholder-pet.png'} alt={m.pet.name} className="w-full h-24 rounded-xl object-cover" />
                      <div>
                        <h5 className="font-bold text-gray-900">{m.pet.name}</h5>
                        <p className="text-[11px] text-gray-500">{m.pet.breed}</p>
                        <p className="text-[10px] text-emerald-700 font-bold mt-1">{m.similarityScore}% Visual Match</p>
                      </div>
                      {isOwnPet(m.pet) ? (
                        <div className="w-full bg-amber-50 text-[#8B5E3C] font-bold py-1.5 rounded-xl text-[11px] text-center border border-amber-200/80 select-none">
                          Your Listing
                        </div>
                      ) : (
                        <button
                          onClick={() => { setIsVisualModalOpen(false); handleInquirePet(m.pet); }}
                          className="w-full bg-[#8B5E3C] text-white font-bold py-1.5 rounded-xl text-[11px] border-none cursor-pointer"
                        >
                          Ask About {m.pet.name}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* SHELTER REGISTRATION MODAL */}
      {isShelterRegOpen && typeof window !== 'undefined' && createPortal(
        <div className="modal-overlay fixed inset-0 z-[100000] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-hidden">
          {shelterConflictMsg ? (
            <div className="max-w-md w-full bg-white rounded-3xl p-6 sm:p-8 shadow-xl border border-rose-100 text-center relative animate-modal-spring">
              <button
                onClick={() => { setIsShelterRegOpen(false); router.push('/'); }}
                className="absolute top-4 right-4 p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-all cursor-pointer border-none bg-transparent"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
              <div className="w-14 h-14 bg-rose-50 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-rose-100">
                <ShieldAlert className="w-7 h-7 text-rose-600" />
              </div>
              <h1 className="text-xl font-black text-[#4A3E3D] mb-2">Account Conflict</h1>
              <p className="text-xs text-[#8B7E7D] leading-relaxed mb-6">
                {shelterConflictMsg}
              </p>
              <button
                type="button"
                onClick={() => {
                  setShelterConflictMsg('');
                  setShelterOtpStep('email');
                  setShelterOtpEmail('');
                  signOutUser({ redirectTo: '/adoption', reload: true });
                }}
                className="w-full bg-rose-600 hover:bg-rose-700 text-white font-bold py-3.5 rounded-xl transition-all shadow-md cursor-pointer text-sm flex items-center justify-center gap-2 border-none"
              >
                <LogOut className="w-4 h-4" /> Sign Out / Switch Account
              </button>
            </div>
          ) : (
            <div className="bg-white rounded-3xl max-w-md w-full max-h-[90dvh] flex flex-col shadow-2xl relative overflow-hidden">
              {/* Header */}
              <div className="p-6 border-b border-gray-100 relative shrink-0">
                <button
                  onClick={() => { setIsShelterRegOpen(false); router.push('/'); }}
                  className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 border-none bg-transparent cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>

                <h3 className="text-lg font-extrabold text-gray-900 flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-[#8B5E3C]" /> Rescue / Shelter Registration
                </h3>
              </div>

              {/* Scrollable Content Body */}
              <div className="flex-1 overflow-y-auto p-6 space-y-4 text-left">
                {shelterRegSuccess ? (
                  <div className="bg-emerald-50 border border-emerald-200 p-4 rounded-2xl text-center space-y-2 text-xs text-emerald-900 font-medium">
                    <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                    <p className="font-bold text-sm">Application Submitted!</p>
                    <p>Your shelter application is pending admin review. You will receive an update once approved.</p>
                  </div>
              ) : shelterOtpStep === 'email' ? (
                <div className="space-y-4 text-xs">
                  <p className="text-gray-600">
                    Enter your organization or contact email to receive a 6-digit verification code before registering.
                  </p>

                  {shelterOtpError && (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 font-semibold">
                      {shelterOtpError}
                    </div>
                  )}

                  <div>
                    <label className="font-bold text-gray-700 block mb-1 uppercase tracking-wider">
                      Contact / Organization Email *
                    </label>
                    <input
                      type="email"
                      value={shelterOtpEmail}
                      onChange={e => setShelterOtpEmail(e.target.value)}
                      placeholder="contact@shelter.org"
                      className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-3 text-sm text-gray-900 focus:outline-none focus:border-[#8B5E3C]"
                    />
                  </div>

                  <div className="flex gap-2">
                    <button
                      onClick={handleSendShelterOtp}
                      disabled={shelterOtpSending}
                      className="flex-1 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-3 rounded-xl cursor-pointer border-none text-sm transition-all"
                    >
                      {shelterOtpSending ? 'Sending Code...' : 'Send Verification Code'}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setIsShelterRegOpen(false); router.push('/'); }}
                      className="bg-gray-100 text-gray-700 font-bold px-4 py-3 rounded-xl cursor-pointer border-none text-sm"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : shelterOtpStep === 'code' ? (
                <div className="space-y-4 text-xs">
                  <div className="bg-orange-50 border border-orange-100 p-3 rounded-xl text-center">
                    <p className="text-orange-900 font-medium">
                      Verification code sent to <strong>{shelterOtpEmail}</strong>
                    </p>
                    <button
                      onClick={() => setShelterOtpStep('email')}
                      className="text-[11px] font-bold text-[#8B5E3C] underline mt-1 border-none bg-transparent cursor-pointer"
                    >
                      Change Email
                    </button>
                  </div>

                  {shelterOtpError && (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 font-semibold">
                      {shelterOtpError}
                    </div>
                  )}

                  <div>
                    <label className="font-bold text-gray-700 block mb-1 uppercase tracking-wider">
                      Enter 6-Digit Verification Code *
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      value={shelterOtpCode}
                      onChange={e => setShelterOtpCode(e.target.value)}
                      placeholder="123456"
                      className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-3 text-center text-lg font-mono font-bold tracking-widest text-gray-900 focus:outline-none focus:border-[#8B5E3C]"
                    />
                  </div>

                  <div className="flex gap-2">
                    <button
                      onClick={handleVerifyShelterOtp}
                      disabled={shelterOtpVerifying}
                      className="flex-1 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-3 rounded-xl cursor-pointer border-none text-sm transition-all"
                    >
                      {shelterOtpVerifying ? 'Verifying...' : 'Verify Code & Proceed'}
                    </button>
                    <button
                      type="button"
                      onClick={() => { setIsShelterRegOpen(false); router.push('/'); }}
                      className="bg-gray-100 text-gray-700 font-bold px-4 py-3 rounded-xl cursor-pointer border-none text-sm"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleShelterRegSubmit} className="space-y-3 text-xs">
                  <div>
                    <label className="font-bold text-gray-700 block mb-1">Organization / Rescue Name *</label>
                    <input
                      type="text"
                      required
                      value={shelterFormData.org_name}
                      onChange={e => setShelterFormData({ ...shelterFormData, org_name: e.target.value })}
                      className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2.5 text-gray-900 focus:outline-none focus:border-[#8B5E3C]"
                      placeholder="e.g. City Animal Rescue"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-gray-700 block mb-1">EIN / Tax ID (Optional)</label>
                    <input
                      type="text"
                      value={shelterFormData.tax_id}
                      onChange={e => setShelterFormData({ ...shelterFormData, tax_id: e.target.value })}
                      className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2.5 text-gray-900 focus:outline-none focus:border-[#8B5E3C]"
                      placeholder="12-3456789"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-gray-700 block mb-1">Contact Email *</label>
                    <input
                      type="email"
                      required
                      readOnly
                      value={shelterFormData.email}
                      className="w-full bg-gray-100 border border-gray-200 rounded-xl p-2.5 text-gray-600 cursor-not-allowed font-medium"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-gray-700 block mb-1">Phone Number (Optional)</label>
                    <input
                      type="tel"
                      value={shelterFormData.phone}
                      onChange={e => setShelterFormData({ ...shelterFormData, phone: e.target.value })}
                      className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2.5 text-gray-900 focus:outline-none focus:border-[#8B5E3C]"
                      placeholder="(555) 000-0000"
                    />
                  </div>

                  <div>
                    <CityAutocompleteInput
                      label="Address / Location *"
                      value={shelterFormData.city}
                      onChange={val => setShelterFormData({ ...shelterFormData, city: val })}
                      placeholder="e.g. Austin, TX or 123 Main St"
                      required
                    />
                  </div>

                  <div>
                    <label className="font-bold text-gray-700 block mb-1">Website (Optional)</label>
                    <input
                      type="url"
                      value={shelterFormData.website}
                      onChange={e => setShelterFormData({ ...shelterFormData, website: e.target.value })}
                      className="w-full bg-[#FAF6F0] border border-gray-200 rounded-xl p-2.5 text-gray-900 focus:outline-none focus:border-[#8B5E3C]"
                      placeholder="https://..."
                    />
                  </div>

                  <div className="flex gap-2 pt-2">
                    <button
                      type="submit"
                      className="flex-1 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-3 rounded-xl cursor-pointer border-none text-sm"
                    >
                      Submit Application
                    </button>
                    <button
                      type="button"
                      onClick={() => { setIsShelterRegOpen(false); router.push('/'); }}
                      className="bg-gray-100 text-gray-700 font-bold px-4 py-3 rounded-xl cursor-pointer border-none text-sm"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </div>,
      document.body
    )}

      {/* ADOPTION PET INQUIRY CHAT MODAL */}
      {activeChatPet && (
        <ChatModal
          isOpen={true}
          onClose={() => setActiveChatPet(null)}
          bookingId={activeChatPet.id}
          bookingDetails={`Adoption Inquiry • ${activeChatPet.name}`}
          currentUserEmail={
            (typeof window !== 'undefined'
              ? localStorage.getItem('lumo_pro_email') || localStorage.getItem('lumo_sitter_email') || localStorage.getItem('lumo_shelter_email')
              : '') || ''
          }
          otherUserName={activeChatPet.shelter_name || activeChatPet.shelters?.org_name || 'Rescue Partner'}
          otherUserEmail={activeChatPet.shelter_email || activeChatPet.shelters?.email || ''}
          otherUserType="shelter"
          onReport={async (email, type) => {
            if (!email) return;
            const reason = window.prompt("Please state the reason for reporting this organization/conversation:");
            if (!reason || !reason.trim()) return;
            try {
              const reporter = localStorage.getItem('lumo_pro_email') || localStorage.getItem('lumo_sitter_email') || localStorage.getItem('lumo_shelter_email') || 'anonymous@lumobites.net';
              const res = await fetch('/api/reports', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  reported_email: email,
                  reporter_email: reporter,
                  reason: reason.trim(),
                  details: `Adoption inquiry report for pet: ${activeChatPet.name} (ID: ${activeChatPet.id})`,
                  reported_type: type || 'shelter',
                }),
              });
              if (res.ok) {
                alert('Thank you. Your report has been submitted for admin review.');
              } else {
                const data = await res.json().catch(() => ({}));
                alert(data.error || 'Failed to submit report. Please try again.');
              }
            } catch {
              alert('An error occurred submitting the report. Please try again.');
            }
          }}
          onBlock={async (email) => {
            if (!email) return;
            if (!window.confirm("Are you sure you want to block this organization? You will no longer see their listings.")) return;
            try {
              const blocker = localStorage.getItem('lumo_pro_email') || localStorage.getItem('lumo_sitter_email') || localStorage.getItem('lumo_shelter_email') || '';
              if (blocker) {
                await fetch('/api/petsitting/block', {
                  method: 'POST',
                  headers: getSessionAuthHeaders({ 'Content-Type': 'application/json' }),
                  body: JSON.stringify({
                    blockerEmail: blocker,
                    blockedEmail: email
                  })
                });
              }
              if (typeof window !== 'undefined') {
                try {
                  const currentBlocked = JSON.parse(localStorage.getItem('lumo_blocked_emails') || '[]');
                  if (!currentBlocked.includes(email.toLowerCase().trim())) {
                    currentBlocked.push(email.toLowerCase().trim());
                    localStorage.setItem('lumo_blocked_emails', JSON.stringify(currentBlocked));
                  }
                } catch {}
              }
              alert('Organization blocked successfully.');
              setActiveChatPet(null);
            } catch {
              alert('Failed to block organization. Please try again.');
            }
          }}
          petDetails={activeChatPet}
          chatType="adoption"
          shelterId={activeChatPet.shelter_id}
        />
      )}

      <AiLimitModal
        isOpen={isAiLimitModalOpen}
        onClose={() => setIsAiLimitModalOpen(false)}
        reason={aiLimitReason}
        isPro={aiLimitIsPro}
      />

      {/* Partner Reviews Modal */}
      {selectedShelterForReviews && (
        <PartnerReviewsListModal
          isOpen={!!selectedShelterForReviews}
          onClose={() => setSelectedShelterForReviews(null)}
          partnerId={selectedShelterForReviews.id}
          partnerName={selectedShelterForReviews.name}
          partnerType="shelter"
          currentUserEmail={typeof window !== 'undefined' ? getSignedInUserEmail() : ''}
        />
      )}

      {/* ADOPTER CONFIRMATION GATE MODAL */}
      {adopterConfirmModal && adopterConfirmModal.isOpen && (
        <div className="fixed inset-0 z-[99999] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-7 shadow-2xl border border-[#DFD3C7] relative animate-modal-spring text-left">
            <button
              onClick={() => {
                setAdopterConfirmModal(null);
                if (typeof window !== 'undefined') {
                  const url = new URL(window.location.href);
                  url.searchParams.delete('review_shelter');
                  url.searchParams.delete('pet_id');
                  url.searchParams.delete('pet_name');
                  url.searchParams.delete('confirm_adopter');
                  window.history.replaceState({}, '', url.pathname);
                }
              }}
              className="absolute top-4 right-4 p-2 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100 transition-colors cursor-pointer border-none bg-transparent"
            >
              <X className="w-5 h-5" />
            </button>

            {adopterConfirmModal.status === 'asking' ? (
              <div>
                <div className="w-14 h-14 bg-emerald-50 rounded-2xl flex items-center justify-center text-3xl mb-4 border border-emerald-100">
                  🐾
                </div>
                <h2 className="text-xl font-black text-[#2E2419]">
                  Did you adopt {adopterConfirmModal.petName || 'this pet'}?
                </h2>
                <p className="text-sm text-[#8B7E7D] mt-2 leading-relaxed">
                  {adopterConfirmModal.petName
                    ? `${adopterConfirmModal.petName} has found a forever home with ${adopterConfirmModal.shelterName}! Please confirm if you finalized this adoption so you can share your experience:`
                    : `We're thrilled this pet found a forever home with ${adopterConfirmModal.shelterName}! Please confirm if you finalized this adoption:`
                  }
                </p>

                <div className="flex flex-col gap-2.5 mt-6">
                  <button
                    type="button"
                    onClick={() => {
                      const shelterId = adopterConfirmModal.shelterId;
                      const shelterName = adopterConfirmModal.shelterName;
                      setAdopterConfirmModal(null);
                      setActiveReviewShelter({ id: shelterId, name: shelterName });
                      if (typeof window !== 'undefined') {
                        const url = new URL(window.location.href);
                        url.searchParams.delete('review_shelter');
                        url.searchParams.delete('pet_id');
                        url.searchParams.delete('pet_name');
                        url.searchParams.delete('confirm_adopter');
                        window.history.replaceState({}, '', url.pathname);
                      }
                    }}
                    className="w-full bg-[#8B5E3C] hover:bg-[#734A2E] active:scale-98 text-white font-bold py-3.5 px-4 rounded-2xl transition-all shadow-md text-sm border-none cursor-pointer flex items-center justify-center gap-2"
                  >
                    <span>🎉</span> Yes, I adopted {adopterConfirmModal.petName || 'them'}!
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const userEmail = (typeof window !== 'undefined' ? getSignedInUserEmail() : '').toLowerCase().trim();
                      if (userEmail && typeof window !== 'undefined') {
                        const key = `lumo_adoption_declined_${adopterConfirmModal.petId || adopterConfirmModal.shelterId}_${userEmail}`;
                        localStorage.setItem(key, 'true');
                      }
                      setAdopterConfirmModal(prev => prev ? { ...prev, status: 'declined' } : null);
                    }}
                    className="w-full bg-[#FAF6F2] hover:bg-[#F2E8DF] active:scale-98 text-[#8B7E7D] hover:text-[#2E2419] font-bold py-3 px-4 rounded-2xl transition-all text-xs border border-[#E2D5C8] cursor-pointer"
                  >
                    No, I was just inquiring
                  </button>
                </div>
              </div>
            ) : adopterConfirmModal.status === 'already_reviewed' ? (
              <div>
                <div className="w-14 h-14 bg-amber-50 rounded-2xl flex items-center justify-center text-3xl mb-4 border border-amber-100">
                  ⭐
                </div>
                <h2 className="text-xl font-black text-[#2E2419]">
                  You've already reviewed this adoption!
                </h2>
                <p className="text-sm text-[#8B7E7D] mt-2 leading-relaxed">
                  Thank you for sharing your experience with {adopterConfirmModal.shelterName}! Your review helps other adopters find their furry companions.
                </p>

                {adopterConfirmModal.existingReview && (
                  <div className="mt-4 bg-[#FAF6F2] border border-[#E2D5C8] rounded-2xl p-4 text-left space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1 text-amber-400">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            className={`w-4 h-4 ${i < (adopterConfirmModal.existingReview?.rating || 5) ? 'fill-amber-400 text-amber-400' : 'text-gray-300'}`}
                          />
                        ))}
                      </div>
                      <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded-full">
                        Verified Adopter
                      </span>
                    </div>
                    <p className="text-xs text-[#2E2419] italic leading-relaxed">
                      "{adopterConfirmModal.existingReview.reviewText}"
                    </p>
                    <p className="text-[10px] text-[#8B7E7D]">
                      — {adopterConfirmModal.existingReview.ownerName}
                    </p>
                  </div>
                )}

                <div className="mt-6">
                  <button
                    type="button"
                    onClick={() => {
                      setAdopterConfirmModal(null);
                      if (typeof window !== 'undefined') {
                        const url = new URL(window.location.href);
                        url.searchParams.delete('review_shelter');
                        url.searchParams.delete('pet_id');
                        url.searchParams.delete('pet_name');
                        url.searchParams.delete('confirm_adopter');
                        window.history.replaceState({}, '', url.pathname);
                      }
                    }}
                    className="w-full bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-3.5 px-4 rounded-2xl transition-all shadow-md text-sm border-none cursor-pointer"
                  >
                    Back to Adoption Listings
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div className="w-14 h-14 bg-amber-50 rounded-2xl flex items-center justify-center text-3xl mb-4 border border-amber-100">
                  💙
                </div>
                <h2 className="text-xl font-black text-[#2E2419]">
                  Thanks for letting us know!
                </h2>
                <p className="text-sm text-[#8B7E7D] mt-2 leading-relaxed">
                  Reviews on Lumo Bites are reserved for confirmed adopters so our community receives authentic feedback. We hope you find your perfect pet match soon! 🐾
                </p>

                <div className="mt-6">
                  <button
                    type="button"
                    onClick={() => {
                      setAdopterConfirmModal(null);
                      if (typeof window !== 'undefined') {
                        const url = new URL(window.location.href);
                        url.searchParams.delete('review_shelter');
                        url.searchParams.delete('pet_id');
                        url.searchParams.delete('pet_name');
                        url.searchParams.delete('confirm_adopter');
                        window.history.replaceState({}, '', url.pathname);
                      }
                    }}
                    className="w-full bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold py-3.5 px-4 rounded-2xl transition-all shadow-md text-sm border-none cursor-pointer"
                  >
                    Back to Adoption Listings
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Direct Partner Review Modal */}
      {activeReviewShelter && (
        <PartnerReviewModal
          isOpen={!!activeReviewShelter}
          onClose={() => setActiveReviewShelter(null)}
          partnerId={activeReviewShelter.id}
          partnerName={activeReviewShelter.name}
          partnerType="shelter"
          currentUserEmail={typeof window !== 'undefined' ? getSignedInUserEmail() : ''}
          onSuccess={() => {
            const userEmail = (typeof window !== 'undefined' ? getSignedInUserEmail() : '').toLowerCase().trim();
            if (userEmail && typeof window !== 'undefined') {
              localStorage.setItem(`lumo_adoption_reviewed_${activeReviewShelter.id}_${userEmail}`, 'true');
            }
            setActiveReviewShelter(null);
          }}
        />
      )}

      {/* Mobile Floating Action Buttons (Side-by-Side Matched Pair) */}
      <MobileFloatingAction bottomOffset="92px">
        <div className="flex items-center gap-2">
          <ScrollToTopButton inline storageKey="lumo_adoption_search_state" />
          <button
            type="button"
            onClick={() => {
              const filterArea = document.getElementById('adoption-filters') || document.querySelector('input[placeholder*="Search by city"], input[placeholder*="city"]');
              if (filterArea) {
                (filterArea as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
                const input = filterArea.tagName === 'INPUT' ? filterArea : filterArea.querySelector('input');
                if (input) (input as HTMLInputElement).focus();
              } else {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
            className="pressable flex items-center gap-2 bg-[#DE6B7C] hover:bg-[#C95566] text-white font-bold text-xs py-3 px-4 rounded-full shadow-xl border border-white/30 active:scale-95 transition-transform select-none cursor-pointer"
            aria-label="Filter Adoption Pets"
          >
            <Filter className="w-4 h-4 text-white" />
            <span>Filter Pets</span>
          </button>
        </div>
      </MobileFloatingAction>

      {/* Desktop Floating Scroll to Top Button */}
      <ScrollToTopButton storageKey="lumo_adoption_search_state" />
    </div>
  );
}

export default function AdoptionPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-xs text-[#8B5E3C] font-bold">Loading Adoption Portal…</div>}>
      <AdoptionContent />
    </Suspense>
  );
}
