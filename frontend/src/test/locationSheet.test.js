import { describe, it, expect } from 'vitest';
import {
  buildEclipseIndex, buildLocationSheet, buildScoreIndex, buildSlotIndex,
  buildTideAlignmentIndex, lookupForWindow, slotVerdictOf, unratedSlotWord,
  indexByWindow, windowsOf,
} from '../utils/locationSheet.js';
import { buildRegionGlossIndex } from '../utils/regionGloss.js';

/**
 * The four-day location sheet's derivation (plan D10, P8).
 *
 * <p><b>What breaks if these fail:</b> a sheet that prints a rating from one evaluation over prose
 * from another, or another location's rating entirely; a departure computed from somebody else's
 * sunrise; a "best here" claimed over a comparison never made; an "outside your plan" badge on a
 * place inside it; a lead line counting our own database rows; or a claim that nothing is scored
 * built out of a request that never came back.
 *
 * <p>Fixtures are explicit UTC instants in the bare shape the backend serialises a
 * {@code LocalDateTime} in, and every date is a real BST one — the suite runs on UTC, so a GMT
 * fixture could not tell the UK clock from the runner's.
 */

const TODAY = '2026-08-14';

/** The six strip descriptors, as `buildHeatStripCards` shapes them. */
const WINDOWS = [
  { key: '2026-08-14:SUNSET', date: '2026-08-14', targetType: 'SUNSET', dow: 'Fri', sunrise: false, label: 'Tonight Sunset', time: '20:37', eventIso: '2026-08-14T19:37:00', verdictLabel: 'Worth it', confidence: 'high', away: false },
  { key: '2026-08-15:SUNRISE', date: '2026-08-15', targetType: 'SUNRISE', dow: 'Sat', sunrise: true, label: 'Tomorrow Sunrise', time: '05:38', eventIso: '2026-08-15T04:38:00', verdictLabel: 'Maybe', confidence: 'high', away: false },
  { key: '2026-08-15:SUNSET', date: '2026-08-15', targetType: 'SUNSET', dow: 'Sat', sunrise: false, label: 'Tomorrow Sunset', time: '20:35', eventIso: '2026-08-15T19:35:00', verdictLabel: 'Poor', confidence: 'medium', away: false },
  { key: '2026-08-16:SUNRISE', date: '2026-08-16', targetType: 'SUNRISE', dow: 'Sun', sunrise: true, label: 'Sun Sunrise', time: '05:40', eventIso: '2026-08-16T04:40:00', verdictLabel: 'Maybe', confidence: 'medium', away: false },
  { key: '2026-08-16:SUNSET', date: '2026-08-16', targetType: 'SUNSET', dow: 'Sun', sunrise: false, label: 'Sun Sunset', time: '20:33', eventIso: '2026-08-16T19:33:00', verdictLabel: 'Awaiting', confidence: 'low', away: false },
  { key: '2026-08-17:SUNRISE', date: '2026-08-17', targetType: 'SUNRISE', dow: 'Mon', sunrise: true, label: 'Mon Sunrise', time: '05:42', eventIso: '2026-08-17T04:42:00', verdictLabel: 'Not forecast', confidence: null, away: true },
];

const SPOT = { id: 7, name: 'Bamburgh', regionName: 'Northumberland' };

/** Raw `LocationEvaluationView` rows, which is what the sheet's ratings now come from. */
const rows = (list) => list.map((r) => ({ locationId: 7, locationName: 'Bamburgh', ...r }));

const SCORES = buildScoreIndex(rows([
  {
    date: '2026-08-14', targetType: 'SUNSET', rating: 3, summary: 'High cloud thins after eight.',
    fierySkyPotential: 62, goldenHourPotential: 58,
    // Phase 2. UTC, the bare shape the backend serialises a LocalDateTime in — so 19:41 UTC is
    // 20:41 on the UK clock the sheet prints, and a test that read these back unconverted would
    // be indistinguishable from one that read them right if the fixture were a GMT date.
    goldenHourStart: '2026-08-14T18:57:00', goldenHourEnd: '2026-08-14T19:41:00',
    blueHourStart: '2026-08-14T19:41:00', blueHourEnd: '2026-08-14T20:26:00',
  },
  {
    date: '2026-08-15', targetType: 'SUNRISE', rating: 5, summary: 'A clear eastern horizon under mid cloud.',
    fierySkyPotential: 88, goldenHourPotential: 91,
    blueHourStart: '2026-08-15T03:52:00', blueHourEnd: '2026-08-15T04:38:00',
    goldenHourStart: '2026-08-15T04:38:00', goldenHourEnd: '2026-08-15T05:22:00',
  },
  { date: '2026-08-15', targetType: 'SUNSET', rating: 2, summary: 'Blanket low cloud to the west.' },
  { date: '2026-08-16', targetType: 'SUNRISE', rating: 4, summary: 'Broken cloud, decent odds.' },
]));

/**
 * A briefing payload carrying Bamburgh's own event times and its region's confidence.
 *
 * <p>The region's confidence is deliberately DIFFERENT from the matching `WINDOWS` entry's
 * `card.confidence`: the card's is the top region's, and the whole point of the sheet's fix is that
 * it must not be read here.
 */
const DAYS = [
  {
    date: '2026-08-14',
    eventSummaries: [{
      targetType: 'SUNSET',
      regions: [{
        regionName: 'Northumberland',
        confidence: 'low',
        slots: [{ locationId: 7, locationName: 'Bamburgh', solarEventTime: '2026-08-14T19:41:00' }],
      }],
    }],
  },
  {
    date: '2026-08-15',
    eventSummaries: [
      {
        targetType: 'SUNRISE',
        regions: [{
          regionName: 'Northumberland',
          confidence: 'high',
          slots: [{ locationId: 7, locationName: 'Bamburgh', solarEventTime: '2026-08-15T04:38:00' }],
        }],
      },
      {
        targetType: 'SUNSET',
        // Unregioned, which `buildWindowSpots` drops and this index deliberately keeps.
        unregioned: [{ locationId: 7, locationName: 'Bamburgh', solarEventTime: '2026-08-15T19:39:00' }],
      },
    ],
  },
];

const SLOTS = buildSlotIndex(DAYS);

/** What a slot with no weather indexes as: every figure null, so the place panel never draws a 0 bar. */
const NO_WEATHER = {
  sky: null, precipitationMm: null, precipitationProbabilityPercent: null,
  temperatureCelsius: null, apparentTemperatureCelsius: null,
  windSpeedMs: null, windDirectionDegrees: null,
};

const build = (overrides = {}) => buildLocationSheet(SPOT, WINDOWS, {
  scoreIndex: SCORES,
  slotIndex: SLOTS,
  scoresKnown: true,
  reachById: new Map([[7, { driveMinutes: 66, distanceMiles: null }]]),
  scopeRegionNames: ['Northumberland', 'North Pennines'],
  todayStr: TODAY,
  ...overrides,
});

