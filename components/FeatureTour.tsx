'use client';

import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

const STORAGE_KEY = 'lumo_tour_seen_v1';

const STEPS = [
  {
    title: 'Every pet need, on one map',
    body: 'Lost pets, adoptable pets and ID-checked sitters near you, all in one place. Tap a pin to see details.',
  },
  {
    title: 'Report a lost or found pet',
    body: 'Tap the red Report Lost/Found button. Add a photo and where you saw the pet. We show possible matches nearby.',
  },
  {
    title: 'Ask AI or search by photo',
    body: 'Tap the sparkle to describe what you need, like a calm senior cat. Tap the camera to search with a pet photo.',
  },
  {
    title: 'Sitters, shelters and pet food',
    body: 'Use the bar at the bottom: message sitters and shelters, browse Partner Shelters, or scan a pet food label.',
  },
];

export default function FeatureTour() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (pathname !== '/') return;
    if (typeof navigator !== 'undefined' && navigator.webdriver) return; // keep automated tests unblocked
    try {
      if (localStorage.getItem(STORAGE_KEY)) return;
    } catch {
      return;
    }
    const t = window.setTimeout(() => setOpen(true), 900);
    return () => window.clearTimeout(t);
  }, [pathname]);

  const close = () => {
    try {
      localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
    setOpen(false);
  };

  if (!open) return null;
  const last = step === STEPS.length - 1;
  const s = STEPS[step];

  return (
    <div
      className="fixed inset-0 bg-black/45 flex items-end sm:items-center justify-center sm:p-4"
      style={{ zIndex: 10000 }}
      data-testid="feature-tour"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick tour"
        className="w-full sm:max-w-sm bg-[#FBF8F4] rounded-t-[28px] sm:rounded-[28px] p-6 pb-[calc(env(safe-area-inset-bottom,0px)+24px)] animate-sheet-up"
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex gap-1.5" aria-hidden="true">
            {STEPS.map((_, i) => (
              <span
                key={i}
                className="h-1.5 rounded-full transition-all duration-300"
                style={{ width: i === step ? 22 : 6, background: i === step ? '#8B5E3C' : '#DCCFC2' }}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={close}
            data-testid="feature-tour-skip"
            className="text-sm font-semibold text-[#6B5646] bg-transparent border-none cursor-pointer"
          >
            Skip
          </button>
        </div>
        <h2 key={step} className="text-[22px] font-extrabold text-[#24160E] leading-tight mb-2 animate-fade-in">
          {s.title}
        </h2>
        <p key={`b${step}`} className="text-[15px] text-[#6B5646] leading-relaxed mb-6 animate-fade-in">
          {s.body}
        </p>
        <button
          type="button"
          onClick={() => (last ? close() : setStep(step + 1))}
          data-testid="feature-tour-next"
          className="w-full h-12 rounded-full bg-[#8B5E3C] text-white font-bold text-base cursor-pointer border-none"
        >
          {last ? 'Get started' : 'Next'}
        </button>
      </div>
    </div>
  );
}
