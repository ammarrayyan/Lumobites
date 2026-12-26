'use client';

import React from 'react';
import type { MapLegendItem } from '@/lib/unifiedMapStyle';

export default function UnifiedMapLegendChips({
  items,
  testId = 'unified-map-legend-chips',
}: {
  items: MapLegendItem[];
  testId?: string;
}) {
  if (!items || items.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid={testId}>
      {items.map((leg) => (
        <span
          key={leg.label}
          data-testid={`legend-chip-${leg.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
          className="bg-[#FDFAF7] border border-[#E8DDD4] text-[#3C2415] rounded-full px-3 py-1 text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
        >
          <span
            className={`w-2 h-2 rounded-full inline-block shrink-0 ${leg.dotClassName || ''}`}
            style={leg.dotColor ? { backgroundColor: leg.dotColor } : undefined}
          />
          <span>{leg.label}</span>
          {leg.isLoading ? (
            <span className="text-[11px] text-[#5E4B3C]" aria-label={`Loading ${leg.label} count`}>
              (…)
            </span>
          ) : typeof leg.count === 'number' ? (
            <span className="text-[11px] text-[#5E4B3C]">({leg.count})</span>
          ) : null}
        </span>
      ))}
    </div>
  );
}
