/** US states + DC. Used to open "events found online" to every US city (and only US cities). */
export const US_STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia',
  HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas',
  KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts',
  MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico',
  NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma',
  OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota',
  TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington',
  WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

const NAME_TO_ABBR: Record<string, string> = Object.fromEntries(
  Object.entries(US_STATES).map(([abbr, name]) => [name.toLowerCase(), abbr])
);

/** "ky", "KY" or "Kentucky" -> "KY". Anything else (another country's region, blank) -> null. */
export function normalizeUsState(state?: string | null): string | null {
  const s = (state || '').trim().replace(/\./g, '');
  if (!s) return null;
  const upper = s.toUpperCase();
  if (US_STATES[upper]) return upper;
  return NAME_TO_ABBR[s.toLowerCase()] ?? null;
}

/** "Louisville, KY" -> true, "Toronto, ON" -> false, "your area" -> false. */
export function isUsPlaceLabel(label?: string | null): boolean {
  const parts = (label || '').split(',').map((p) => p.trim());
  return parts.length >= 2 && !!parts[0] && normalizeUsState(parts[1]) !== null;
}
