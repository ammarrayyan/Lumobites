'use client';

import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, MessageCircle, PawPrint } from 'lucide-react';
import type { UnifiedMapListing } from '@/app/api/map/listings/route';

interface Props {
  item: UnifiedMapListing;
  onClose: () => void;
  onMessage: (item: UnifiedMapListing) => void;
}

// Full pet details (all photos, uncropped) shown before someone starts a chat.
export default function PetDetailsSheet({ item, onClose, onMessage }: Props) {
  const photos = (item.photoUrls && item.photoUrls.length > 0 ? item.photoUrls : item.photo ? [item.photo] : []).filter(Boolean);
  const [index, setIndex] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);

  const facts: Array<[string, string]> = [
    ['Species', item.species ? item.species.charAt(0).toUpperCase() + item.species.slice(1) : ''],
    ['Breed', item.breed || ''],
    ['Age', item.age || ''],
    ['Sex', item.sex || ''],
    ['Size', item.size || ''],
    ['Location', item.city || ''],
  ].filter(([, v]) => v) as Array<[string, string]>;

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      data-testid="pet-details-sheet"
      className="fixed inset-0 z-[2147483000] flex items-end sm:items-center justify-center bg-black/50"
      onClick={onClose}
    >
      <div
        className="relative w-full sm:max-w-md max-h-[92vh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="absolute top-3 right-3 z-10 w-11 h-11 rounded-full bg-white/95 border border-[#E8DDD4] shadow-md flex items-center justify-center cursor-pointer"
        >
          <X className="w-5 h-5 text-[#24160E]" />
        </button>

        {photos.length > 0 ? (
          <div className="relative bg-[#FAF3EC]">
            <div
              ref={scroller}
              className="flex overflow-x-auto snap-x snap-mandatory"
              style={{ scrollbarWidth: 'none' }}
              onScroll={(e) => {
                const el = e.currentTarget;
                setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
              }}
            >
              {photos.map((src, i) => (
                <div key={src + i} className="w-full shrink-0 snap-center flex items-center justify-center h-72 sm:h-80">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={`${item.title} photo ${i + 1}`} className="max-w-full max-h-full object-contain" />
                </div>
              ))}
            </div>
            {photos.length > 1 && (
              <div className="absolute bottom-2 left-0 right-0 flex justify-center gap-1.5">
                {photos.map((_, i) => (
                  <span
                    key={i}
                    className={`h-2 rounded-full ${i === index ? 'w-5 bg-[#8B5E3C]' : 'w-2 bg-[#8B5E3C]/30'}`}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="h-32 bg-[#FAF3EC] flex items-center justify-center">
            <PawPrint className="w-8 h-8 text-[#8B5E3C]" />
          </div>
        )}

        <div className="p-5 space-y-4">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full text-white bg-[#7C3AED]">
              Partner Shelter
            </span>
            <h3 className="mt-2 text-2xl font-extrabold text-[#24160E] leading-tight">{item.title}</h3>
            <div className="mt-1 flex items-center gap-2 text-sm text-[#6B5646]">
              {item.shelterPhotoUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.shelterPhotoUrl} alt="" className="w-6 h-6 rounded-full object-cover border border-[#E8DDD4]" />
              )}
              <span>{item.shelterName || 'Rescue Partner'}</span>
            </div>
          </div>

          {facts.length > 0 && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              {facts.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px] font-bold uppercase tracking-wide text-[#8B7355]">{k}</dt>
                  <dd className="font-semibold text-[#24160E] capitalize">{v}</dd>
                </div>
              ))}
            </dl>
          )}

          {item.temperament && (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#8B7355]">Temperament</p>
              <p className="text-sm text-[#24160E]">{item.temperament}</p>
            </div>
          )}

          {item.descriptionSummary && (
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#8B7355]">About</p>
              <p className="text-sm text-[#24160E] leading-relaxed">{item.descriptionSummary}</p>
            </div>
          )}

        </div>
        <div
          className="sticky bottom-0 bg-white border-t border-[#E8DDD4] px-5 pt-3"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}
        >
          <button
            type="button"
            data-testid="pet-details-message"
            onClick={() => onMessage(item)}
            className="w-full inline-flex items-center justify-center gap-2 bg-[#8B5E3C] hover:bg-[#734A2E] text-white font-bold text-sm py-3.5 px-4 rounded-xl border-none cursor-pointer"
          >
            <MessageCircle className="w-4 h-4" />
            Message the shelter
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
