import { describe, it, expect } from 'vitest';
import {
  buildEclipseIndex, buildScoreIndex, buildSlotIndex, buildTideAlignmentIndex, departureWithDay, eventInstantOf,
  indexByWindow, lightWindows, lookupForWindow, outsideLabel, slotVerdictOf, unratedSlotWord, windowsOf,
} from '../utils/locationSheet.js';

/** A journey with no walk recorded unless one is named. */
const trip = (driveMinutes, walkMinutes = null) => ({ driveMinutes, walkMinutes });

/**
 * The shared per-place index and formatting builders (`utils/locationSheet.js`): what the map's place card, Ask's "Plan
 * this" and Find read.
 *
 * <p>Fixtures are explicit UTC instants in the bare shape the backend serialises a {@code LocalDateTime} in, and every
 * date is a real BST one unless a test says otherwise — the suite runs on UTC, so a GMT fixture could not tell the UK
 * clock from the runner's.
 */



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
    tideShortfall: null,
    tideFitPhrase: 'high water, falling · HW 19:52 · 36m before sunset',
  };

  it('reads every tide-fit field off the window\'s fact, id-first — offsetMinutes/kind are not served and not indexed', () => {
    const idx = buildTideAlignmentIndex(daysWithTide(MATCH_SLOT));
    expect(lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET')).toEqual({
      aligned: true,
      good: true,
      state: 'HIGH',
      onTheLight: true,
      phrase: 'HW 19:52 · 36m before sunset',
      level: 0.94,
      direction: 'FALLING',
      shortfall: null,
      fitPhrase: 'high water, falling · HW 19:52 · 36m before sunset',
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
      tideFitPhrase: 'wants high water · low tide, rising at 16:52',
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
      tideFitPhrase: 'wants high water · mid tide, rising at 05:42',
    }));
    const entry = lookupForWindow(idx, 7, 'Bamburgh', '2026-08-14', 'SUNSET');
    expect(entry).not.toBeNull();
    expect(entry.aligned).toBe(false);
    expect(entry.onTheLight).toBeNull();
    expect(entry.phrase).toBeNull();
    expect(entry.fitPhrase).toBe('wants high water · mid tide, rising at 05:42');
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
      good: true,
      state: 'HIGH',
      onTheLight: null,
      phrase: null,
      level: null,
      direction: null,
      shortfall: null,
      fitPhrase: null,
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
        rating: 5, displayVerdict: null, triageReason: null, summary: 'Here.', fierySky: null, goldenHour: null, evaluatedAt: null, evaluationModel: null,
        goldenHourStart: null, goldenHourEnd: null, blueHourStart: null, blueHourEnd: null,
      });
  });

  it('discards a rating outside 1–5 rather than displaying it', () => {
    // The projector's own bounds. A 0 or a 6 would otherwise reach the ramp, which clamps,
    // and paint a rating the pipeline never produced.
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
   * Location-sheet superset plan, Phase 1: the two sky scores ride the same index as `rating`, so
   * they take the same discard rule — an out-of-range or non-integer value never reaches
   * the card, which would otherwise word a reading nothing produced.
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
  const ruledOut = { displayVerdict: 'STAND_DOWN', rating: null, triageReason: 'HIGH_CLOUD' };

  it('says "Poor" only for a score row the weather ruled out', () => {
    expect(unratedSlotWord(ruledOut, null)).toBe('Poor');
  });

  it.each([
    ['a tide stand-down', { ...ruledOut, triageReason: 'TIDE_MISALIGNED' }, null],
    ['a row with no reason', { ...ruledOut, triageReason: null }, null],
    ['the briefing slot alone', null, { displayVerdict: 'STAND_DOWN' }],
    ['an UNRATED slot', null, { displayVerdict: 'UNRATED' }],
  ])('says "Not rated", never "Poor", for %s', (_, score, slot) => {
    expect(unratedSlotWord(score, slot)).toBe('Not rated');
  });

  it('keeps "Not scored yet" for AWAITING, null, a legacy row and any word it does not know', () => {
    // Unknown never claims more than it knew — including a rated word on a row whose rating the
    // index discarded as out of bounds.
    for (const v of ['AWAITING', null, undefined, '', 'WORTH_IT', 'MAYBE', 'SOMETHING_NEW']) {
      expect(unratedSlotWord(v == null ? null : { displayVerdict: v }, null)).toBe('Not scored yet');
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

describe('lightWindows: UK clock times, ordered by the event side', () => {
  const entry = (date, targetType, fields) => lookupForWindow(
    buildScoreIndex(rows([{ date, targetType, rating: 3, ...fields }])), 7, 'Bamburgh', date, targetType,
  );
  const lightOf = (date, targetType, fields) => lightWindows(entry(date, targetType, fields), targetType);

  it('⚠️ formats to UK time, golden then blue at sunset and blue then golden at sunrise', () => {
    expect(lightWindows(lookupForWindow(SCORES, 7, 'Bamburgh', '2026-08-14', 'SUNSET'), 'SUNSET')).toEqual([
      { label: 'golden', range: '19:57–20:41' },
      { label: 'blue', range: '20:41–21:26' },
    ]);
    expect(lightWindows(lookupForWindow(SCORES, 7, 'Bamburgh', '2026-08-15', 'SUNRISE'), 'SUNRISE')).toEqual([
      { label: 'blue', range: '04:52–05:38' },
      { label: 'golden', range: '05:38–06:22' },
    ]);
  });

  it('⚠️ prints nothing for a window served without one', () => {
    expect(lightOf('2026-08-15', 'SUNSET', {})).toBeNull();
  });

  it('⚠️ drops a window whose boundary is a non-blank string that will not parse', () => {
    expect(lightOf('2026-08-14', 'SUNSET', {
      goldenHourStart: 'not-a-date', goldenHourEnd: '2026-08-14T19:41:00',
      blueHourStart: '2026-08-14T19:41:00', blueHourEnd: '2026-08-14T20:26:00',
    })).toEqual([{ label: 'blue', range: '20:41–21:26' }]);
  });

  it('⚠️ converts on a GMT date too — not a constant +1 hour', () => {
    expect(lightOf('2026-01-15', 'SUNSET', {
      goldenHourStart: '2026-01-15T15:20:00', goldenHourEnd: '2026-01-15T16:04:00',
      blueHourStart: '2026-01-15T16:04:00', blueHourEnd: '2026-01-15T16:47:00',
    })).toEqual([
      { label: 'golden', range: '15:20–16:04' },
      { label: 'blue', range: '16:04–16:47' },
    ]);
  });

  it('⚠️ prints one window when only the other is served — never half of one', () => {
    expect(lightOf('2026-08-14', 'SUNSET', {
      goldenHourStart: '2026-08-14T18:57:00', blueHourStart: '2026-08-14T19:41:00', blueHourEnd: '2026-08-14T20:26:00',
    })).toEqual([{ label: 'blue', range: '20:41–21:26' }]);
  });
});

describe('eventInstantOf: this place\'s own sunrise or sunset, off its light boundaries', () => {
  const row = {
    blueHourStart: 'bs', blueHourEnd: 'be', goldenHourStart: 'gs', goldenHourEnd: 'ge',
  };

  it('reads the shared boundary for each side, with the twin as the fallback', () => {
    expect(eventInstantOf(row, 'SUNRISE')).toBe('be');
    expect(eventInstantOf(row, 'SUNSET')).toBe('ge');
    expect(eventInstantOf({ goldenHourStart: 'gs' }, 'SUNRISE')).toBe('gs');
    expect(eventInstantOf({ blueHourStart: 'bs' }, 'SUNSET')).toBe('bs');
    expect(eventInstantOf({}, 'SUNSET')).toBeNull();
    expect(eventInstantOf(null, 'SUNSET')).toBeNull();
  });
});

describe('departureWithDay: from THIS location\'s own event time', () => {
  it('computes the departure and names no day for an ordinary drive', () => {
    // 20:41 BST − 1h6 − 20 min = 19:15.
    expect(departureWithDay('2026-08-14T19:41:00', trip(66))).toMatchObject({ time: '19:15', dayWord: null });
    expect(departureWithDay('2026-08-15T04:38:00', trip(66))).toMatchObject({ time: '04:12', dayWord: null });
  });

  it('⚠️ names the previous day for a drive search can now reach', () => {
    // 05:38 BST − 5h30 − 20 min = 23:48 on the FRIDAY, for a Saturday sunrise.
    expect(departureWithDay('2026-08-15T04:38:00', trip(330))).toMatchObject({ time: '23:48', dayWord: 'Fri' });
  });

  it('gives no departure when the drive or the event time is unknown', () => {
    expect(departureWithDay('2026-08-14T19:41:00', trip(null))).toBeNull();
    expect(departureWithDay(null, trip(66))).toBeNull();
  });
});

describe('outsideLabel: the badge names its own scope', () => {
  it('names the planning area at home and the origin\'s region away', () => {
    expect(outsideLabel(null)).toBe('outside your 3h area');
    expect(outsideLabel({ name: 'Lake District' })).toBe('outside Lake District');
  });
});