describe('buildSlotIndex', () => {
  it('carries the served sky and weather figures (SK2), and a null-weather slot carries nulls, never zeros', () => {
    const idx = buildSlotIndex([{
      date: '2026-08-14',
      eventSummaries: [{
        targetType: 'SUNRISE',
        regions: [{ slots: [
          {
            locationId: 7, locationName: 'Bamburgh', solarEventTime: '2026-08-14T04:38:00', sky: 'CLEAR',
            lowCloudPercent: 4, midCloudPercent: 0, highCloudPercent: 8, precipitationMm: 0.2,
            temperatureCelsius: 2.5, windSpeedMs: 3.1,
          },
          { locationId: 8, locationName: 'Seahouses', solarEventTime: '2026-08-14T04:39:00' },
        ] }],
      }],
    }]);
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNRISE')).toMatchObject({
      sky: 'CLEAR', precipitationMm: 0.2,
      temperatureCelsius: 2.5, windSpeedMs: 3.1,
    });
    expect(lookupForWindow(idx, 8, 'Seahouses', '2026-08-14', 'SUNRISE')).toMatchObject(NO_WEATHER);
  });

  it('carries the feels-like, wind direction and rain chance the four-day sheet prints', () => {
    const idx = buildSlotIndex([{
      date: '2026-08-14',
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [],
        unregioned: [{
          locationId: 7, locationName: 'Bamburgh', solarEventTime: '2026-08-14T19:41:00',
          apparentTemperatureCelsius: 11.6, windDirectionDegrees: 0, precipitationProbabilityPercent: 0,
        }],
      }],
    }]);
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET')).toMatchObject({
      apparentTemperatureCelsius: 11.6, windDirectionDegrees: 0, precipitationProbabilityPercent: 0,
    });
  });

  it('carries each slot\'s own event time and its REGION\'s confidence', () => {
    expect(lookupForWindow(SLOTS, 7, 'Bamburgh', '2026-08-14', 'SUNSET'))
      .toEqual({ eventTime: '2026-08-14T19:41:00', confidence: 'low', displayVerdict: null, ...NO_WEATHER });
    // Unregioned: a region's confidence is a fact about a region, so there is none to carry.
    expect(lookupForWindow(SLOTS, 7, 'Bamburgh', '2026-08-15', 'SUNSET'))
      .toEqual({ eventTime: '2026-08-15T19:39:00', confidence: null, displayVerdict: null, ...NO_WEATHER });
    // Name-keyed fallback for a payload with no ids on its slots.
    expect(lookupForWindow(SLOTS, null, 'Bamburgh', '2026-08-15', 'SUNRISE').eventTime)
      .toBe('2026-08-15T04:38:00');
  });

  /**
   * unrated-verdict-plan.md U2, Codex review of #1140 round 2. The scores endpoint has no row for a
   * weather GO/MARGINAL slot with no Claude result, so the BRIEFING slot's own `displayVerdict` —
   * carried here — is the only place the sheet and the callout can read "UNRATED" from.
   */
  it('⚠️ carries the briefing slot\'s served displayVerdict, keyed by id and by name', () => {
    const idx = buildSlotIndex([{
      date: '2026-08-14',
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{ slots: [
          { locationId: 7, locationName: 'Bamburgh', solarEventTime: '2026-08-14T19:41:00', displayVerdict: 'UNRATED' },
        ] }],
        unregioned: [
          { locationId: null, locationName: 'Dunstanburgh', solarEventTime: '2026-08-14T19:40:00', displayVerdict: 'STAND_DOWN' },
        ],
      }],
    }]);
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET').displayVerdict).toBe('UNRATED');
    // The name-keyed fallback answers for a slot with no id.
    expect(lookupForWindow(idx, null, 'Dunstanburgh', '2026-08-14', 'SUNSET').displayVerdict)
      .toBe('STAND_DOWN');
  });

  it('fails soft to null for a slot with no verdict, a blank one or a non-string', () => {
    for (const bad of [undefined, null, '', 3, {}]) {
      const idx = buildSlotIndex([{
        date: '2026-08-14',
        eventSummaries: [{
          targetType: 'SUNSET',
          regions: [{ slots: [
            { locationId: 7, locationName: 'Bamburgh', solarEventTime: '2026-08-14T19:41:00', displayVerdict: bad },
          ] }],
        }],
      }]);
      expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET').displayVerdict).toBeNull();
    }
  });

  it('lets an id hit END the lookup rather than falling through to the name', () => {
    // The rule `buildHeatSpots` states: id-first only means something if a hit is final. Here the
    // name key points at a DIFFERENT time, so a fall-through would be visible.
    const idx = buildSlotIndex([{
      date: '2026-08-14',
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{ slots: [{ locationId: 7, locationName: 'Elsewhere', solarEventTime: '2026-08-14T19:41:00' }] }],
        unregioned: [{ locationName: 'Bamburgh', solarEventTime: '2026-08-14T18:00:00' }],
      }],
    }]);
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET').eventTime)
      .toBe('2026-08-14T19:41:00');
  });

  it('keeps the FIRST slot on a repeated key, matching buildBriefingScoreIndex', () => {
    // A stated invariant with a real consequence: two indexes over one payload must not resolve the
    // same slot two ways. Last-wins here and the sheet's departure would disagree with the field's.
    const idx = buildSlotIndex([{
      date: '2026-08-14',
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{
          confidence: 'high',
          slots: [
            { locationId: 7, locationName: 'Bamburgh', solarEventTime: '2026-08-14T19:41:00' },
            { locationId: 7, locationName: 'Bamburgh', solarEventTime: '2026-08-14T18:00:00' },
          ],
        }],
      }],
    }]);
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET').eventTime)
      .toBe('2026-08-14T19:41:00');
  });

  it('skips a day with no date and a summary with no event type, rather than keying on undefined', () => {
    expect(buildSlotIndex(null).byId.size).toBe(0);
    expect(buildSlotIndex([{ eventSummaries: [{ targetType: 'SUNSET' }] }]).byName.size).toBe(0);
    // The summary guard specifically: a real date, a summary with no targetType. Without it the key
    // would read `2026-08-14|undefined` and collide with any equally malformed lookup.
    const noType = buildSlotIndex([{
      date: '2026-08-14',
      eventSummaries: [{ regions: [{ slots: [{ locationId: 7, solarEventTime: 'x' }] }] }],
    }]);
    expect(noType.byId.size).toBe(0);
  });

  it('answers null for a window, or an index, it has nothing for', () => {
    expect(lookupForWindow(SLOTS, 7, 'Bamburgh', '2026-08-17', 'SUNRISE')).toBeNull();
    expect(lookupForWindow(null, 7, 'Bamburgh', '2026-08-14', 'SUNSET')).toBeNull();
  });
});

/**
 * The map tab's tide-fit source — both axes CLAUDE.md's two-tide-axes rule keeps apart, side by
 * side (bundle rev 2's original on-the-light tweak, plus the preference axis the tide-window
 * increment adds at T3, `docs/engineering/tide-window-plan.md`). Keyed exactly like
 * {@link buildSlotIndex} — same {@code days} shape, same {@link lookupForWindow} reader — so these
 * tests reuse that suite's fixture idiom rather than a new one.
 */
