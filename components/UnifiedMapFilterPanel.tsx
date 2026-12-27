'use client';

import React from 'react';
import { SlidersHorizontal, RotateCcw } from 'lucide-react';
import type { ActiveLayerFilter } from '@/components/UnifiedPetMap';
import {
  DISTANCE_FILTER_OPTIONS,
  SITTER_SERVICE_OPTIONS,
  type UnifiedMapFiltersState,
} from '@/lib/unifiedMapFilters';

interface UnifiedMapFilterPanelProps {
  activeLayer: ActiveLayerFilter;
  filters: UnifiedMapFiltersState;
  availableShelters: string[];
  onChange: (next: Partial<UnifiedMapFiltersState>, radiusChanged?: number) => void;
  onReset: () => void;
}

export default function UnifiedMapFilterPanel({
  activeLayer,
  filters,
  availableShelters,
  onChange,
  onReset,
}: UnifiedMapFilterPanelProps) {
  const selectClass =
    'bg-[#FDFAF7] border border-[#E8DDD4] rounded-full px-3.5 py-1.5 text-xs font-semibold text-[#3C2415] focus:outline-none focus:border-[#C4622A] transition-colors';

  return (
    <div
      className="pt-2.5 border-t border-[#EFE6DC] flex flex-wrap items-center gap-2"
      data-testid="unified-map-filter-panel"
    >
      <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#5E4B3C] mr-1">
        <SlidersHorizontal className="w-3.5 h-3.5 text-[#C4622A]" />
        Filters
      </span>

      {/* Shared Distance Filter (max 100 miles) */}
      <select
        aria-label="Distance filter"
        data-testid="filter-distance"
        value={filters.distanceMiles}
        onChange={(e) => {
          const val = Math.min(100, parseInt(e.target.value, 10) || 25);
          onChange({ distanceMiles: val }, val);
        }}
        className={selectClass}
      >
        {DISTANCE_FILTER_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      {/* Lost & Found Layer Filters */}
      {activeLayer === 'lost' && (
        <>
          <select
            aria-label="Lost pet species filter"
            data-testid="filter-lost-species"
            value={filters.lostSpecies}
            onChange={(e) =>
              onChange({ lostSpecies: e.target.value as UnifiedMapFiltersState['lostSpecies'] })
            }
            className={selectClass}
          >
            <option value="all">Dog / Cat / All</option>
            <option value="dog">Dogs</option>
            <option value="cat">Cats</option>
            <option value="other">Other</option>
          </select>

          <select
            aria-label="Lost or found status filter"
            data-testid="filter-lost-type"
            value={filters.lostType}
            onChange={(e) =>
              onChange({ lostType: e.target.value as UnifiedMapFiltersState['lostType'] })
            }
            className={selectClass}
          >
            <option value="all">Lost &amp; Found</option>
            <option value="lost">Lost Only</option>
            <option value="found">Found Only</option>
          </select>

          <select
            aria-label="Lost pet date filter"
            data-testid="filter-lost-date"
            value={filters.lostDateRange}
            onChange={(e) =>
              onChange({ lostDateRange: e.target.value as UnifiedMapFiltersState['lostDateRange'] })
            }
            className={selectClass}
          >
            <option value="any">Any Date</option>
            <option value="24h">Last 24 hours</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </select>

          <label
            className={`${selectClass} inline-flex items-center gap-1.5 cursor-pointer select-none`}
          >
            <input
              type="checkbox"
              data-testid="filter-lost-show-resolved"
              checked={filters.showResolved}
              onChange={(e) => onChange({ showResolved: e.target.checked })}
              className="accent-[#8B5E3C] w-3.5 h-3.5 cursor-pointer"
            />
            <span>Show resolved</span>
          </label>
        </>
      )}

      {/* Adoption Layer Filters */}
      {activeLayer === 'adopt' && (
        <>
          <select
            aria-label="Adoptable pet species filter"
            data-testid="filter-adopt-species"
            value={filters.adoptSpecies}
            onChange={(e) =>
              onChange({ adoptSpecies: e.target.value as UnifiedMapFiltersState['adoptSpecies'] })
            }
            className={selectClass}
          >
            <option value="all">Dog / Cat / All</option>
            <option value="dog">Dogs</option>
            <option value="cat">Cats</option>
            <option value="other">Other</option>
          </select>

          <select
            aria-label="Adoptable pet age filter"
            data-testid="filter-adopt-age"
            value={filters.adoptAge}
            onChange={(e) =>
              onChange({ adoptAge: e.target.value as UnifiedMapFiltersState['adoptAge'] })
            }
            className={selectClass}
          >
            <option value="all">All Ages</option>
            <option value="puppy">Puppy / Kitten</option>
            <option value="young">Young</option>
            <option value="adult">Adult</option>
            <option value="senior">Senior</option>
          </select>

          <select
            aria-label="Adoptable pet size filter"
            data-testid="filter-adopt-size"
            value={filters.adoptSize}
            onChange={(e) =>
              onChange({ adoptSize: e.target.value as UnifiedMapFiltersState['adoptSize'] })
            }
            className={selectClass}
          >
            <option value="all">All Sizes</option>
            <option value="small">Small</option>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </select>

          <select
            aria-label="Adoptable pet sex filter"
            data-testid="filter-adopt-sex"
            value={filters.adoptSex}
            onChange={(e) =>
              onChange({ adoptSex: e.target.value as UnifiedMapFiltersState['adoptSex'] })
            }
            className={selectClass}
          >
            <option value="all">Any Sex</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </select>

          <select
            aria-label="Shelter filter"
            data-testid="filter-adopt-shelter"
            value={filters.adoptShelter}
            onChange={(e) => onChange({ adoptShelter: e.target.value })}
            className={selectClass}
          >
            <option value="all">All Shelters &amp; Rescues</option>
            {availableShelters.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </>
      )}

      {/* Pet Sitters Layer Filters */}
      {activeLayer === 'sitter' && (
        <>
          <select
            aria-label="Sitter service filter"
            data-testid="filter-sitter-service"
            value={filters.sitterService}
            onChange={(e) => onChange({ sitterService: e.target.value })}
            className={selectClass}
          >
            {SITTER_SERVICE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Sitter maximum price filter"
            data-testid="filter-sitter-price"
            value={filters.sitterMaxPrice === null ? 'any' : String(filters.sitterMaxPrice)}
            onChange={(e) =>
              onChange({
                sitterMaxPrice: e.target.value === 'any' ? null : Number(e.target.value),
              })
            }
            className={selectClass}
          >
            <option value="any">Any Price</option>
            <option value="35">Up to $35/night</option>
            <option value="50">Up to $50/night</option>
            <option value="75">Up to $75/night</option>
            <option value="100">Up to $100/night</option>
          </select>

          <select
            aria-label="Sitter minimum rating filter"
            data-testid="filter-sitter-rating"
            value={filters.sitterMinRating === null ? 'any' : String(filters.sitterMinRating)}
            onChange={(e) =>
              onChange({
                sitterMinRating: e.target.value === 'any' ? null : Number(e.target.value),
              })
            }
            className={selectClass}
          >
            <option value="any">Any Rating</option>
            <option value="4">4.0+ stars</option>
            <option value="4.5">4.5+ stars</option>
          </select>

          <select
            aria-label="Sitter pet type filter"
            data-testid="filter-sitter-pet-type"
            value={filters.sitterPetType}
            onChange={(e) => onChange({ sitterPetType: e.target.value as 'all' | 'dog' | 'cat' })}
            className={selectClass}
          >
            <option value="all">All Pets</option>
            <option value="dog">Dogs</option>
            <option value="cat">Cats</option>
          </select>

          <select
            aria-label="Sitter time slot filter"
            data-testid="filter-sitter-time-slot"
            value={filters.sitterTimeSlot}
            onChange={(e) => onChange({ sitterTimeSlot: e.target.value as 'all' | 'morning' | 'afternoon' | 'evening' })}
            className={selectClass}
          >
            <option value="all">Any Time</option>
            <option value="morning">Morning</option>
            <option value="afternoon">Afternoon</option>
            <option value="evening">Evening</option>
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="Sitter start date"
              data-testid="filter-sitter-start-date"
              value={filters.sitterStartDate}
              onChange={(e) => onChange({ sitterStartDate: e.target.value })}
              className={selectClass}
            />
            <span className="text-[11px] font-semibold text-[#5E4B3C]">to</span>
            <input
              type="date"
              aria-label="Sitter end date"
              data-testid="filter-sitter-end-date"
              value={filters.sitterEndDate}
              onChange={(e) => onChange({ sitterEndDate: e.target.value })}
              className={selectClass}
            />
          </div>
        </>
      )}

      <button
        type="button"
        onClick={onReset}
        data-testid="filter-reset-btn"
        className="ml-auto inline-flex items-center gap-1 text-xs font-bold text-[#8B5E3C] hover:text-[#734A2E] bg-transparent border-none cursor-pointer px-2.5 py-1 rounded-full hover:bg-[#FAF3EC] transition-colors"
      >
        <RotateCcw className="w-3 h-3" />
        <span>Reset</span>
      </button>
    </div>
  );
}
