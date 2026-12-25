/**
 * Global Feature Flags configuration for Lumo Bites.
 *
 * HOW TO RE-ENABLE:
 * To restore Veterinary Boarding or Pet Daycare across the app, simply change
 * the corresponding boolean flag below from `false` to `true`:
 *
 * - `vetBoarding: true`  -> Restores Veterinary Boarding in partner selection modals,
 *                           search filter dropdowns, map pins, and public search listings.
 * - `petDaycare: true`   -> Restores Pet Daycare in partner selection modals,
 *                           search filter dropdowns, map pins, and public search listings.
 * - `foodQnA: true`      -> Restores the "Answer Questions" AI conversational wizard on /chat.
 *
 * - `desktopHomepageMap` -> Toggles the desktop unified 3-layer homepage map,
 *                           simplified Navbar, and legal/support footer. Setting
 *                           to `false` (or NEXT_PUBLIC_HOMEPAGE_MAP_ENABLED=false)
 *                           restores the classic desktop homepage, Navbar, and footer.
 * - Phase 3 monetization flags (`lostPetBoost`, `paidSitterPlacement`,
 *   `paidShelterTier`) stay `false` until explicitly approved for launch.
 */
export const FEATURES_ENABLED = {
  vetBoarding: false,
  petDaycare: false,
  foodQnA: false,
  desktopHomepageMap: process.env.NEXT_PUBLIC_HOMEPAGE_MAP_ENABLED !== 'false',
  mobileHomepageMap: process.env.NEXT_PUBLIC_MOBILE_HOMEPAGE_MAP_ENABLED !== 'false',
  affiliateProgram: false,
  // Phase 3 monetization flags (kept off)
  lostPetBoost: false,
  paidSitterPlacement: false,
  paidShelterTier: false,
} as const;

export type FeatureFlagKey = keyof typeof FEATURES_ENABLED;