describe('buildTideAlignmentIndex', () => {
  /**
   * One SUNSET window carrying Bamburgh's tide as `window.tideFacts` (what the index reads since
   * window-tide-facts-plan P2). The evaluation-side field, `skyRating`, stays on the slot, where the index
   * joins it from; every other override is a fact field.
   */
  const SLOT_SIDE = ['skyRating'];
  const daysWithTide = (overrides) => {
    const slotSide = Object.fromEntries(Object.entries(overrides).filter(([k]) => SLOT_SIDE.includes(k)));
    const factSide = Object.fromEntries(Object.entries(overrides).filter(([k]) => !SLOT_SIDE.includes(k)));
    return [{
      date: '2026-08-14',
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{
          regionName: 'Northumberland',
          slots: [{ locationId: 7, locationName: 'Bamburgh', ...slotSide }],
        }],
        window: { tideFacts: [{ locationId: 7, locationName: 'Bamburgh', ...factSide }] },
      }],
    }];
  };

  /** A fully-formed T1 tide-fit fixture — every field the index now reads off a slot. */
  const MATCH_SLOT = {
    tideState: 'HIGH',
    tideAligned: true,
    tideOnTheLight: true,
    nearestSolarOffsetPhrase: 'HW 19:52 · 36m before sunset',
    tideLevel: 0.94,
    tideDirection: 'FALLING',
    tideHeight: '3.9 m',
    tideShortfall: null,
    tideFitPhrase: 'high water, falling · HW 19:52 · 36m before sunset · 3.9 m',
  };

  it('reads every tide-fit field off the window\'s fact, id-first — offsetMinutes/kind are not served and not indexed', () => {
    const idx = buildTideAlignmentIndex(daysWithTide(MATCH_SLOT));
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET')).toEqual({
      aligned: true,
      state: 'HIGH',
      onTheLight: true,
      phrase: 'HW 19:52 · 36m before sunset',
      level: 0.94,
      direction: 'FALLING',
      height: '3.9 m',
      shortfall: null,
      fitPhrase: 'high water, falling · HW 19:52 · 36m before sunset · 3.9 m',
      tideMatch: null,
      slotRating: null,
      skyRating: null,
    });
  });

  it('reads skyRating off the slot — the sky component the tide gate lift added (2026-09-18)', () => {
    const idx = buildTideAlignmentIndex(daysWithTide({ ...MATCH_SLOT, skyRating: 4 }));
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET').skyRating).toBe(4);
  });

  it('indexes a definite "not aligned" slot too — false is an answer, not an absence', () => {
    const idx = buildTideAlignmentIndex(daysWithTide({
      ...MATCH_SLOT,
      tideState: 'LOW',
      tideAligned: false,
      tideOnTheLight: false,
      tideDirection: 'RISING',
      tideShortfall: 'HIGHER',
      tideFitPhrase: 'wants high water · low tide, rising at 16:52 · 0.9 m of 4.3 m',
    }));
    const entry = lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET');
    expect(entry.aligned).toBe(false);
    expect(entry.onTheLight).toBe(false);
    expect(entry.shortfall).toBe('HIGHER');
  });

  it('indexes a fact with a tide state but no served match as aligned null — unknown, never a miss (F0)', () => {
    const idx = buildTideAlignmentIndex(daysWithTide({ tideState: 'LOW', tideFitPhrase: 'low tide, rising' }));
    const fact = lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET');
    expect(fact.aligned).toBeNull();
    expect(fact.state).toBe('LOW');
  });

  it('indexes a miss whose tideOnTheLight is null — the case the old skip dropped', () => {
    // Before T3, this index skipped any slot with no derivable on-the-light fact. A coastal slot
    // whose nearest extreme is too far to name a landing can still have a served PREFERENCE
    // answer (`tideAligned`), and the map's dimming feature needs it in the index regardless.
    const idx = buildTideAlignmentIndex(daysWithTide({
      ...MATCH_SLOT,
      tideState: 'MID',
      tideAligned: false,
      tideOnTheLight: null,
      nearestSolarOffsetPhrase: null,
      tideDirection: 'RISING',
      tideShortfall: 'HIGHER',
      tideFitPhrase: 'wants high water · mid tide, rising at 05:42 · 2.6 m of 4.3 m',
    }));
    const entry = lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET');
    expect(entry).not.toBeNull();
    expect(entry.aligned).toBe(false);
    expect(entry.onTheLight).toBeNull();
    expect(entry.phrase).toBeNull();
    expect(entry.fitPhrase).toBe('wants high water · mid tide, rising at 05:42 · 2.6 m of 4.3 m');
  });

  it('SKIPS a slot with no tideState at all (an inland location\'s slot shape)', () => {
    const idx = buildTideAlignmentIndex(daysWithTide({}));
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET')).toBeNull();
    expect(idx.byId.size).toBe(0);
  });

  it('falls back to null for every optional field absent from the slot', () => {
    // Defensive: the deriver always sets the whole family of T1 fields together, but the index
    // must not crash or fabricate a value if a future payload ever separates them.
    const idx = buildTideAlignmentIndex(daysWithTide({ tideState: 'HIGH', tideAligned: true }));
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET')).toEqual({
      aligned: true,
      state: 'HIGH',
      onTheLight: null,
      phrase: null,
      level: null,
      direction: null,
      height: null,
      shortfall: null,
      fitPhrase: null,
      tideMatch: null,
      slotRating: null,
      skyRating: null,
    });
  });

  it('name-keyed fallback works the same way buildSlotIndex\'s does', () => {
    const idx = buildTideAlignmentIndex([{
      date: '2026-08-14',
      eventSummaries: [{
        targetType: 'SUNSET',
        window: {
          tideFacts: [{
            locationName: 'Bamburgh', tideState: 'LOW', tideAligned: true, tideOnTheLight: true,
            nearestSolarOffsetPhrase: 'LW 19:40 · 12m before sunset',
          }],
        },
      }],
    }]);
    expect(lookupForWindow(idx, null, 'Bamburgh', '2026-08-14', 'SUNSET').phrase)
      .toBe('LW 19:40 · 12m before sunset');
    // A fact with no id is reachable by name only.
    expect(idx.byId.size).toBe(0);
    expect(idx.byName.size).toBe(1);
  });

  it('skips a day with no date and a summary with no event type, rather than keying on undefined', () => {
    expect(buildTideAlignmentIndex(null).byId.size).toBe(0);
    expect(buildTideAlignmentIndex([{ eventSummaries: [{ targetType: 'SUNSET' }] }]).byName.size)
      .toBe(0);
    const noType = buildTideAlignmentIndex([{
      date: '2026-08-14',
      eventSummaries: [{ window: { tideFacts: [{ locationId: 7, tideState: 'HIGH', tideAligned: true }] } }],
    }]);
    expect(noType.byId.size).toBe(0);
  });

  describe('window.tideFacts is the only source (window-tide-facts-plan P2)', () => {
    const FACT = { locationId: 7, locationName: 'Bamburgh', tideState: 'HIGH', tideAligned: true };

    it('indexes a fact on a window whose regions carry NO slots — the honesty-filtered shape', () => {
      const idx = buildTideAlignmentIndex([{
        date: '2026-10-11',
        eventSummaries: [{
          targetType: 'SUNRISE',
          regions: [{ regionName: 'Northumberland', slots: [] }],
          window: { tideFacts: [FACT] },
        }],
      }]);
      expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-10-11', 'SUNRISE'))
        .toMatchObject({ aligned: true, state: 'HIGH', skyRating: null });
    });

    it('reads NOTHING from slots: slot tide with no tideFacts gives an empty index and does not throw', () => {
      const idx = buildTideAlignmentIndex([{
        date: '2026-08-14',
        eventSummaries: [{
          targetType: 'SUNSET',
          regions: [{ slots: [{ locationId: 7, locationName: 'Bamburgh', tideState: 'HIGH', tideAligned: true }] }],
          window: { tide: { state: 'HIGH' } },
        }, {
          targetType: 'SUNRISE',
          regions: [{ slots: [] }],
        }],
      }]);
      expect(idx.byId.size).toBe(0);
      expect(idx.byName.size).toBe(0);
    });

    it('tolerates tideFacts that are null or not an array, and a fact with no tideState', () => {
      const idx = buildTideAlignmentIndex([{
        date: '2026-08-14',
        eventSummaries: [
          { targetType: 'SUNSET', window: { tideFacts: null } },
          { targetType: 'SUNRISE', window: { tideFacts: 'x' } },
          { targetType: 'SUNRISE', window: { tideFacts: [{ locationId: 9, tideAligned: true }, null] } },
        ],
      }]);
      expect(idx.byId.size).toBe(0);
    });

    it('joins skyRating from the same window\'s slot by id', () => {
      const idx = buildTideAlignmentIndex([{
        date: '2026-08-14',
        eventSummaries: [{
          targetType: 'SUNSET',
          regions: [{ slots: [{ locationId: 7, locationName: 'Renamed', skyRating: 4 }] }],
          window: { tideFacts: [FACT] },
        }],
      }]);
      expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET'))
        .toMatchObject({ skyRating: 4 });
    });

    it('joins skyRating from the slot by NAME when the fact or slot has no id', () => {
      const idx = buildTideAlignmentIndex([{
        date: '2026-08-14',
        eventSummaries: [{
          targetType: 'SUNSET',
          unregioned: [{ locationName: 'Bamburgh', skyRating: 3 }],
          window: { tideFacts: [{ ...FACT, locationId: null }] },
        }],
      }]);
      expect(lookupForWindow(idx, null, 'Bamburgh', '2026-08-14', 'SUNSET').skyRating).toBe(3);
    });

    it('does not join a slot of ANOTHER window or another location', () => {
      const idx = buildTideAlignmentIndex([{
        date: '2026-08-14',
        eventSummaries: [
          { targetType: 'SUNRISE', regions: [{ slots: [{ locationId: 7, skyRating: 5 }] }] },
          {
            targetType: 'SUNSET',
            regions: [{ slots: [{ locationId: 8, locationName: 'Other', skyRating: 2 }] }],
            window: { tideFacts: [FACT] },
          },
        ],
      }]);
      expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET'))
        .toMatchObject({ skyRating: null });
    });

    it('keeps the FIRST fact on a repeated location', () => {
      const idx = buildTideAlignmentIndex([{
        date: '2026-08-14',
        eventSummaries: [{
          targetType: 'SUNSET',
          window: { tideFacts: [FACT, { ...FACT, tideState: 'LOW', tideAligned: false }] },
        }],
      }]);
      expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET'))
        .toMatchObject({ state: 'HIGH', aligned: true });
    });
  });
});

describe('windowsOf and indexByWindow', () => {
  const DAYS_TWO = [
    { date: '2026-08-14', eventSummaries: [{ targetType: 'SUNSET', tag: 'a' }, { tag: 'no-type' }] },
    { eventSummaries: [{ targetType: 'SUNRISE' }] },
    { date: '2026-08-15', eventSummaries: [{ targetType: 'SUNRISE', tag: 'b' }] },
  ];

  it('walks every dated summary with a type, yielding the pipe-form tail', () => {
    expect(windowsOf(DAYS_TWO).map((w) => [w.date, w.summary.tag, w.tail])).toEqual([
      ['2026-08-14', 'a', '2026-08-14|SUNSET'],
      ['2026-08-15', 'b', '2026-08-15|SUNRISE'],
    ]);
    expect(windowsOf(null)).toEqual([]);
  });

  it('keys by id and by name under the tail, FIRST entry winning in each map', () => {
    const idx = indexByWindow(DAYS_TWO, ({ summary }) => (summary.tag === 'a'
      ? [
        { locationId: 7, locationName: 'Bamburgh', value: 'first' },
        { locationId: 7, locationName: 'Bamburgh', value: 'second' },
        { locationId: null, locationName: null, value: 'unkeyed' },
      ]
      : []));
    expect(idx.byId.get('7|2026-08-14|SUNSET')).toBe('first');
    expect(idx.byName.get('Bamburgh|2026-08-14|SUNSET')).toBe('first');
    expect(idx.byId.size).toBe(1);
    expect(idx.byName.size).toBe(1);
  });

  it('tolerates an entriesOf that returns nothing', () => {
    expect(indexByWindow(DAYS_TWO, () => undefined).byId.size).toBe(0);
  });
});

describe('buildEclipseIndex', () => {
  const SIGHT = {
    type: 'LUNAR_ECLIPSE',
    race: 'DAWN',
    moonAltAtMax: 7,
    moonAzAtMax: 244,
    moonAzCardinal: 'WSW',
    maximum: '2026-08-28T05:13:00',
    umbraStart: '2026-08-28T03:34:00',
    umbraEnd: '2026-08-28T06:52:00',
    moonset: '2026-08-28T06:16:00',
    moonrise: null,
    setsInShadow: true,
    risesInShadow: false,
    stops: [
      { key: 'NAUTICAL_DAWN', time: '2026-08-28T03:09:00' },
      { key: 'CIVIL_DAWN', time: '2026-08-28T05:24:00' },
      { key: 'SUNRISE', time: '2026-08-28T06:11:00' },
      { key: 'GOLDEN_MORNING_END', time: '2026-08-28T06:41:00' },
    ],
  };

  const daysWithEclipse = (slotOverrides) => [{
    date: '2026-08-28',
    eventSummaries: [{
      targetType: 'SUNRISE',
      regions: [{
        regionName: 'Northumberland',
        slots: [{ locationId: 7, locationName: 'Dunstanburgh Castle', ...slotOverrides }],
      }],
      unregioned: [],
    }],
  }];

  it('reads the served EclipseSight verbatim, id-first', () => {
    const idx = buildEclipseIndex(daysWithEclipse({ eclipse: SIGHT }));
    expect(lookupForWindow(idx, 7, 'Dunstanburgh Castle', '2026-08-28', 'SUNRISE')).toBe(SIGHT);
  });

  it('name-keyed fallback works the same way buildSlotIndex\'s does', () => {
    const idx = buildEclipseIndex([{
      date: '2026-08-28',
      eventSummaries: [{
        targetType: 'SUNRISE',
        regions: [],
        unregioned: [{ locationName: 'Dunstanburgh Castle', eclipse: SIGHT }],
      }],
    }]);
    expect(lookupForWindow(idx, null, 'Dunstanburgh Castle', '2026-08-28', 'SUNRISE')).toBe(SIGHT);
  });

  it('SKIPS a slot with no eclipse at all — most nights, most locations', () => {
    const idx = buildEclipseIndex(daysWithEclipse({}));
    expect(lookupForWindow(idx, 7, 'Dunstanburgh Castle', '2026-08-28', 'SUNRISE')).toBeNull();
    expect(idx.byId.size).toBe(0);
  });

  it('finds nothing on the OTHER window of the same day — an eclipse lands on one window only', () => {
    const idx = buildEclipseIndex(daysWithEclipse({ eclipse: SIGHT }));
    expect(lookupForWindow(idx, 7, 'Dunstanburgh Castle', '2026-08-28', 'SUNSET')).toBeNull();
  });

  it('skips a day with no date and a summary with no event type, rather than keying on undefined', () => {
    expect(buildEclipseIndex(null).byId.size).toBe(0);
    expect(buildEclipseIndex([{ eventSummaries: [{ targetType: 'SUNRISE' }] }]).byName.size).toBe(0);
    const noType = buildEclipseIndex([{
      date: '2026-08-28',
      eventSummaries: [{ regions: [{ slots: [{ locationId: 7, eclipse: SIGHT }] }] }],
    }]);
    expect(noType.byId.size).toBe(0);
  });
});

