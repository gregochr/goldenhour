import { vi } from 'vitest';

/**
 * The briefing context the shell suites hand {@code WindowFirstShell}, and the card and lens fixtures in it. Plain data
 * and fresh functions only: no {@code vi.mock} here, so a suite's own mocks are the only ones in force.
 */

const ANY_TIER = { id: 'any', label: 'Any', limitMinutes: null };

/** A narrowed choice, for the suites whose behaviour under test needs a finite drive tier. */
export const FORTY_FIVE_TIER = { id: '45', label: '45 min', limitMinutes: 45 };

/** The reach lens as {@code useReachLens} shapes it, at Any unless given another tier. */
export const reachLensFixture = (tier = ANY_TIER) => ({
  tier: { ...tier },
  tierId: tier.id,
  defaultTier: { ...ANY_TIER },
  defaultTierId: ANY_TIER.id,
  overridden: tier.limitMinutes != null,
  locked: false,
  selectTier: vi.fn(),
  resetToDefault: vi.fn(),
});

/** The bar's second axis, with no floor chosen. */
export const ratingLensFixture = () => ({
  floor: { id: 'any', min: null, label: 'Any' },
  floorId: 'any',
  minRating: null,
  selectFloor: vi.fn(),
});

/** The one card most shell suites draw: tonight's sunset, with no places. */
export const tonightCard = (today) => ({
  key: `${today}:SUNSET`,
  date: today,
  targetType: 'SUNSET',
  lead: true,
  kicker: 'Tonight',
  when: 'Sunset',
  time: '20:41',
  verdict: 'WORTH_IT',
  verdictLabel: 'Worth it',
  bestRating: 5,
  confidence: 'high',
  badges: [],
  rows: [],
  pick: null,
  spots: [],
  allSpots: [],
  reachTotal: 0,
});

/**
 * The whole context value. The heat strip and its catalogue are empty, so the strip withdraws and a suite stays about
 * the shell's wiring rather than about a canvas; the lenses are frozen for the same reason. {@code windowCards} drives
 * {@code paneItems}, and any field can be overridden.
 *
 * @param {object} [overrides] fields to replace
 * @param {object} [defaults]
 * @param {string} [defaults.today] the served today
 * @param {object[]} [defaults.cards] the cards when {@code overrides.windowCards} is not given
 */
export const shellContext = (overrides = {}, { today = '2026-08-08', cards = [] } = {}) => {
  const windowCards = overrides.windowCards ?? cards;
  return {
    briefing: { generatedAt: `${today}T12:00:00`, hotTopics: [] },
    loading: false,
    heatStripCards: [],
    heatSpots: [],
    heatPointSets: new Map(),
    windowCards,
    paneItems: windowCards.map((card) => ({ kind: 'card', key: card.key, card })),
    upcomingEvents: [],
    travelDayDates: new Set(),
    evaluationScores: new Map(),
    scoreIndex: new Map(),
    reachById: new Map(),
    todayStr: today,
    tomorrowStr: '2026-08-09',
    homePlace: 'Newcastle',
    isPro: true,
    isLiteUser: false,
    reachLens: reachLensFixture(),
    ratingLens: ratingLensFixture(),
    ...overrides,
  };
};

/** The strip descriptor a window card is drawn with, with nothing to paint. */
export const stripDescriptor = (card, overrides = {}) => ({
  key: card.key,
  date: card.date,
  targetType: card.targetType,
  dow: 'Sat',
  sunrise: false,
  label: 'Tonight Sunset',
  time: card.time,
  verdict: card.verdict,
  verdictLabel: card.verdictLabel,
  pickKind: null,
  away: false,
  confidence: card.confidence,
  pool: [],
  badges: [],
  ...overrides,
});

/** The one place the catalogue needs for the strip and its popups to draw. */
export const BAMBURGH_HEAT_SPOT = {
  id: 1,
  name: 'Bamburgh Beach',
  lat: 55.61,
  lng: -1.71,
  regionName: 'Northumberland & Tyneside',
  rid: 'Northumberland & Tyneside',
  skySubject: true,
  bortleClass: 3,
  scores: [4],
};

/** A dusk card for 4 August 2026 with one place at 66 minutes. */
export const duskCard = (overrides = {}) => ({
  key: '2026-08-04:SUNSET',
  date: '2026-08-04',
  targetType: 'SUNSET',
  lead: true,
  kicker: 'Tonight',
  when: 'Sunset',
  time: '21:11',
  verdict: 'WORTH_IT',
  verdictLabel: 'Worth it',
  bestRating: 4,
  confidence: 'high',
  badges: [],
  rows: [],
  pick: null,
  spots: [{
    key: '1',
    locationId: 1,
    locationName: 'Bamburgh Beach',
    regionName: 'Northumberland & Tyneside',
    rating: 4,
    driveMinutes: 66,
    distanceMiles: 47,
  }],
  ...overrides,
});
