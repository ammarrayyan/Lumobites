'use client';

import React from 'react';
import Link from 'next/link';
import { Footprints, PawPrint, UserPlus } from 'lucide-react';
import UnifiedPetMap from '@/components/UnifiedPetMap';

interface MobileHomeMapSectionProps {
  isSignedIn: boolean;
}

export default function MobileHomeMapSection({ isSignedIn }: MobileHomeMapSectionProps) {
  const actionButtons = (
    <div
      className="flex flex-col gap-2 w-full"
      data-testid="mobile-home-action-buttons"
    >
      <Link
        href="/lost-pets/post"
        data-testid="mobile-home-report-lost-btn"
        className="w-full h-[40px] bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-xs sm:text-sm px-4 rounded-full shadow-[0_6px_16px_-4px_rgba(60,36,21,0.28)] transition-colors inline-flex items-center justify-center gap-2 no-underline"
      >
        <Footprints className="w-4 h-4 shrink-0" />
        <span>Report Lost Pet — Free</span>
      </Link>

      <div className="grid grid-cols-2 gap-2 w-full">
        <Link
          href="/petsitting?tab=sitter"
          data-testid="mobile-home-become-sitter-btn"
          className="w-full h-[40px] bg-white hover:bg-[#FAF3EC] text-[#3C2415] border border-[#DFC9B4] font-bold text-xs sm:text-sm px-3 rounded-full shadow-[0_2px_8px_-2px_rgba(60,36,21,0.06)] transition-colors inline-flex items-center justify-center gap-1.5 no-underline"
        >
          <PawPrint className="w-3.5 h-3.5 text-[#C4622A] shrink-0" />
          <span className="truncate">Become a Sitter</span>
        </Link>

        {isSignedIn ? (
          <Link
            href="/account"
            data-testid="mobile-home-join-free-btn"
            className="w-full h-[40px] bg-white hover:bg-[#FAF3EC] text-[#3C2415] border border-[#DFC9B4] font-bold text-xs sm:text-sm px-3 rounded-full shadow-[0_2px_8px_-2px_rgba(60,36,21,0.06)] transition-colors inline-flex items-center justify-center gap-1.5 no-underline"
          >
            <UserPlus className="w-3.5 h-3.5 text-[#8B5E3C] shrink-0" />
            <span className="truncate">My Account</span>
          </Link>
        ) : (
          <button
            type="button"
            data-testid="mobile-home-join-free-btn"
            onClick={() => window.dispatchEvent(new Event('lumo-open-signin'))}
            className="w-full h-[40px] bg-white hover:bg-[#FAF3EC] text-[#3C2415] border border-[#DFC9B4] font-bold text-xs sm:text-sm px-3 rounded-full shadow-[0_2px_8px_-2px_rgba(60,36,21,0.06)] transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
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
      className="lg:hidden w-full min-h-[calc(100dvh-72px)] bg-[#FDFAF7] px-4 pt-3 pb-[112px] overflow-x-hidden"
    >
      <div className="max-w-[540px] mx-auto space-y-2.5">
        {/* Compact Hero Header */}
        <div className="space-y-1">
          <h1
            className="font-display-serif text-brand-espresso font-bold leading-[1.08] tracking-[-0.02em] text-[24px] sm:text-[28px]"
            style={{ textWrap: 'balance' }}
          >
            Every pet need in your city, on one map.
          </h1>
          <p className="text-xs sm:text-sm text-[#6B5646] leading-snug">
            Lost &amp; found pets, adoptable shelter animals, and ID-checked local sitters within up to 100 miles.
          </p>
        </div>

        {/* Search, compact CTAs, Map, Layer Pills, Scan quick-link, Filters & List */}
        <UnifiedPetMap layout="mobile" mobileActions={actionButtons} />
      </div>
    </main>
  );
}
