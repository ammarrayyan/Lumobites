/**
 * Shared map style config used by every UnifiedPetMapCanvas instance
 * (homepage, /adoption, /lost-pets, /petsitting, admin).
 * Kept free of Google Maps imports so it can be used in eagerly-loaded UI.
 */
export const UNIFIED_MAP_COLORS = {
  lost: '#DC2626',
  resolved: '#10B981',
  adoptLocal: '#16A34A',
  adoptRescueGroups: '#0D9488',
  sitter: '#2563EB',
} as const;

export interface MapLegendItem {
  label: string;
  dotClassName?: string;
  dotColor?: string;
  count?: number;
  isLoading?: boolean;
}
