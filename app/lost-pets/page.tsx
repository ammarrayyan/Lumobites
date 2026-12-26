'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Megaphone, MapPin, Search, MessageSquare, PawPrint, Heart, ArrowRight } from 'lucide-react';
import MobileFloatingAction from '@/components/MobileFloatingAction';
import ScrollToTopButton from '@/components/ScrollToTopButton';
import CityBoardSection from '@/components/CityBoardSection';

function LostPetsFeedContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isReportAction = searchParams.get('action') === 'report';
  const [showDonationSuccessToast, setShowDonationSuccessToast] = useState(
    () => searchParams.get('donation') === 'success'
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');

    if (tabParam === 'board') {
      router.replace('/?layer=lost');
      return;
    }
    if (tabParam === 'ai' || tabParam === 'ai-search' || tabParam === 'search') {
      router.replace('/?photo=1');
      return;
    }

    if (params.get('donation') === 'success') {
      const url = new URL(window.location.href);
      url.searchParams.delete('donation');
      window.history.replaceState({}, '', url.toString());
    }
  }, [router]);

  return (
    <div className="min-h-screen bg-[#F7F3EE] font-sans flex flex-col relative">
      <div className="flex-1 flex flex-col w-full relative pt-2 md:pt-20">
        <main className="max-w-7xl mx-auto px-4 md:px-8 lg:px-12 py-8 md:py-12 pb-28 lg:pb-12 w-full">
          {showDonationSuccessToast && (
            <div className="bg-amber-50 border border-amber-200 text-amber-900 p-4 sm:p-5 rounded-2xl mb-6 flex items-center justify-between gap-3.5 shadow-xs animate-fade-in">
              <div className="flex items-center gap-3">
                <span className="text-2xl">💖</span>
                <p className="text-xs sm:text-sm font-bold text-amber-950">
                  Thank you so much for supporting Lumo Bites! Your contribution keeps lost pet reunions 100% free for everyone.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDonationSuccessToast(false)}
                className="text-xs font-bold text-amber-800 hover:text-amber-950 px-2 py-1 rounded-lg hover:bg-amber-100 transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          {/* Page Header — Report Lost/Found Pet CTA is first and most prominent */}
          <div className="flex flex-col md:flex-row justify-between items-center mb-4 md:mb-8 gap-4 md:gap-6">
            <div className="text-center md:text-left">
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-[#2B231D] tracking-tight mb-2">
                Community Pet Board
              </h1>
              <p className="text-sm sm:text-base font-normal text-[#2B231D] leading-relaxed">
                Help reunite lost pets with their families in your neighborhood.
              </p>
            </div>
            <div className="flex items-center gap-2.5 flex-wrap justify-center sm:justify-end">
              <Link
                href="/lost-pets/post"
                data-testid="lost-pets-report-cta"
                className="bg-[#E05A47] hover:bg-[#C94735] text-white font-bold py-3 px-6 md:py-3.5 md:px-8 text-sm md:text-base rounded-xl transition-all transform hover:scale-[1.02] shadow-md hover:shadow-lg flex items-center gap-2 flex-shrink-0"
              >
                <PawPrint className="w-4 h-4" />
                <span>Report Lost/Found Pet</span>
              </Link>
              <Link
                href="/?layer=lost"
                data-testid="lost-pets-browse-map-btn"
                className="bg-white hover:bg-[#FAF6F4] text-[#8B5E3C] hover:text-[#7A5234] border border-[#E8DDD4] font-bold py-2.5 px-4 md:py-3.5 md:px-5 text-xs md:text-sm rounded-xl transition-all shadow-2xs hover:shadow-xs flex items-center gap-1.5"
              >
                <MapPin className="w-4 h-4 text-[#DC2626]" />
                <span>Browse on Map</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <Link
                href="/lost-pets/support"
                className="bg-white hover:bg-[#FAF6F4] text-[#8B5E3C] hover:text-[#7A5234] border border-[#E8DDD4] font-bold py-2.5 px-4 md:py-3.5 md:px-5 text-xs md:text-sm rounded-xl transition-all shadow-2xs hover:shadow-xs flex items-center gap-1.5"
              >
                <Heart className="w-4 h-4 fill-amber-500 text-amber-500" />
                <span>Support Our Mission</span>
              </Link>
            </div>
          </div>

          {isReportAction && (
            <div
              data-testid="lost-pets-top-report-flow"
              className="mb-6 bg-[#FEF2F2] border border-[#FECACA] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-xs animate-fade-in"
            >
              <div className="flex items-start gap-3 text-center sm:text-left">
                <div className="w-10 h-10 rounded-full bg-[#DC2626]/10 text-[#DC2626] flex items-center justify-center shrink-0 mx-auto sm:mx-0">
                  <Megaphone className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm sm:text-base font-black text-[#7F1D1D]">
                    Report a Lost or Found Pet — 100% Free
                  </h2>
                  <p className="text-xs text-[#991B1B] mt-0.5">
                    Post a photo, neighborhood area, and contact details so nearby neighbors can help bring them home.
                  </p>
                </div>
              </div>
              <Link
                href="/lost-pets/post"
                className="bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold py-2.5 px-5 rounded-full text-xs sm:text-sm transition-colors shadow-sm shrink-0 no-underline flex items-center gap-2"
              >
                <span>Start Free Report</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          )}

          {/* Tab Switcher — Community is default; board browsing lives exclusively on homepage /?layer=lost */}
          <div className="flex justify-center mb-6 border-b border-[#E8DDD4] pb-2 w-full">
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                data-testid="lost-pets-tab-community"
                aria-pressed="true"
                className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors bg-[#8B5E3C] text-white shadow-sm"
              >
                <MessageSquare className="w-4 h-4" />
                <span>Community</span>
              </button>
              <Link
                href="/?photo=1"
                className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors bg-[#FAF6F4] text-[#4A3E3D] hover:bg-[#E8DDD4] no-underline"
              >
                <Search className="w-4 h-4" />
                <span>AI Photo Search</span>
              </Link>
            </div>
          </div>

          <div data-testid="lost-pets-community-panel">
            <CityBoardSection embeddedInLostPets />
          </div>

          {/* Community Support Note */}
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

          {/* Mobile Floating Action Buttons */}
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

          <ScrollToTopButton storageKey="lumo_lost_pets_search_state" />
        </main>
      </div>
    </div>
  );
}

export default function LostPetsFeed() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-xs font-bold text-[#8B5E3C]">
          Loading Community Pet Board…
        </div>
      }
    >
      <LostPetsFeedContent />
    </Suspense>
  );
}
