'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Footprints, PawPrint, UserPlus } from 'lucide-react';
import UnifiedPetMap, { type ActiveLayerFilter } from '@/components/UnifiedPetMap';
import type { PhotoSearchMode } from '@/components/HomePhotoSearchModal';

interface MobileHomeMapSectionProps {
  isSignedIn: boolean;
}

function MobileHomeLayerSync({
  onLayerChange,
  onPhotoParam,
}: {
  onLayerChange: (layer: ActiveLayerFilter) => void;
  onPhotoParam: (open: boolean, mode: PhotoSearchMode) => void;
}) {
  const searchParams = useSearchParams();
  const rawLayer = (searchParams.get('layer') || '').toLowerCase();
  const rawPhoto = (searchParams.get('photo') || '').toLowerCase();

  useEffect(() => {
    const resolved: ActiveLayerFilter =
      rawLayer === 'lost' || rawLayer === 'adopt' || rawLayer === 'sitter' ? rawLayer : 'all';
    onLayerChange(resolved);
  }, [rawLayer, onLayerChange]);

  useEffect(() => {
    const open = rawPhoto === '1' || rawPhoto === 'true' || rawPhoto === 'lost' || rawPhoto === 'adopt';
    const mode: PhotoSearchMode = rawPhoto === 'adopt' ? 'adopt' : 'lost';
    onPhotoParam(open, mode);
  }, [rawPhoto, onPhotoParam]);

  return null;
}

export default function MobileHomeMapSection({ isSignedIn }: MobileHomeMapSectionProps) {
  const [urlLayer, setUrlLayer] = useState<ActiveLayerFilter>('all');
  const [urlPhotoOpen, setUrlPhotoOpen] = useState(false);
  const [urlPhotoMode, setUrlPhotoMode] = useState<PhotoSearchMode>('lost');
  const [isKnownSitter, setIsKnownSitter] = useState(false);

  useEffect(() => {
    const syncSitterFlag = () => {
      if (typeof window === 'undefined') return;
      const hasSignedInEmail = Boolean(
        isSignedIn || localStorage.getItem('lumo_pro_email') || localStorage.getItem('lumo_sitter_email')
      );
      const hasSitter = Boolean(hasSignedInEmail && localStorage.getItem('lumo_sitter_id'));
      setIsKnownSitter(hasSitter);
    };
    syncSitterFlag();
    window.addEventListener('lumo-auth-changed', syncSitterFlag);
    window.addEventListener('lumo-pro-update', syncSitterFlag);
    window.addEventListener('storage', syncSitterFlag);
    return () => {
      window.removeEventListener('lumo-auth-changed', syncSitterFlag);
      window.removeEventListener('lumo-pro-update', syncSitterFlag);
      window.removeEventListener('storage', syncSitterFlag);
    };
  }, [isSignedIn]);
  const actionButtons = (
    <div
      className="flex flex-col gap-1.5 w-full"
      data-testid="mobile-home-action-buttons"
    >
      <Link
        href="/lost-pets/post"
        data-testid="mobile-home-report-lost-btn"
        className="w-full h-9 bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-xs sm:text-sm px-4 rounded-full shadow-[0_6px_16px_-4px_rgba(220,38,38,0.32)] transition-colors inline-flex items-center justify-center gap-2 no-underline"
      >
        <Footprints className="w-4 h-4 shrink-0" />
        <span>Report Lost/Found</span>
      </Link>

      <div className="grid grid-cols-2 gap-2 w-full">
        <Link
          href="/petsitting?tab=sitter"
          data-testid="mobile-home-become-sitter-btn"
          className="w-full h-9 bg-white hover:bg-[#FAF3EC] text-[#3C2415] border border-[#DFC9B4] font-bold text-xs sm:text-sm px-3 rounded-full shadow-[0_2px_8px_-2px_rgba(60,36,21,0.06)] transition-colors inline-flex items-center justify-center gap-1.5 no-underline"
        >
          <PawPrint className="w-3.5 h-3.5 text-[#C4622A] shrink-0" />
          <span className="truncate">{isKnownSitter ? 'Sitter Dashboard' : 'Become a Sitter'}</span>
        </Link>

        {isSignedIn ? (
          <Link
            href="/account"
            data-testid="mobile-home-join-free-btn"
            className="w-full h-9 bg-white hover:bg-[#FAF3EC] text-[#3C2415] border border-[#DFC9B4] font-bold text-xs sm:text-sm px-3 rounded-full shadow-[0_2px_8px_-2px_rgba(60,36,21,0.06)] transition-colors inline-flex items-center justify-center gap-1.5 no-underline"
          >
            <UserPlus className="w-3.5 h-3.5 text-[#8B5E3C] shrink-0" />
            <span className="truncate">My Account</span>
          </Link>
        ) : (
          <button
            type="button"
            data-testid="mobile-home-join-free-btn"
            onClick={() => window.dispatchEvent(new Event('lumo-open-signin'))}
            className="w-full h-9 bg-white hover:bg-[#FAF3EC] text-[#3C2415] border border-[#DFC9B4] font-bold text-xs sm:text-sm px-3 rounded-full shadow-[0_2px_8px_-2px_rgba(60,36,21,0.06)] transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5 text-[#8B5E3C] shrink-0" />
            <span className="truncate">Join Free</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <main
      data-testid="mobile-home-map-section"
      className="lg:hidden w-full min-h-[calc(100dvh-72px)] bg-[#FDFAF7] px-3.5 pt-2 pb-[112px] overflow-x-hidden"
    >
      <Suspense fallback={null}>
        <MobileHomeLayerSync
          onLayerChange={setUrlLayer}
          onPhotoParam={(open, mode) => {
            setUrlPhotoOpen(open);
            setUrlPhotoMode(mode);
          }}
        />
      </Suspense>
      <div className="max-w-[540px] mx-auto space-y-2">
        {/* Compact Hero Header */}
        <div className="space-y-0.5">
          <h1
            className="font-display-serif text-brand-espresso font-bold leading-[1.08] tracking-[-0.02em] text-[22px] sm:text-[26px]"
            style={{ textWrap: 'balance' }}
          >
            Every pet need in your city, on one map.
          </h1>
          <p className="text-[11px] sm:text-xs text-[#6B5646] leading-snug">
            Lost pets, shelter adoptions, and ID-checked sitters nearby.
          </p>
        </div>

        {/* Search, compact CTAs, Layer Pills, Map, Scan quick-link, Filters & List */}
        <UnifiedPetMap layout="mobile" initialLayer={urlLayer} initialPhotoOpen={urlPhotoOpen} initialPhotoMode={urlPhotoMode} mobileActions={actionButtons} />

        <div className="pt-2 pb-2 text-center">
          <Link
            href="/lost-pets/support"
            data-testid="mobile-home-support-mission-link"
            className="text-xs font-medium text-[#6B5646] hover:text-[#8B5E3C] hover:underline no-underline"
          >
            Support Our Mission →
          </Link>
        </div>
      </div>
    </main>
  );
}
