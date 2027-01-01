'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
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
  onLifestyleParam,
}: {
  onLayerChange: (layer: ActiveLayerFilter) => void;
  onPhotoParam: (open: boolean, mode: PhotoSearchMode) => void;
  onLifestyleParam: (open: boolean) => void;
}) {
  const searchParams = useSearchParams();
  const rawLayer = (searchParams.get('layer') || '').toLowerCase();
  const rawPhoto = (searchParams.get('photo') || '').toLowerCase();
  const rawLifestyle = (searchParams.get('lifestyle') || '').toLowerCase();

  useEffect(() => {
    const resolved: ActiveLayerFilter =
      rawLayer === 'lost' || rawLayer === 'adopt' || rawLayer === 'sitter' || rawLayer === 'event' ? rawLayer : 'all';
    onLayerChange(resolved);
  }, [rawLayer, onLayerChange]);

  useEffect(() => {
    const open = rawPhoto === '1' || rawPhoto === 'true' || rawPhoto === 'lost' || rawPhoto === 'adopt';
    const mode: PhotoSearchMode = rawPhoto === 'adopt' ? 'adopt' : 'lost';
    onPhotoParam(open, mode);
  }, [rawPhoto, onPhotoParam]);

  useEffect(() => {
    onLifestyleParam(rawLifestyle === '1' || rawLifestyle === 'true');
  }, [rawLifestyle, onLifestyleParam]);

  return null;
}

export default function MobileHomeMapSection({ isSignedIn }: MobileHomeMapSectionProps) {
  const [urlLayer, setUrlLayer] = useState<ActiveLayerFilter>('all');
  const [urlPhotoOpen, setUrlPhotoOpen] = useState(false);
  const [urlPhotoMode, setUrlPhotoMode] = useState<PhotoSearchMode>('lost');
  const [urlLifestyleOpen, setUrlLifestyleOpen] = useState(false);
  const [isKnownSitter, setIsKnownSitter] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
  }, []);

  // Map-first home: the map covers the whole phone, so the page itself must not scroll.
  useEffect(() => {
    document.body.classList.add('lumo-home-map-fixed');
    return () => document.body.classList.remove('lumo-home-map-fixed');
  }, []);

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
  const floatingCta = (
    <Link
      href="/lost-pets/post"
      data-testid="mobile-home-report-lost-btn"
      className="h-11 bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-sm px-5 rounded-full shadow-[0_8px_24px_-6px_rgba(220,38,38,0.5)] transition-colors inline-flex items-center justify-center gap-2 no-underline"
    >
      <Footprints className="w-4 h-4 shrink-0" />
      <span>Report Lost/Found</span>
    </Link>
  );

  const actionButtons = (
    <div
      className="flex flex-col gap-1.5 w-full"
      data-testid="mobile-home-action-buttons"
    >
      {!isSignedIn && (
        <div className="grid grid-cols-2 gap-2 w-full">
          <Link
            href="/petsitting?tab=sitter"
            data-testid="mobile-home-become-sitter-btn"
            className="w-full h-9 bg-white hover:bg-[#FAF3EC] text-[#3C2415] border border-[#DFC9B4] font-bold text-xs sm:text-sm px-3 rounded-full shadow-[0_2px_8px_-2px_rgba(60,36,21,0.06)] transition-colors inline-flex items-center justify-center gap-1.5 no-underline"
          >
            <PawPrint className="w-3.5 h-3.5 text-[#C4622A] shrink-0" />
            <span className="truncate">{isKnownSitter ? 'Sitter Dashboard' : 'Become a Sitter'}</span>
          </Link>

          <button
            type="button"
            data-testid="mobile-home-join-free-btn"
            onClick={() => window.dispatchEvent(new Event('lumo-open-signin'))}
            className="w-full h-9 bg-white hover:bg-[#FAF3EC] text-[#3C2415] border border-[#DFC9B4] font-bold text-xs sm:text-sm px-3 rounded-full shadow-[0_2px_8px_-2px_rgba(60,36,21,0.06)] transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5 text-[#8B5E3C] shrink-0" />
            <span className="truncate">Join Free</span>
          </button>
        </div>
      )}
    </div>
  );

  // Portal to <body> so the full-screen map is pinned to the real screen edges,
  // whatever wrapper the page puts around it.
  if (!mounted) return null;
  return createPortal(
    <main
      data-testid="mobile-home-map-section"
      className="lg:hidden fixed inset-0 z-10 bg-[#FDFAF7] overflow-hidden"
    >
      <Suspense fallback={null}>
        <MobileHomeLayerSync
          onLayerChange={setUrlLayer}
          onPhotoParam={(open, mode) => {
            setUrlPhotoOpen(open);
            setUrlPhotoMode(mode);
          }}
          onLifestyleParam={setUrlLifestyleOpen}
        />
      </Suspense>
      <div className="w-full h-full">
        {/* Map-first: the headline stays for screen readers/SEO but no longer pushes the map down */}
        <h1 className="sr-only">Every pet need, in your city, on one map. Lost pets, adoptions and ID-checked sitters nearby.</h1>

        {/* Search, compact CTAs, Layer Pills, Map, Scan quick-link, Filters & List */}
        <UnifiedPetMap
          layout="mobile"
          initialLayer={urlLayer}
          initialPhotoOpen={urlPhotoOpen}
          initialPhotoMode={urlPhotoMode}
          initialLifestyleOpen={urlLifestyleOpen}
          mobileActions={actionButtons}
          mobileFloatingCta={floatingCta}
          mobileSheetFooter={
            <div className="pt-2 pb-2 text-center">
              <Link
                href="/lost-pets/support"
                data-testid="mobile-home-support-mission-link"
                className="text-xs font-medium text-[#6B5646] hover:text-[#8B5E3C] hover:underline no-underline"
              >
                Support Our Mission →
              </Link>
            </div>
          }
        />
      </div>
    </main>,
    document.body
  );
}