describe('buildScoreIndex', () => {
  it('⚠️ joins id-FIRST, so a renamed location still rates', () => {
    // The defect this index replaced: the provider's `scoreIndex` is name-keyed, so a location
    // renamed since the last evaluation run timed correctly (id-first) and rated as unscored, under
    // a heat field that — being id-first too — still painted its star.
    const idx = buildScoreIndex([
      { locationId: 7, locationName: 'Bamburgh Castle Beach', date: '2026-08-14', targetType: 'SUNSET', rating: 4, summary: 'x' },
    ]);
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET').rating).toBe(4);
  });

  it('⚠️ does not let a shared display name hand over another place\'s rating', () => {
    // Two roster entries with one name: the id must decide, or the sheet prints another place's
    // stars AND its prose.
    const idx = buildScoreIndex([
      { locationId: 9, locationName: 'Bamburgh', date: '2026-08-14', targetType: 'SUNSET', rating: 1, summary: 'Elsewhere.' },
      { locationId: 7, locationName: 'Bamburgh', date: '2026-08-14', targetType: 'SUNSET', rating: 5, summary: 'Here.' },
    ]);
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET'))
      .toEqual({
        rating: 5, displayVerdict: null, summary: 'Here.', fierySky: null, goldenHour: null, evaluatedAt: null, evaluationModel: null,
        goldenHourStart: null, goldenHourEnd: null, blueHourStart: null, blueHourEnd: null,
      });
  });

  it('discards a rating outside 1–5 rather than displaying it', () => {
    // The projector's own bounds. A 0 or a 6 would otherwise reach `spotBadgeStyle`, which clamps,
    // and paint a badge for a rating the pipeline never produced.
    for (const bad of [0, 6, 2.5, null, undefined, '4']) {
      const idx = buildScoreIndex(rows([{ date: '2026-08-14', targetType: 'SUNSET', rating: bad }]));
      expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET').rating).toBeNull();
    }
    for (const good of [1, 5]) {
      const idx = buildScoreIndex(rows([{ date: '2026-08-14', targetType: 'SUNSET', rating: good }]));
      expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET').rating).toBe(good);
    }
  });

  it('treats a blank summary as no summary', () => {
    // A whitespace-only string would otherwise render an empty serif paragraph under an expanded
    // row — the gate `resolveSpotPeek` applies for the same reason.
    const idx = buildScoreIndex(rows([{ date: '2026-08-14', targetType: 'SUNSET', rating: 3, summary: '   ' }]));
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET').summary).toBeNull();
  });

  /**
   * Location-sheet superset plan, Phase 1: the two score bars ride the same index as `rating`, so
   * they take the same discard rule — an out-of-range or non-integer value never reaches
   * `ScoreBar`, which clamps and would otherwise draw a bar for a number nothing produced.
   */
  it('⚠️ discards a fierySky/goldenHour value outside 0–100 rather than displaying it', () => {
    // Band edges held constant on the OTHER axis (rating stays valid throughout) — the project's own
    // lesson that a member+non-member fixture alone does not pin a guard; each bad value is checked
    // with the good axis untouched.
    for (const bad of [-1, 101, 50.5, null, undefined, '50']) {
      const idx = buildScoreIndex(rows([
        { date: '2026-08-14', targetType: 'SUNSET', rating: 3, fierySkyPotential: bad, goldenHourPotential: bad },
      ]));
      const entry = lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET');
      expect(entry.fierySky).toBeNull();
      expect(entry.goldenHour).toBeNull();
    }
    for (const good of [0, 100]) {
      const idx = buildScoreIndex(rows([
        { date: '2026-08-14', targetType: 'SUNSET', rating: 3, fierySkyPotential: good, goldenHourPotential: good },
      ]));
      const entry = lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET');
      expect(entry.fierySky).toBe(good);
      expect(entry.goldenHour).toBe(good);
    }
  });

  it('⚠️ keeps fierySky and goldenHour independent — one bad value does not discard the other', () => {
    const idx = buildScoreIndex(rows([
      { date: '2026-08-14', targetType: 'SUNSET', rating: 3, fierySkyPotential: 72, goldenHourPotential: 101 },
    ]));
    const entry = lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET');
    expect(entry.fierySky).toBe(72);
    expect(entry.goldenHour).toBeNull();
  });

  /**
   * Location-sheet superset plan, Phase 2: the four light-hour boundaries ride the same index and
   * are kept RAW, because formatting belongs at the render and the index is the join.
   */
  it('⚠️ carries the four light-hour boundaries RAW, exactly as served', () => {
    const idx = buildScoreIndex(rows([{
      date: '2026-08-14', targetType: 'SUNSET', rating: 3,
      goldenHourStart: '2026-08-14T18:57:00', goldenHourEnd: '2026-08-14T19:41:00',
      blueHourStart: '2026-08-14T19:41:00', blueHourEnd: '2026-08-14T20:26:00',
    }]));
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET')).toMatchObject({
      goldenHourStart: '2026-08-14T18:57:00', goldenHourEnd: '2026-08-14T19:41:00',
      blueHourStart: '2026-08-14T19:41:00', blueHourEnd: '2026-08-14T20:26:00',
    });
  });

  it('⚠️ treats a blank or non-string light time as absent, per boundary', () => {
    // Four independent boundaries, so the guard is checked on each in turn with the other three
    // valid — a fixture that blanked all four at once would pass against a guard that only ever
    // looked at the first. No range check: an unparseable string produces no clock time downstream,
    // which is the same discard reached by the formatter rather than by a second opinion here.
    const good = {
      goldenHourStart: '2026-08-14T18:57:00', goldenHourEnd: '2026-08-14T19:41:00',
      blueHourStart: '2026-08-14T19:41:00', blueHourEnd: '2026-08-14T20:26:00',
    };
    for (const field of Object.keys(good)) {
      for (const bad of ['', '   ', null, undefined, 12345]) {
        const idx = buildScoreIndex(rows([{
          date: '2026-08-14', targetType: 'SUNSET', rating: 3, ...good, [field]: bad,
        }]));
        const entry = lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET');
        expect(entry[field]).toBeNull();
        for (const other of Object.keys(good).filter((k) => k !== field)) {
          expect(entry[other]).toBe(good[other]);
        }
      }
    }
  });

  /**
   * unrated-verdict-plan.md U2, Codex review of #1140 (P1). The index used to DROP the slot's served
   * `displayVerdict`, so the sheet and the callout could only ever say "Not scored yet".
   */
  it('⚠️ carries the slot\'s served displayVerdict beside its rating, on both indexes', () => {
    const idx = buildScoreIndex(rows([
      { date: '2026-08-14', targetType: 'SUNSET', rating: null, displayVerdict: 'UNRATED' },
      { date: '2026-08-15', targetType: 'SUNRISE', rating: 4, displayVerdict: 'WORTH_IT' },
    ]));
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET').displayVerdict).toBe('UNRATED');
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-15', 'SUNRISE').displayVerdict).toBe('WORTH_IT');
    // The name map answers too — a location whose id has since changed still reads its verdict.
    expect(lookupForWindow(idx, 999, 'Bamburgh', '2026-08-14', 'SUNSET').displayVerdict).toBe('UNRATED');
  });

  it('fails soft to null for a legacy row with no verdict, a blank one or a non-string', () => {
    for (const bad of [undefined, null, '', 3, {}]) {
      const idx = buildScoreIndex(rows([
        { date: '2026-08-14', targetType: 'SUNSET', rating: null, displayVerdict: bad },
      ]));
      expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET').displayVerdict).toBeNull();
    }
  });

  it('skips a row that names no window, and survives a null payload', () => {
    expect(buildScoreIndex(null).byId.size).toBe(0);
    expect(buildScoreIndex([{ locationId: 7, rating: 4 }]).byId.size).toBe(0);
    expect(buildScoreIndex([{ locationId: 7, date: '2026-08-14', rating: 4 }]).byId.size).toBe(0);
  });
});

describe('unratedSlotWord (unrated-verdict-plan.md U2)', () => {
  it('says "Not rated" for UNRATED and "Stood down" for a weather STAND_DOWN', () => {
    expect(unratedSlotWord('UNRATED')).toBe('Not rated');
    expect(unratedSlotWord('STAND_DOWN')).toBe('Stood down');
  });

  it('keeps "Not scored yet" for AWAITING, null, a legacy row and any word it does not know', () => {
    // Unknown never claims more than it knew — including a rated word on a row whose rating the
    // index discarded as out of bounds.
    for (const v of ['AWAITING', null, undefined, '', 'WORTH_IT', 'MAYBE', 'SOMETHING_NEW']) {
      expect(unratedSlotWord(v)).toBe('Not scored yet');
    }
  });
});

