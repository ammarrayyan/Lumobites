'use client';

import React from 'react';
import Link from 'next/link';
import { Scan, Sparkles, MessageSquare, ShoppingBag, Crown, Footprints, UserPlus } from 'lucide-react';
import UnifiedPetMap from '@/components/UnifiedPetMap';

interface DesktopHomeMapSectionProps {
  isSignedIn: boolean;
}

const MORE_ITEMS = [
  { href: '/scan', label: 'Food Scan', icon: Scan },
  { href: '/twin', label: 'Pet Twin', icon: Sparkles },
  { href: '/city-board', label: 'Community', icon: MessageSquare },
  { href: '/supplies', label: 'Supplies', icon: ShoppingBag },
  { href: '/account?tab=subscription', label: 'Membership', icon: Crown },
] as const;

export default function DesktopHomeMapSection({ isSignedIn }: DesktopHomeMapSectionProps) {
  return (
    <section
      id="home-map"
      data-testid="desktop-home-map-section"
      className="w-full bg-[#F7F3EE] pt-6 pb-8 px-8 lg:px-12"
    >
      <div className="max-w-[1240px] mx-auto space-y-6">
        {/* Hero Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="font-[800] leading-[1.12] tracking-[-0.025em] text-3xl lg:text-4xl xl:text-[42px] text-[#191919]">
              Every pet need in your city, on one map.
            </h1>
            <p className="text-sm lg:text-base text-[#6E6158] mt-2">
              Lost &amp; found pets, adoptable shelter animals, and ID-checked local sitters within up to 100 miles.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <Link
              href="/lost-pets/post"
              data-testid="desktop-home-report-lost-btn"
              className="bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-sm px-5 py-3 rounded-2xl shadow-xs transition-colors inline-flex items-center gap-2 no-underline"
            >
              <Footprints className="w-4 h-4" />
              <span>Report Lost Pet — Free</span>
            </Link>

            {isSignedIn ? (
              <Link
                href="/account"
                data-testid="desktop-home-join-free-btn"
                className="bg-white hover:bg-[#FAF5EE] text-[#2B231D] border border-[#DFC9B4] font-bold text-sm px-5 py-3 rounded-2xl shadow-xs transition-colors inline-flex items-center gap-2 no-underline"
              >
                <UserPlus className="w-4 h-4 text-[#8B5E3C]" />
                <span>My Account</span>
              </Link>
            ) : (
              <button
                type="button"
                data-testid="desktop-home-join-free-btn"
                onClick={() => window.dispatchEvent(new Event('lumo-open-signin'))}
                className="bg-white hover:bg-[#FAF5EE] text-[#2B231D] border border-[#DFC9B4] font-bold text-sm px-5 py-3 rounded-2xl shadow-xs transition-colors inline-flex items-center gap-2 cursor-pointer"
              >
                <UserPlus className="w-4 h-4 text-[#8B5E3C]" />
                <span>Join Free</span>
              </button>
            )}
          </div>
        </div>

        {/* 3-Layer Unified Map & Synced List */}
        <UnifiedPetMap />

        {/* Compact "More" Row (Food Scan, Pet Twin, Community, Supplies, Membership) */}
        <div
          className="bg-white border border-[#E8DDD4] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          data-testid="desktop-home-more-row"
        >
          <span className="text-xs font-extrabold uppercase tracking-wider text-[#8B7E7D]">
            More
          </span>
          <div className="flex flex-wrap items-center gap-2 lg:gap-4">
            {MORE_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2B231D] hover:text-[#8B5E3C] bg-[#FAF6F4] hover:bg-[#F3EADF] border border-[#E8DDD4] px-3.5 py-2 rounded-xl transition-colors no-underline"
                >
                  <Icon className="w-3.5 h-3.5 text-[#8B5E3C]" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
