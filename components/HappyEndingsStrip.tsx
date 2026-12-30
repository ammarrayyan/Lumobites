'use client';

import React, { useEffect, useState } from 'react';

interface Ending {
  id: string;
  name: string;
  photo?: string;
  story: string;
  shelter?: string;
  reunited?: boolean;
}

// Adopted pets whose shelter added a short happy-ending note. Hidden when there are none.
export default function HappyEndingsStrip() {
  const [items, setItems] = useState<Ending[]>([]);

  useEffect(() => {
    let alive = true;
    // Lost & found pets that were marked reunited
    const reunitedPromise = fetch('/api/lost-pets?status=resolved', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { pets: [] }))
      .then((d): Ending[] =>
        (Array.isArray(d.pets) ? d.pets : [])
          .filter((p: { photos?: string[] }) => Array.isArray(p.photos) && p.photos.length > 0)
          .slice(0, 6)
          .map((p: { id: string; pet_name?: string; type?: string; photos: string[]; city?: string }) => ({
            id: `lost-${p.id}`,
            name: p.pet_name || (p.type === 'found' ? 'A found pet' : 'A lost pet'),
            photo: p.photos[0],
            story: p.type === 'found' ? 'Reunited with their family.' : 'Back home safely.',
            shelter: p.city ? `Reunited near ${p.city}` : 'Reunited',
            reunited: true,
          }))
      )
      .catch(() => [] as Ending[]);

    fetch('/api/adoption/pets?status=adopted', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { pets: [] }))
      .then(async (d) => {
        if (!alive) return;
        const reunited = await reunitedPromise;
        if (!alive) return;
        const list = (Array.isArray(d.pets) ? d.pets : [])
          .filter((p: { success_story?: string }) => p.success_story)
          .slice(0, 8)
          .map((p: { id: string; name: string; photo_urls?: string[]; success_story: string; shelters?: { org_name?: string } }) => ({
            id: p.id,
            name: p.name,
            photo: Array.isArray(p.photo_urls) ? p.photo_urls[0] : undefined,
            story: p.success_story,
            shelter: p.shelters?.org_name,
          }));
        setItems([...list, ...reunited].slice(0, 10));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (items.length === 0) return null;
  return (
    <div data-testid="happy-endings-strip" className="pt-1">
      <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#8B7355] mb-1.5">Happy endings</p>
      <div className="flex gap-2.5 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
        {items.map((h) => (
          <div key={h.id} className="shrink-0 w-64 bg-white border border-[#E8DDD4] rounded-2xl p-2.5 flex gap-2.5">
            {h.photo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={h.photo} alt={h.name} className="w-14 h-14 rounded-xl object-cover shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-xs font-black text-[#3C2415]">{h.reunited ? `${h.name} is home` : `${h.name} found a home`}</p>
              <p className="text-[11px] text-[#6B5646] leading-snug line-clamp-3">{h.story}</p>
              {h.shelter && <p className="text-[10px] font-bold text-[#8B7355] mt-0.5 truncate">{h.shelter}</p>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