describe('slotVerdictOf (unrated-verdict-plan.md U2, Codex review of #1140 round 2)', () => {
  it('prefers the score row\'s verdict — the retraction-aware, more recent read', () => {
    expect(slotVerdictOf({ displayVerdict: 'STAND_DOWN' }, { displayVerdict: 'UNRATED' }))
      .toBe('STAND_DOWN');
  });

  it('falls back to the briefing slot\'s verdict when the scores source has no row, or no verdict', () => {
    expect(slotVerdictOf(null, { displayVerdict: 'UNRATED' })).toBe('UNRATED');
    expect(slotVerdictOf(undefined, { displayVerdict: 'STAND_DOWN' })).toBe('STAND_DOWN');
    // A legacy score row that carries no verdict is not an answer either.
    expect(slotVerdictOf({ displayVerdict: null }, { displayVerdict: 'UNRATED' })).toBe('UNRATED');
  });

  it('is null — "Not scored yet" — when neither read speaks', () => {
    expect(slotVerdictOf(null, null)).toBeNull();
    expect(slotVerdictOf({ displayVerdict: null }, { displayVerdict: null })).toBeNull();
    expect(slotVerdictOf(undefined, {})).toBeNull();
  });
});

describe('buildLocationSheet rows', () => {
  it('renders one row per rendered window, in the strip\'s own order', () => {
    const sheet = build();
    expect(sheet.rows.map((r) => r.key)).toEqual(WINDOWS.map((w) => w.key));
    // The away day keeps its slot, exactly as it does on the strip — a missing row would silently
    // renumber the week.
    expect(sheet.rows[5].away).toBe(true);
  });

  it('takes the rating and the "why" from ONE score row', () => {
    const sheet = build();
    expect(sheet.rows[1].rating).toBe(5);
    expect(sheet.rows[1].summary).toBe('A clear eastern horizon under mid cloud.');
    // A window the score payload has nothing for is unrated AND unexplained — never a rating with
    // borrowed prose or the reverse.
    expect(sheet.rows[4].rating).toBeNull();
    expect(sheet.rows[4].summary).toBeNull();
  });

  it('⚠️ names an unrated row by the slot\'s OWN served verdict (U2, Codex review of #1140)', () => {
    // Four unrated shapes on one sheet: a weather-passed UNRATED slot, a triage STAND_DOWN slot,
    // an AWAITING slot, and a window with no score row at all. Only the first two are decisions.
    const scoreIndex = buildScoreIndex(rows([
      { date: '2026-08-14', targetType: 'SUNSET', rating: 3, displayVerdict: 'MAYBE' },
      { date: '2026-08-15', targetType: 'SUNRISE', rating: null, displayVerdict: 'UNRATED' },
      { date: '2026-08-15', targetType: 'SUNSET', rating: null, displayVerdict: 'STAND_DOWN' },
      { date: '2026-08-16', targetType: 'SUNRISE', rating: null, displayVerdict: 'AWAITING' },
    ]));
    const sheet = build({ scoreIndex });
    expect(sheet.rows[1]).toMatchObject({ rating: null, unratedWord: 'Not rated' });
    expect(sheet.rows[2]).toMatchObject({ rating: null, unratedWord: 'Stood down' });
    expect(sheet.rows[3]).toMatchObject({ rating: null, unratedWord: 'Not scored yet' });
    // No row at all, and a legacy row with no field: the old phrase.
    expect(sheet.rows[4].unratedWord).toBe('Not scored yet');
    // A rated row keeps its rating; the word is only ever consulted when there is none.
    expect(sheet.rows[0].rating).toBe(3);
  });

  /**
   * Codex review of #1140, round 2 (P1): the scores endpoint has NO row for a weather GO/MARGINAL
   * slot with no Claude result (`EvaluationViewService.buildViews` drops `Source.NONE`), so the
   * first cut — which read the score row alone — could never print "Not rated". The briefing slot,
   * which the sheet already holds, carries `UNRATED` for exactly that case.
   */
  describe('falls back to the briefing slot\'s verdict where the scores endpoint has no row', () => {
    /** A slot index with one slot per window, each carrying the given served verdict (or none). */
    const slotsWith = (verdicts) => buildSlotIndex(
      [['2026-08-14', 'SUNSET'], ['2026-08-15', 'SUNRISE'], ['2026-08-15', 'SUNSET'],
        ['2026-08-16', 'SUNRISE'], ['2026-08-16', 'SUNSET']].map(([date, targetType], i) => ({
        date,
        eventSummaries: [{
          targetType,
          regions: [{ slots: [{
            locationId: 7,
            locationName: 'Bamburgh',
            solarEventTime: `${date}T12:00:00`,
            ...(verdicts[i] === undefined ? {} : { displayVerdict: verdicts[i] }),
          }] }],
        }],
      })),
    );

    it('no score row + briefing UNRATED reads "Not rated"; briefing STAND_DOWN reads "Stood down"', () => {
      const sheet = build({
        scoreIndex: buildScoreIndex([]),
        slotIndex: slotsWith(['UNRATED', 'UNRATED', 'STAND_DOWN']),
      });
      expect(sheet.rows[0]).toMatchObject({ rating: null, unratedWord: 'Not rated' });
      expect(sheet.rows[1]).toMatchObject({ rating: null, unratedWord: 'Not rated' });
      expect(sheet.rows[2]).toMatchObject({ rating: null, unratedWord: 'Stood down' });
    });

    it('⚠️ the score row wins when both speak: a triage STAND_DOWN beside a briefing UNRATED is "Stood down"', () => {
      // The scores read is retraction-aware and more recent, so it can say STAND_DOWN for a triage
      // row the briefing still shows otherwise. Reversing the order would print "Not rated" here.
      const sheet = build({
        scoreIndex: buildScoreIndex(rows([
          { date: '2026-08-15', targetType: 'SUNRISE', rating: null, displayVerdict: 'STAND_DOWN' },
        ])),
        slotIndex: slotsWith([undefined, 'UNRATED']),
      });
      expect(sheet.rows[1].unratedWord).toBe('Stood down');
    });

    it('no score row and no briefing verdict keeps "Not scored yet"', () => {
      const sheet = build({
        scoreIndex: buildScoreIndex([]),
        // A slot that carries no verdict (legacy payload), a null one, and a window with no slot.
        slotIndex: slotsWith([undefined, null]),
      });
      expect(sheet.rows[0].unratedWord).toBe('Not scored yet');
      expect(sheet.rows[1].unratedWord).toBe('Not scored yet');
      expect(sheet.rows[2].unratedWord).toBe('Not scored yet');
      expect(build({ scoreIndex: buildScoreIndex([]), slotIndex: null }).rows[0].unratedWord)
        .toBe('Not scored yet');
    });

    it('asks nothing of the briefing on an away day', () => {
      const sheet = build({
        scoreIndex: buildScoreIndex([]),
        slotIndex: buildSlotIndex([{
          date: '2026-08-17',
          eventSummaries: [{ targetType: 'SUNRISE', regions: [{ slots: [{
            locationId: 7, locationName: 'Bamburgh', solarEventTime: '2026-08-17T04:00:00', displayVerdict: 'UNRATED',
          }] }] }],
        }]),
      });
      expect(sheet.rows[5].unratedWord).toBe('Not scored yet');
    });
  });

  it('asks no verdict of an away day, whatever a stale row for it says', () => {
    const scoreIndex = buildScoreIndex(rows([
      { date: '2026-08-17', targetType: 'SUNRISE', rating: null, displayVerdict: 'UNRATED' },
    ]));
    expect(build({ scoreIndex }).rows[5].unratedWord).toBe('Not scored yet');
  });

  /**
   * Location-sheet superset plan, Phase 1: the score bars must come from the SAME score row as the
   * rating and summary — P8's rule ("one join, never a second lookup path") restated for two more
   * fields. A second path is exactly the split-source defect P8 fixed.
   */
  it('⚠️ carries fierySky/goldenHour from the SAME score row as the rating and summary', () => {
    const sheet = build();
    expect(sheet.rows[0]).toMatchObject({ rating: 3, fierySky: 62, goldenHour: 58 });
    expect(sheet.rows[1]).toMatchObject({ rating: 5, fierySky: 88, goldenHour: 91 });
    // A window the score payload rates but does not carry bars for is unrated on THIS axis only —
    // never a fabricated bar and never a rating withheld because a bar is missing.
    expect(sheet.rows[2]).toMatchObject({ rating: 2, fierySky: null, goldenHour: null });
    // A window with no score row at all has neither.
    expect(sheet.rows[4]).toMatchObject({ rating: null, fierySky: null, goldenHour: null });
  });

  /**
   * Location-sheet superset plan, Phase 2. Three claims, and each is a defect if it fails: the
   * times are UK-converted (a raw UTC print is an hour wrong all summer), they are ORDERED by the
   * event side (blue-then-golden at a sunrise, the reverse at a sunset — the map popup's own rule,
   * and reversing it would have two surfaces telling different stories about one evening), and
   * they come from the SAME score row as everything else on the line.
   */
  it('⚠️ formats the light windows to UK time and orders them by event side', () => {
    const sheet = build();
    // Sunset: golden first (sun falling to the horizon), then blue (horizon to civil dusk).
    // 18:57 UTC → 19:57 BST, 19:41 → 20:41, 20:26 → 21:26.
    expect(sheet.rows[0].light).toEqual([
      { label: 'golden', range: '19:57–20:41' },
      { label: 'blue', range: '20:41–21:26' },
    ]);
    // Sunrise: blue first (civil dawn to sunrise), then golden.
    expect(sheet.rows[1].light).toEqual([
      { label: 'blue', range: '04:52–05:38' },
      { label: 'golden', range: '05:38–06:22' },
    ]);
    // The third claim, asserted rather than narrated: ONE score row supplies all five fields on
    // the line. Nothing here would fail if `light` came from a second lookup unless it is checked
    // in the same object as the four that already ride that row.
    expect(sheet.rows[0]).toMatchObject({
      rating: 3,
      summary: 'High cloud thins after eight.',
      fierySky: 62,
      goldenHour: 58,
      light: [
        { label: 'golden', range: '19:57–20:41' },
        { label: 'blue', range: '20:41–21:26' },
      ],
    });
  });

  it('⚠️ prints no light line at all for a window served without one', () => {
    // Silence, never synthesis. Row 2 is rated and explained but carries no boundaries, and row 4
    // has no score row at all — neither may borrow an almanac from a neighbouring window.
    const sheet = build();
    expect(sheet.rows[2].light).toBeNull();
    expect(sheet.rows[4].light).toBeNull();
  });

  it('⚠️ drops a window whose boundary is a non-blank string that will not parse', () => {
    // `isoOrNull` deliberately declines to range-check — it says the formatter downstream is the
    // one that knows what parses. That contract is only real if something unparseable actually
    // reaches the formatter, and every other fixture here is either valid ISO or blank. A gate on
    // the INPUTS rather than the formatted outputs would render `golden –` for this row.
    const sheet = build({
      scoreIndex: buildScoreIndex(rows([{
        date: '2026-08-14', targetType: 'SUNSET', rating: 3,
        goldenHourStart: 'not-a-date', goldenHourEnd: '2026-08-14T19:41:00',
        blueHourStart: '2026-08-14T19:41:00', blueHourEnd: '2026-08-14T20:26:00',
      }])),
    });
    expect(sheet.rows[0].light).toEqual([{ label: 'blue', range: '20:41–21:26' }]);
  });

  it('⚠️ converts on a GMT date too — not a constant +1 hour', () => {
    // Every other fixture in this file is a BST date, which separates UK from UTC but CANNOT
    // separate UK from a hard-coded +60 minutes — and this codebase has shipped that exact wrong
    // implementation before, so it is not a strawman. In January the two must be IDENTICAL.
    const sheet = buildLocationSheet(SPOT, [{
      key: '2026-01-15:SUNSET', date: '2026-01-15', targetType: 'SUNSET', dow: 'Thu',
      sunrise: false, label: 'Thu Sunset', time: '16:04', verdictLabel: 'Maybe', away: false,
    }], {
      scoreIndex: buildScoreIndex(rows([{
        date: '2026-01-15', targetType: 'SUNSET', rating: 3,
        goldenHourStart: '2026-01-15T15:20:00', goldenHourEnd: '2026-01-15T16:04:00',
        blueHourStart: '2026-01-15T16:04:00', blueHourEnd: '2026-01-15T16:47:00',
      }])),
      scoresKnown: true, todayStr: '2026-01-15',
    });
    expect(sheet.rows[0].light).toEqual([
      { label: 'golden', range: '15:20–16:04' },
      { label: 'blue', range: '16:04–16:47' },
    ]);
  });

  it('⚠️ falls back to THIS location\'s own event instant before the window header\'s clock', () => {
    // `BriefingHonestyFilter` empties the slot list of a region nothing has scored, while its
    // locations still produce triage score rows — so the sheet finds no slot and the header time
    // used to fall straight through to `card.time`, the ROSTER-WIDE header clock. With a light
    // line built from this location's own geometry underneath it, that printed two sunsets minutes
    // apart on one row. The score row already carries this location's own sunset as a shared
    // boundary, so it is tried first.
    const sheet = buildLocationSheet(SPOT, [WINDOWS[0]], {
      slotIndex: buildSlotIndex([]),
      scoreIndex: buildScoreIndex(rows([{
        date: '2026-08-14', targetType: 'SUNSET', rating: 3,
        goldenHourStart: '2026-08-14T18:57:00', goldenHourEnd: '2026-08-14T19:41:00',
        blueHourStart: '2026-08-14T19:41:00', blueHourEnd: '2026-08-14T20:26:00',
      }])),
      scoresKnown: true, todayStr: TODAY,
    });
    // 19:41 UTC = 20:41 BST — this location's own sunset, and the instant the light line's two
    // windows meet at. The window header says 20:37, which is somebody else's.
    expect(sheet.rows[0].time).toBe('20:41');
    expect(sheet.rows[0].light[0].range).toContain('20:41');
  });

  it('⚠️ still falls through to the served window instant when the row carries no geometry either', () => {
    const sheet = buildLocationSheet(SPOT, [WINDOWS[0]], {
      slotIndex: buildSlotIndex([]),
      scoreIndex: buildScoreIndex(rows([{ date: '2026-08-14', targetType: 'SUNSET', rating: 3 }])),
      scoresKnown: true, todayStr: TODAY,
    });
    expect(sheet.rows[0].time).toBe('20:37');
  });

  it('⚠️ prints one light window when only the other is served — never half of one', () => {
    // Both ends or neither, per window, and the two windows stay independent. "golden 19:57–" is a
    // claim a reader cannot act on; a golden hour served without a blue one is a complete fact.
    const sheet = build({
      scoreIndex: buildScoreIndex(rows([{
        date: '2026-08-14', targetType: 'SUNSET', rating: 3,
        goldenHourStart: '2026-08-14T18:57:00', goldenHourEnd: '2026-08-14T19:41:00',
        blueHourStart: '2026-08-14T19:41:00', blueHourEnd: null,
      }])),
    });
    expect(sheet.rows[0].light).toEqual([{ label: 'golden', range: '19:57–20:41' }]);
  });

  it('looks up no scores at all for an away window — including the light line', () => {
    // The away-gate already refuses rating, summary and the bars; the light line rides the same
    // score lookup and must refuse with them. Astronomy is true of a travel day, but nothing was
    // consulted for it, and a row that prints a light window while saying nothing was forecast
    // reads as a forecast withheld rather than as a day off.
    const sheet = build({
      scoreIndex: buildScoreIndex(rows([{
        date: '2026-08-17', targetType: 'SUNRISE', rating: 5,
        blueHourStart: '2026-08-17T03:58:00', blueHourEnd: '2026-08-17T04:44:00',
        goldenHourStart: '2026-08-17T04:44:00', goldenHourEnd: '2026-08-17T05:28:00',
      }])),
    });
    expect(sheet.rows[5]).toMatchObject({ away: true, light: null });
  });

  it('looks up no scores at all for an away window — including the bars', () => {
    // The away-gate already refuses rating and summary; the bars ride the same score lookup and
    // must refuse with them, or a stale row would draw a forecast for a night nobody forecast.
    const sheet = build({
      scoreIndex: buildScoreIndex(rows([
        { date: '2026-08-17', targetType: 'SUNRISE', rating: 5, fierySkyPotential: 80, goldenHourPotential: 80 },
      ])),
    });
    expect(sheet.rows[5]).toMatchObject({ away: true, fierySky: null, goldenHour: null });
  });

  it('⚠️ prints THIS location\'s own event time, not the window header\'s', () => {
    // Bamburgh's own sunset is 19:41 UTC = 20:41 BST; the window header says 20:37, which is the
    // roster's earliest (or, on the fallback path, an order-dependent first slot). The first cut
    // printed the header's time one line above a departure derived from the location's, and the two
    // disagreed by four minutes with nothing on screen to explain the gap.
    expect(WINDOWS[0].time).toBe('20:37');
    expect(build().rows[0].time).toBe('20:41');
    // The header's time survives ONLY as the fallback for a window with no slot.
    expect(build().rows[3].time).toBe('05:40');
  });

  it('⚠️ takes the confidence from the LOCATION\'S region, not the window\'s top region', () => {
    // Every `WINDOWS` entry names the window's TOP region's confidence; Northumberland's own is
    // `low` on the Friday and `high` on the Saturday. Reading the card's would qualify a
    // Northumberland rating with another region's certainty — silently, in both directions.
    expect(WINDOWS[0].confidence).toBe('high');
    expect(build().rows[0].confidence).toBe('low');
    expect(build().rows[1].confidence).toBe('high');
  });

  it('carries no confidence on a row with no rating', () => {
    // The channel qualifies a forecast; an away day and an unscored window have none to qualify, so
    // a "provisional" mark beside "Not forecast" would be marking an absence.
    expect(build().rows[4].confidence).toBeNull();
    expect(build().rows[5].confidence).toBeNull();
  });

  it('looks nothing up at all for an away window', () => {
    // A travel day's slots are collected and never evaluated. Even if a stale row existed for one,
    // the sheet must not print a forecast for a night nobody forecast.
    const sheet = build({
      scoreIndex: buildScoreIndex(rows([
        { date: '2026-08-17', targetType: 'SUNRISE', rating: 5, summary: 'Stale.' },
      ])),
    });
    expect(sheet.rows[5].rating).toBeNull();
    expect(sheet.rows[5].summary).toBeNull();
    expect(sheet.rows[5].leave).toBeNull();
    expect(sheet.rows[5].stateLabel).toBe('Not forecast');
  });

  it('folds the strip\'s own label for the map action', () => {
    expect(build().rows[0].label).toBe('Tonight Sunset');
    // A descriptor with no label falls back to the row's own two words rather than rendering blank.
    const bare = buildLocationSheet(SPOT, [{ ...WINDOWS[0], label: undefined }], {});
    expect(bare.rows[0].label).toBe('Fri sunset');
  });

  it('skips a null element rather than throwing at render', () => {
    // Not reachable from `buildHeatStripCards`, and guarded anyway — the two index builders above
    // guard every level, and an unguarded map inside a lazy `Suspense` has no error boundary.
    expect(buildLocationSheet(SPOT, [null, WINDOWS[0], undefined], {}).rows).toHaveLength(1);
  });

  it('renders the day box from the UK calendar', () => {
    // Both halves keyed at noon UTC with the zone named. `locationSheetAbroad.test.js` is where the
    // zone half is actually separated; this is the local value guard.
    expect(build().rows[0].dayNum).toBe('14');
    expect(build().rows[5].dayNum).toBe('17');
  });
});

