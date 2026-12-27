'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import { Scan, ShoppingBag, Crown, Footprints, UserPlus, PawPrint } from 'lucide-react';
import UnifiedPetMap, { type ActiveLayerFilter } from '@/components/UnifiedPetMap';
import type { PhotoSearchMode } from '@/components/HomePhotoSearchModal';

interface DesktopHomeMapSectionProps {
  isSignedIn: boolean;
}

function DesktopHomeLayerSync({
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
    if (resolved !== 'all' && typeof document !== 'undefined') {
      const el = document.getElementById('home-map');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [rawLayer, onLayerChange]);

  useEffect(() => {
    const open = rawPhoto === '1' || rawPhoto === 'true' || rawPhoto === 'lost' || rawPhoto === 'adopt';
    const mode: PhotoSearchMode = rawPhoto === 'adopt' ? 'adopt' : 'lost';
    onPhotoParam(open, mode);
  }, [rawPhoto, onPhotoParam]);

  return null;
}

const MORE_ITEMS = [
  { href: '/scan', label: 'Food Scan', icon: Scan },
  { href: '/supplies', label: 'Supplies', icon: ShoppingBag },
  { href: '/account?tab=subscription', label: 'Membership', icon: Crown },
] as const;

export default function DesktopHomeMapSection({ isSignedIn }: DesktopHomeMapSectionProps) {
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

  return (
    <section
      id="home-map"
      data-testid="desktop-home-map-section"
      className="w-full bg-[#FDFAF7] pt-7 pb-14 px-8 lg:px-12"
    >
      <Suspense fallback={null}>
        <DesktopHomeLayerSync
          onLayerChange={setUrlLayer}
          onPhotoParam={(open, mode) => {
            setUrlPhotoOpen(open);
            setUrlPhotoMode(mode);
          }}
        />
      </Suspense>
      <div className="max-w-[1240px] mx-auto space-y-6">
        {/* Two-Column Compact Hero */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_minmax(340px,0.75fr)] items-center gap-8">
          <div className="flex flex-col gap-5">
            <div className="space-y-2.5">
              <h1
                className="font-display-serif text-brand-espresso font-bold leading-[1.08] tracking-[-0.02em] text-[36px] lg:text-[44px] xl:text-[48px]"
                style={{ textWrap: 'balance' }}
              >
                Every pet need in your city, on one map.
              </h1>
              <p className="text-base lg:text-[17px] text-[#6B5646] leading-relaxed max-w-xl">
                Lost &amp; found pets, adoptable shelter animals, and ID-checked local sitters within up to 100 miles.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/lost-pets/post"
                data-testid="desktop-home-report-lost-btn"
                className="h-11 bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-sm px-5 rounded-full shadow-[0_6px_16px_-4px_rgba(220,38,38,0.32)] transition-all inline-flex items-center gap-2 no-underline"
              >
                <Footprints className="w-4 h-4" />
                <span>Report Lost/Found</span>
              </Link>

              <Link
                href="/petsitting?tab=sitter"
                data-testid="desktop-home-become-sitter-btn"
                className="h-11 bg-white hover:bg-[#FAF3EC] text-[#3C2415] border border-[#DFC9B4] hover:border-[#C4622A] font-bold text-sm px-5 rounded-full shadow-[0_2px_8px_-2px_rgba(60,36,21,0.06)] transition-all inline-flex items-center gap-2 no-underline"
              >
                <PawPrint className="w-4 h-4 text-[#C4622A]" />
                <span>{isKnownSitter ? 'Sitter Dashboard' : 'Become a Sitter'}</span>
              </Link>

              {isSignedIn ? (
                <Link
                  href="/account"
                  data-testid="desktop-home-join-free-btn"
                  className="h-11 bg-white hover:bg-[#FAF3EC] text-[#3C2415] border border-[#DFC9B4] hover:border-[#8B5E3C] font-bold text-sm px-5 rounded-full shadow-[0_2px_8px_-2px_rgba(60,36,21,0.06)] transition-all inline-flex items-center gap-2 no-underline"
                >
                  <UserPlus className="w-4 h-4 text-[#8B5E3C]" />
                  <span>My Account</span>
                </Link>
              ) : (
                <button
                  type="button"
                  data-testid="desktop-home-join-free-btn"
                  onClick={() => window.dispatchEvent(new Event('lumo-open-signin'))}
                  className="h-11 bg-white hover:bg-[#FAF3EC] text-[#3C2415] border border-[#DFC9B4] hover:border-[#8B5E3C] font-bold text-sm px-5 rounded-full shadow-[0_2px_8px_-2px_rgba(60,36,21,0.06)] transition-all inline-flex items-center gap-2 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4 text-[#8B5E3C]" />
                  <span>Join Free</span>
                </button>
              )}
            </div>
          </div>

          {/* Right Column: Compact Pet Group Illustration with Soft Radial Glow */}
          <div
            data-testid="desktop-home-hero-pets"
            className="relative w-full max-w-[440px] aspect-[900/380] max-h-[195px] mx-auto lg:ml-auto flex items-end justify-center select-none pointer-events-none"
          >
            <div
              aria-hidden="true"
              className="absolute bottom-3 left-1/2 -translate-x-1/2 w-[88%] h-8 rounded-full"
              style={{
                background: 'radial-gradient(ellipse at center, rgba(139, 90, 43, 0.16) 0%, rgba(139, 90, 43, 0) 72%)',
              }}
            />
            <Image
              src="/pets-group.png"
              alt="Dogs and cats together"
              fill
              priority
              draggable={false}
              unoptimized={true}
              className="object-contain object-bottom z-10 scale-[1.08] origin-bottom"
            />
          </div>
        </div>

        {/* 3-Layer Unified Map & Synced List */}
        <UnifiedPetMap initialLayer={urlLayer} initialPhotoOpen={urlPhotoOpen} initialPhotoMode={urlPhotoMode} />

        {/* Compact "More" Row (Food Scan, Supplies, Membership) */}
        <div
          className="bg-white border border-[#E8DDD4] rounded-[18px] px-5 py-3.5 shadow-[0_4px_20px_-6px_rgba(60,36,21,0.06)] flex flex-wrap items-center justify-between gap-3"
          data-testid="desktop-home-more-row"
        >
          <span className="text-xs font-extrabold uppercase tracking-wider text-[#5E4B3C]">
            More
          </span>
          <div className="flex flex-wrap items-center gap-2.5 lg:gap-3">
            {MORE_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#3C2415] hover:text-[#8B5E3C] bg-[#FDFAF7] hover:bg-[#FAF3EC] border border-[#E8DDD4] hover:border-[#DFC9B4] px-4 py-2 rounded-full transition-colors no-underline"
                >
                  <Icon className="w-3.5 h-3.5 text-[#C4622A]" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </div>

        <div className="flex justify-center pt-1">
          <Link
            href="/lost-pets/support"
            data-testid="home-support-mission-link"
            className="text-xs font-medium text-[#6B5646] hover:text-[#8B5E3C] hover:underline no-underline"
          >
            Support Our Mission →
          </Link>
        </div>
      </div>
    </section>
  );
}
