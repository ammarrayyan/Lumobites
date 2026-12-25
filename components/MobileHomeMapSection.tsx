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
      className="flex flex-col gap-2.5 w-full"
      data-testid="mobile-home-action-buttons"
    >
      <Link
        href="/lost-pets/post"
        data-testid="mobile-home-report-lost-btn"
        className="w-full h-11 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-sm px-5 rounded-full shadow-[0_6px_16px_-4px_rgba(60,36,21,0.28)] transition-colors inline-flex items-center justify-center gap-2 no-underline"
      >
        <Footprints className="w-4 h-4 shrink-0" />
        <span>Report Lost Pet — Free</span>
      </Link>

      <Link
        href="/petsitting?tab=sitter"
        data-testid="mobile-home-become-sitter-btn"
        className="w-full h-11 bg-white hover:bg-[#FAF3EC] text-[#3C2415] border border-[#DFC9B4] font-bold text-sm px-5 rounded-full shadow-[0_2px_8px_-2px_rgba(60,36,21,0.06)] transition-colors inline-flex items-center justify-center gap-2 no-underline"
      >
        <PawPrint className="w-4 h-4 text-[#C4622A] shrink-0" />
        <span>Become a Sitter</span>
      </Link>

      {isSignedIn ? (
        <Link
          href="/account"
          data-testid="mobile-home-join-free-btn"
          className="w-full h-11 bg-white hover:bg-[#FAF3EC] text-[#3C2415] border border-[#DFC9B4] font-bold text-sm px-5 rounded-full shadow-[0_2px_8px_-2px_rgba(60,36,21,0.06)] transition-colors inline-flex items-center justify-center gap-2 no-underline"
        >
          <UserPlus className="w-4 h-4 text-[#8B5E3C] shrink-0" />
          <span>My Account</span>
        </Link>
      ) : (
        <button
          type="button"
          data-testid="mobile-home-join-free-btn"
          onClick={() => window.dispatchEvent(new Event('lumo-open-signin'))}
          className="w-full h-11 bg-white hover:bg-[#FAF3EC] text-[#3C2415] border border-[#DFC9B4] font-bold text-sm px-5 rounded-full shadow-[0_2px_8px_-2px_rgba(60,36,21,0.06)] transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <UserPlus className="w-4 h-4 text-[#8B5E3C] shrink-0" />
          <span>Join Free</span>
        </button>
      )}
    </div>
  );

  return (
    <main
      data-testid="mobile-home-map-section"
      className="lg:hidden w-full min-h-[calc(100dvh-72px)] bg-[#FDFAF7] px-4 pt-5 pb-[112px] overflow-x-hidden"
    >
      <div className="max-w-[540px] mx-auto space-y-4">
        {/* Compact Hero Header */}
        <div className="space-y-2">
          <h1 className="font-display-serif text-brand-espresso font-bold leading-[1.1] tracking-[-0.02em] text-[28px] sm:text-[32px]">
            Every pet need in your city, on one map.
          </h1>
          <p className="text-sm text-[#6B5646] leading-relaxed">
            Lost &amp; found pets, adoptable shelter animals, and ID-checked local sitters within up to 100 miles.
          </p>
        </div>

        {/* Search, 3 stacked CTAs, Map, Layer Pills, Filters, and Synced Results List */}
        <UnifiedPetMap layout="mobile" mobileActions={actionButtons} />
      </div>
    </main>
  );
}