describe('buildLocationSheet drive point', () => {
  it('carries the drive point name the minutes are to, and null when the place has none', () => {
    const named = build({ reachById: new Map([[7, { driveMinutes: 80, driveTo: 'Glenridding' }]]) });
    expect(named.driveTo).toBe('Glenridding');
    expect(named.driveMinutes).toBe(80);
    expect(build().driveTo).toBeNull();
    expect(build({ reachById: null }).driveTo).toBeNull();
  });
});

describe('buildLocationSheet departures', () => {
  it('computes the departure from THIS location\'s own event time', () => {
    // 20:41 BST − 1h6 − 20 min = 19:15. Deriving from the window header would answer 19:11, which
    // is advice to one person from somebody else's sun.
    expect(build().rows[0].leave.time).toBe('19:15');
  });

  it('names no day for an ordinary drive', () => {
    expect(build().rows[1].leave.time).toBe('04:12');
    expect(build().rows[1].leave.dayWord).toBeNull();
  });

  it('⚠️ names the previous day for a drive search can now reach', () => {
    // A 5h30 drive — reachable from a region base to the far side of the roster, which is what
    // search makes possible and what the spot card never sees. 05:38 BST − 5h30 − 20 min = 23:48 on
    // the FRIDAY, for a Saturday sunrise.
    const far = build({ reachById: new Map([[7, { driveMinutes: 330 }]]) });
    expect(far.rows[1].leave.time).toBe('23:48');
    expect(far.rows[1].leave.dayWord).toBe('Fri');
  });

  it('gives no departure at all when the drive or the event time is unknown', () => {
    // Two absences meaning two different things, both silence. The unmeasured drive is the normal
    // first-run state; the missing slot is a window the briefing carries no slot for.
    expect(build({ reachById: new Map() }).rows[0].leave).toBeNull();
    expect(build({ reachById: null }).rows[0].leave).toBeNull();
    // Windows 3 and 4 have scores but no slot in `DAYS`.
    expect(build().rows[3].leave).toBeNull();
  });
});

