/**
 * The design's three named drive-time tiers (README §4) — 45 min / 1h 30 / 2h 30 — replacing the
 * old drawer's six-option `<select>`. Distinct from `RING_TIERS`' 25/50-mile pair (field-geography
 * §5.2, `field-geography-glyphs-plan.md`): rings are a distance drawn on the field, this is a
 * minutes-based pool filter, and the two answer different questions even where their numbers are
 * close.
 */
export const DRIVE_TIME_TIERS = [
  [0, 'Any'],
  [45, '45 min'],
  [90, '1h 30'],
  [150, '2h 30'],
];