describe('buildLocationSheet lead, best, handoff and scope', () => {
  it('counts strong windows and states NO denominator', () => {
    // ⚠️ "N of the scored windows" was built and removed: §6's sweep bans counts of our own data
    // ("a fact about the database, not about tonight"), and "3 scored windows" is a count of
    // evaluation rows. What is left is a count of the sky. Four scored (3, 5, 2, 4), two at 4★+,
    // across four distinct dates — the away day included, because the span is what is on screen.
    expect(build().lead).toBe('The next 4 days here · 2 windows at 4★+');
  });

  it('says so when nothing reaches the bar', () => {
    // The only "don't bother" signal on the sheet. Reachable and worth having.
    const poor = build({
      scoreIndex: buildScoreIndex(rows([{ date: '2026-08-14', targetType: 'SUNSET', rating: 2 }])),
    });
    expect(poor.lead).toBe('The next 4 days here · none at 4★+');
  });

  it('⚠️ says NOTHING while the ratings are unknown', () => {
    // An unfetched or failed request is not evidence that nothing was rated — `scoresLoaded`'s own
    // rule, stated at its declaration. Without this the sheet reports our own network failure as a
    // complete, confident picture of an empty forecast.
    expect(build({ scoresKnown: false }).lead).toBeNull();
    expect(build({ scoresKnown: false }).rows[0].scoresKnown).toBe(false);
    expect(build().rows[0].scoresKnown).toBe(true);
  });

  it('singularises a lone window and a lone day', () => {
    const sheet = buildLocationSheet(SPOT, [WINDOWS[1]], {
      scoreIndex: SCORES, slotIndex: SLOTS, scoresKnown: true, todayStr: TODAY,
    });
    expect(sheet.lead).toBe('The next 1 day here · 1 window at 4★+');
  });

  it('marks the best window, earliest on a tie', () => {
    expect(build().bestKey).toBe('2026-08-15:SUNRISE');
    const tied = build({
      scoreIndex: buildScoreIndex(rows([
        { date: '2026-08-14', targetType: 'SUNSET', rating: 4 },
        { date: '2026-08-15', targetType: 'SUNRISE', rating: 4 },
      ])),
    });
    expect(tied.bestKey).toBe('2026-08-14:SUNSET');
  });

  it('claims no best when only one window was rated', () => {
    // A max over one is not a comparison — the rule the tide runs state as "a one-day run claims no
    // peak". The badge would otherwise assert a ranking that never happened.
    const one = build({
      scoreIndex: buildScoreIndex(rows([{ date: '2026-08-14', targetType: 'SUNSET', rating: 3 }])),
    });
    expect(one.bestKey).toBeNull();
    const two = build({
      scoreIndex: buildScoreIndex(rows([
        { date: '2026-08-14', targetType: 'SUNSET', rating: 3 },
        { date: '2026-08-15', targetType: 'SUNRISE', rating: 1 },
      ])),
    });
    expect(two.bestKey).toBe('2026-08-14:SUNSET');
  });

  it('hands the map the best-rated window', () => {
    expect(build().handoffKey).toBe('2026-08-15:SUNRISE');
  });

  it('⚠️ never hands the map an away window while a forecast one exists', () => {
    // A travel day's slots are collected and never evaluated, so opening the map there lands on a
    // date the pipeline skipped. The first window is the away one here and nothing is rated — the
    // exact fixture that separates the filter from its absence.
    const awayFirst = buildLocationSheet(SPOT, [
      { ...WINDOWS[0], away: true }, WINDOWS[1], WINDOWS[2],
    ], { slotIndex: SLOTS, scoresKnown: true, todayStr: TODAY });
    expect(awayFirst.handoffKey).toBe('2026-08-15:SUNRISE');
  });

  it('falls back to the first row when EVERY window is away', () => {
    // The map must still be offered — a footer that vanished exactly when the rest of the card is
    // emptiest would be the worst moment to withhold it.
    const allAway = buildLocationSheet(SPOT, WINDOWS.map((w) => ({ ...w, away: true })), {
      scoreIndex: SCORES, slotIndex: SLOTS, scoresKnown: true, todayStr: TODAY,
    });
    expect(allAway.handoffKey).toBe('2026-08-14:SUNSET');
  });

  it('falls back to the first forecast window when nothing is rated', () => {
    expect(build({ scoreIndex: null }).handoffKey).toBe('2026-08-14:SUNSET');
  });

  it('marks a place outside the scope, and NAMES which scope', () => {
    expect(build().outsideScope).toBe(false);
    const away = build({
      scopeRegionNames: ['Lake District'],
      origin: { id: 7, name: 'Lake District', baseName: 'Keswick' },
    });
    expect(away.outsideScope).toBe(true);
    // ⚠️ Never a bare "outside your plan". The scope means two things and only one is about
    // distance, so a Dales spot 45 min from a Keswick base wore the badge over "45 min from
    // Keswick" and read as a broken filter.
    expect(away.outsideLabel).toBe('outside Lake District');
    expect(build({ scopeRegionNames: ['Lake District'] }).outsideLabel).toBe('outside your 3h area');
  });

  it('⚠️ marks nothing when the scope is unknown OR empty', () => {
    // The badge claims a place is OUT of the plan; an unmeasured planning area is no evidence for
    // it — the direction `areaRegions` resolves an unmeasured region in. An EMPTY array is the same
    // claim: at home `scopeRegions` folds to `areaRegions`, which is empty whenever the catalogue
    // is, a state the sheet can be open across.
    expect(build({ scopeRegionNames: null }).outsideScope).toBe(false);
    expect(build({ scopeRegionNames: [] }).outsideScope).toBe(false);
    // A spot with no region cannot be outside a set of region names either.
    expect(buildLocationSheet({ id: 7, name: 'Bamburgh' }, WINDOWS, { scopeRegionNames: ['Lake District'] })
      .outsideScope).toBe(false);
  });

  it('resolves each rated row\'s confidence through the shared channel, at every horizon step', () => {
    // A region carrying no confidence at all → inferred from the horizon and CAPPED at medium,
    // which is `resolveConfidence`'s own rule: an inference never earns the top tier.
    const unconfident = buildSlotIndex([{
      date: '2026-08-14',
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{ slots: [{ locationId: 7, solarEventTime: '2026-08-14T19:41:00' }] }],
      }],
    }]);
    const at = (date) => buildLocationSheet(SPOT, [{ ...WINDOWS[0], date, key: `${date}:SUNSET` }], {
      scoreIndex: buildScoreIndex(rows([{ date, targetType: 'SUNSET', rating: 3 }])),
      slotIndex: unconfident, scoresKnown: true, todayStr: TODAY,
    }).rows[0].confidence;
    expect(at('2026-08-14')).toBe('medium'); // T+0, inferred and capped
    expect(at('2026-08-17')).toBe('medium'); // T+3, the last medium step
    expect(at('2026-08-18')).toBe('low'); // T+4, below the cap and therefore kept
  });

  it('survives an empty catalogue and an absent spot without throwing', () => {
    const empty = buildLocationSheet(null, null, {});
    expect(empty.rows).toEqual([]);
    expect(empty.lead).toBeNull();
    expect(empty.bestKey).toBeNull();
    expect(empty.handoffKey).toBeNull();
    expect(empty.name).toBe('');
    expect(empty.driveMinutes).toBeNull();
  });
});

/**
 * The M4 entry points' one translation (plan-matrix §6 M4.2).
 *
 * <p><b>What breaks if these fail.</b> The popup's field chips and its ranked spot cards speak the
 * briefing's vocabulary ({@code locationId}/{@code locationName}); this sheet's identity is
 * {@code id}/{@code name}. Lose the id in the crossing and the sheet falls back to its name key —
 * which is the exact defect an adversarial review caught in P8: a renamed location timed correctly
 * and rated "Not scored yet" under a heat field that still painted its star.
 */
/**
 * Increment §2's meta row (`docs/design/map-tab-v2/INCREMENT_sheet_and_tide.md`).
 *
 * <p><b>What breaks if these fail:</b> the map callout stops being a strict SUBSET of the sheet it
 * routes into, which is the whole reason routing the callout's clamped prose here is safe rather
 * than lossy. A missing meta row is not a cosmetic gap — it is the information the callout carried
 * and the sheet then did not.
 */
describe('buildLocationSheet — the map’s one added row (increment §2)', () => {
  const COASTAL = {
    id: 7,
    name: 'Bamburgh',
    locationType: ['SEASCAPE', 'LANDSCAPE'],
    bortleClass: 4,
    tideType: ['HIGH'],
  };

  const build = (location, windows = WINDOWS) => buildLocationSheet(SPOT, windows, {
    scoreIndex: SCORES, scoresKnown: true, todayStr: TODAY, location,
  });

  it('states subject tags, dark sky and coastal — the facts that lived only on the callout', () => {
    const meta = build(COASTAL).meta.map((m) => m.text);
    expect(meta).toContain('Landscape · Seascape');
    expect(meta).toContain('Dark sky 4, dark');
    expect(meta).toContain('Coastal, the tide matters here');
  });

  it('drops the "· dark" qualifier above the dark-sky threshold, matching the callout’s wording', () => {
    const meta = build({ ...COASTAL, bortleClass: 7 }).meta.map((m) => m.text);
    expect(meta).toContain('Dark sky 7');
    expect(meta).not.toContain('Dark sky 7, dark');
  });

  it('omits a fact rather than half-stating it — an unenriched sky is not a bright one', () => {
    const meta = build({ ...COASTAL, bortleClass: null }).meta.map((m) => m.text);
    expect(meta.some((t) => t.startsWith('Dark sky'))).toBe(false);
  });

  it('says nothing about the coast for an inland place', () => {
    const meta = build({ ...COASTAL, tideType: [] }).meta.map((m) => m.text);
    expect(meta).not.toContain('Coastal, the tide matters here');
  });

  it('is ABSENT, not blank, when no roster record was joined', () => {
    // Reachable: the roster and the briefing arrive over two independent fetches.
    expect(build(null).meta).toEqual([]);
    expect(buildLocationSheet(SPOT, WINDOWS, { todayStr: TODAY }).meta).toEqual([]);
  });

  it('carries the week’s topics once each, de-duplicated across windows', () => {
    const withTopics = WINDOWS.map((w, i) => ({
      ...w,
      badges: i < 2
        ? [{ type: 'METEOR', label: 'Perseids' }, { type: 'NLC', label: 'NLC season' }]
        : [{ type: 'METEOR', label: 'Perseids' }],
    }));
    const meta = buildLocationSheet(SPOT, withTopics, {
      scoreIndex: SCORES, scoresKnown: true, todayStr: TODAY, location: COASTAL,
    }).meta.map((m) => m.text);
    expect(meta.filter((t) => t === 'Perseids')).toHaveLength(1);
    expect(meta).toContain('NLC season');
  });

  it('withholds a day-scoped TIDE topic from an inland place — the callout’s own filter', () => {
    const withTide = WINDOWS.map((w) => ({
      ...w, badges: [{ type: 'KING_TIDE', label: 'King tide' }],
    }));
    const coastal = buildLocationSheet(SPOT, withTide, {
      scoresKnown: true, todayStr: TODAY, location: COASTAL,
    }).meta.map((m) => m.text);
    const inland = buildLocationSheet(SPOT, withTide, {
      scoresKnown: true, todayStr: TODAY, location: { ...COASTAL, tideType: [] },
    }).meta.map((m) => m.text);
    expect(coastal).toContain('King tide');
    expect(inland).not.toContain('King tide');
  });
});


/**
 * The window the reader ARRIVED on — increment §1's "the rest of THIS narrative", and §2's
 * "`◍ Show on map →` returns to the map at the current window".
 *
 * <p><b>What breaks if these fail:</b> a reader clicks the clamped prose for Tonight Sunset,
 * arrives, and finds Tonight Sunset's prose behind a closed disclosure while another window's sits
 * open — the three dots still leading nowhere without a second, unprompted click. Found by two
 * independent review lenses against the first cut, which carried no window through the handoff at
 * all.
 */
describe('buildLocationSheet — the focused window (increment §1/§2)', () => {
  const build = (focusWindowKey) => buildLocationSheet(SPOT, WINDOWS, {
    scoreIndex: SCORES, scoresKnown: true, todayStr: TODAY, focusWindowKey,
  });

  it('names the arrived-on window as the one to open', () => {
    expect(build('2026-08-14:SUNSET').focusKey).toBe('2026-08-14:SUNSET');
  });

  it('points the map action BACK at it, not at the best-rated window', () => {
    // Without this the sheet handed back its best-rated row: a reader who came from Tonight Sunset
    // was offered a different window entirely. `bestKey` is deliberately a DIFFERENT row here, so
    // the assertion cannot pass by coincidence.
    const sheet = build('2026-08-14:SUNSET');
    expect(sheet.handoffKey).toBe('2026-08-14:SUNSET');
    expect(sheet.bestKey).not.toBe('2026-08-14:SUNSET');
  });

  it('falls back to the ordinary rules when no window was named', () => {
    const sheet = build(null);
    expect(sheet.focusKey).toBeNull();
    // The pre-increment behaviour, unchanged: best-rated wins the handoff.
    expect(sheet.handoffKey).toBe(sheet.bestKey);
  });

  it('ignores a window this sheet does not contain', () => {
    // Reachable: the map browses further than the briefing renders (plan D-13), so a callout can
    // name a date with no row here. Degrading to the ordinary seeding beats opening nothing.
    const sheet = build('2027-01-01:SUNSET');
    expect(sheet.focusKey).toBeNull();
    expect(sheet.handoffKey).toBe(sheet.bestKey);
  });

  it('does not hand off to an AWAY window, even when it is the one named', () => {
    // `handoffRow`'s own rule: a travel day's slots are collected and never evaluated, so opening
    // the map there lands on a date the pipeline skipped.
    const away = WINDOWS.find((w) => w.key === '2026-08-17:SUNRISE');
    expect(away).toBeTruthy();
    expect(build(away.key).handoffKey).not.toBe(away.key);
  });
});

/**
 * The prose fallback — increment §2's "strict subset" property, on the one field §1 turned into a
 * hyperlink.
 */
describe('buildLocationSheet — the region-gloss fallback (increment §2)', () => {
  const GLOSS = buildRegionGlossIndex([{
    date: '2026-08-14',
    eventSummaries: [{
      targetType: 'SUNSET',
      regions: [{ regionName: 'Northumberland', glossHeadline: null, glossDetail: 'A settled coastal evening.' }],
    }],
  }]);

  const rowFor = (key, opts) => buildLocationSheet(SPOT, WINDOWS, {
    scoreIndex: SCORES, scoresKnown: true, todayStr: TODAY, ...opts,
  }).rows.find((r) => r.key === key);

  it('falls back to the region gloss where the location has no summary of its own', () => {
    // ⚠️ Without this the callout could show prose the sheet it opens cannot — the exact
    // information loss the meta row was added to prevent, on the one thing the reader clicked.
    const noSummary = buildScoreIndex(rows([
      { date: '2026-08-14', targetType: 'SUNSET', rating: 3, summary: null },
    ]));
    expect(rowFor('2026-08-14:SUNSET', { scoreIndex: noSummary, regionGlossIndex: GLOSS }).summary)
      .toBe('A settled coastal evening.');
  });

  it('names the region whose gloss is borrowed, and no region when the prose is the location’s own', () => {
    const noSummary = buildScoreIndex(rows([
      { date: '2026-08-14', targetType: 'SUNSET', rating: 3, summary: null },
    ]));
    expect(rowFor('2026-08-14:SUNSET', { scoreIndex: noSummary, regionGlossIndex: GLOSS }).summaryRegion)
      .toBe('Northumberland');
    expect(rowFor('2026-08-14:SUNSET', { regionGlossIndex: GLOSS }).summaryRegion).toBeNull();
  });

  it('prefers the location’s OWN summary over the region gloss', () => {
    expect(rowFor('2026-08-14:SUNSET', { regionGlossIndex: GLOSS }).summary)
      .toBe('High cloud thins after eight.');
  });

  it('stays null on an away day — nothing was forecast, so there is nothing to gloss', () => {
    expect(rowFor('2026-08-17:SUNRISE', { regionGlossIndex: GLOSS }).summary).toBeNull();
  });

  it('stays null when no gloss index was supplied at all', () => {
    const noSummary = buildScoreIndex(rows([
      { date: '2026-08-14', targetType: 'SUNSET', rating: 3, summary: null },
    ]));
    expect(rowFor('2026-08-14:SUNSET', { scoreIndex: noSummary }).summary).toBeNull();
  });
});
