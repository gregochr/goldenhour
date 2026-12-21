import { describe, it, expect } from 'vitest';
import {
  buildWindowSpots, compareSpots, readableInkOn, spotBadgeStyle, spotOrderStatement,
} from '../utils/windowFirstSpots.js';
import { rampFor } from '../utils/scoreRamp.js';
import { factsOf } from './tideFactsFixture.js';

// F4a: the ramp is theme-keyed; these tests pin the dark ramp, byte for byte as before.
const rampHex = rampFor('dark').hex;

/** A briefing slot as the payload carries one. */
function slot(overrides = {}) {
  return {
    locationId: 1,
    locationName: 'Bamburgh Castle',
    claudeRating: 4,
    canopy: false,
    ...overrides,
  };
}

/**
 * An event summary with one region holding the given slots.
 *
 * <p>It carries a {@code solarEventTime} of its OWN, and that is not decoration: an event summary
 * really has one ({@code briefingDisplay.getEventTime} falls back to it), so a fixture without it
 * could not tell a descriptor reading the slot's time from one reading the window's. The two
 * differ by an hour here, which is far more than the tens of minutes real geography produces —
 * a fixture's job is to be unmistakable, not typical.
 */
function summary(slots, regionName = 'Northumberland & Tyneside', tideFacts = factsOf(slots)) {
  return {
    targetType: 'SUNSET',
    solarEventTime: '2026-08-14T19:00:00',
    regions: [{ regionName, slots }],
    unregioned: [],
    // Tide is served per window beside the slots, not on them (window-tide-facts-plan.md). By
    // default the fixture states a slot's tide once, on the slot, and serves the same facts.
    window: tideFacts.length > 0 ? { tideFacts } : undefined,
  };
}

/** WCAG relative luminance of `#RRGGBB`, so the contrast assertions are independent of the source. */
function luminance(hex) {
  const ch = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('buildWindowSpots', () => {
  it('carries the slot\'s served sky, and null for a slot with no weather (SK2)', () => {
    const spots = buildWindowSpots(summary([
      slot({ locationId: 1, locationName: 'A', sky: 'CLEAR' }),
      slot({ locationId: 2, locationName: 'B' }),
    ]), new Map());
    expect(spots.find((s) => s.locationName === 'A').sky).toBe('CLEAR');
    expect(spots.find((s) => s.locationName === 'B').sky).toBeNull();
  });

  it('carries the name, region and rating each card renders', () => {
    const [s] = buildWindowSpots(summary([slot()]), new Map());
    expect(s).toMatchObject({
      locationId: 1,
      locationName: 'Bamburgh Castle',
      regionName: 'Northumberland & Tyneside',
      rating: 4,
    });
  });

  it('carries THIS location\'s own event time, never the summary\'s', () => {
    // Not the window's time. Sunrise spans tens of minutes across the roster and `leaveBy` is
    // advice to one person driving to one place, so the descriptor has to hold the slot's own
    // instant rather than let the card reach for the header's. The summary fixture carries
    // 19:00 and the slot 03:40, so a fallback to `eventSummary.solarEventTime` — the exact
    // shortcut `getEventTime` already offers — fails here rather than passing unnoticed.
    const [s] = buildWindowSpots(summary([slot({ solarEventTime: '2026-08-14T03:40:00' })]), new Map());
    expect(s.solarEventTime).toBe('2026-08-14T03:40:00');
  });

  it('leaves the event time null rather than falling back to the summary\'s', () => {
    // The degrade and the anti-fallback in one: the summary HAS a time here, so anything that
    // reached for it would return 19:00 where the contract is silence. Null rather than
    // undefined, because a descriptor that omitted the key would make the absence invisible.
    expect(buildWindowSpots(summary([slot()]), new Map())[0].solarEventTime).toBeNull();
  });

  it('joins per-user reach on the location id', () => {
    const reach = new Map([[1, { driveMinutes: 66, distanceMiles: 47 }]]);
    const [s] = buildWindowSpots(summary([slot()]), reach);
    expect(s.driveMinutes).toBe(66);
    expect(s.distanceMiles).toBe(47);
  });

  it('copies the drive point name onto the spot when the reach entry has one, and no key when it has none', () => {
    const reach = new Map([[1, { driveMinutes: 80, distanceMiles: 20, driveTo: 'Glenridding' }]]);
    expect(buildWindowSpots(summary([slot()]), reach)[0].driveTo).toBe('Glenridding');
    const plain = new Map([[1, { driveMinutes: 80, distanceMiles: 20 }]]);
    expect(buildWindowSpots(summary([slot()]), plain)[0]).not.toHaveProperty('driveTo');
  });

  it('leaves reach null when this location is not in the reach payload', () => {
    // The gap is real: reach covers the ENABLED roster, and a briefing cached before a location
    // was disabled still carries its slot.
    const [s] = buildWindowSpots(summary([slot()]), new Map([[99, { driveMinutes: 10 }]]));
    expect(s.driveMinutes).toBeNull();
    expect(s.distanceMiles).toBeNull();
  });

  it('leaves reach null for a slot cached before slots carried a location id', () => {
    // The join key is the id and the reach contract has no name at all, so a null id joins to
    // nothing. It must not fall through to a name match, which would be a second join rule.
    const [s] = buildWindowSpots(
      summary([slot({ locationId: null })]),
      new Map([[1, { driveMinutes: 66, distanceMiles: 47 }]]),
    );
    expect(s.locationId).toBeNull();
    expect(s.driveMinutes).toBeNull();
    expect(s.key).toBe('Bamburgh Castle');
  });

  it('survives a reach map that has not arrived yet', () => {
    expect(buildWindowSpots(summary([slot()]), undefined)[0].driveMinutes).toBeNull();
    expect(buildWindowSpots(summary([slot()]), null)[0].distanceMiles).toBeNull();
  });

  describe('the far mark', () => {
    const withDrive = (driveMinutes) => new Map([[1, { driveMinutes, distanceMiles: 20 }]]);

    it('marks a drive past today\'s default and not one exactly on it', () => {
      // The mark is measured against the DEFAULT tier, not the selected one — against the
      // selection it could never fire, because the gate has already removed anything past it.
      expect(buildWindowSpots(summary([slot()]), withDrive(46), 45)[0].far).toBe(true);
      expect(buildWindowSpots(summary([slot()]), withDrive(45), 45)[0].far).toBe(false);
      expect(buildWindowSpots(summary([slot()]), withDrive(44), 45)[0].far).toBe(false);
    });

    it('marks nothing when this user has no drive times', () => {
      // Rule 1: unknown is not out of reach. Marking it far would tint a card on a distance
      // nobody measured, which is the normal first-run state.
      expect(buildWindowSpots(summary([slot()]), new Map(), 45)[0].far).toBe(false);
    });

    it('marks nothing when no default was supplied', () => {
      // The parameter defaults to null so a caller with no lens gets no mark rather than one at
      // some assumed distance — the same rule the gate follows.
      expect(buildWindowSpots(summary([slot()]), withDrive(500))[0].far).toBe(false);
    });
  });

  describe('the slot population, which must match the header star\'s', () => {
    it('drops a canopy slot from a window that also has sky slots', () => {
      // A woodland GO means heavy cloud and mist — the opposite claim. Its 5★ beside a coast's 4★
      // would put two opposite meanings in one badge, and it would out-rank the header's own
      // `best N★`, which the projector computes over non-canopy slots.
      const spots = buildWindowSpots(summary([
        slot({ locationId: 1, locationName: 'Bamburgh Castle', claudeRating: 4 }),
        slot({ locationId: 2, locationName: 'Cragside Wood', claudeRating: 5, canopy: true }),
      ]), new Map());
      expect(spots.map((s) => s.locationName)).toEqual(['Bamburgh Castle']);
    });

    it('keeps canopy slots when every slot in the window is one', () => {
      // Mirrors the projector's fallback: an all-canopy window reports its own slots rather than
      // nothing, so the strip must not be empty where the header shows a star.
      const spots = buildWindowSpots(summary([
        slot({ locationId: 2, locationName: 'Cragside Wood', claudeRating: 5, canopy: true }),
      ]), new Map());
      expect(spots.map((s) => s.locationName)).toEqual(['Cragside Wood']);
    });

    it('keys the all-canopy fallback on presence, not on whether a sky slot is rated', () => {
      // The difference is an ordinary misty sunrise: the fog that leaves every sky slot unrated is
      // the same fog that scores the wood well. Rated-keyed, that morning hands the window to the
      // wood — so an unrated sky slot must still suppress the canopy one.
      const spots = buildWindowSpots(summary([
        slot({ locationId: 1, locationName: 'Blyth Beach', claudeRating: null }),
        slot({ locationId: 2, locationName: 'Cragside Wood', claudeRating: 5, canopy: true }),
      ]), new Map());
      expect(spots.map((s) => s.locationName)).toEqual(['Blyth Beach']);
    });

    it('ignores unregioned slots, which are never scored and have no region to name', () => {
      const es = summary([slot()]);
      es.unregioned = [slot({ locationId: 9, locationName: 'Nowhere in particular' })];
      expect(buildWindowSpots(es, new Map()).map((s) => s.locationName)).toEqual(['Bamburgh Castle']);
    });

    it.each([[0], [6], [null], [undefined]])('discards a rating of %s, as the projector does', (rating) => {
      // Out of 1–5. The header star refuses these, and a badge printing one would let a value be
      // both rejected and displayed.
      const [s] = buildWindowSpots(summary([slot({ claudeRating: rating })]), new Map());
      expect(s.rating).toBeNull();
    });

    it.each([[1], [5]])('keeps a rating of %s, which is inside the bounds', (rating) => {
      expect(buildWindowSpots(summary([slot({ claudeRating: rating })]), new Map())[0].rating)
        .toBe(rating);
    });
  });

  describe('the tide facts (tide-plan-card-plan.md C1)', () => {
    it('copies the three served tide fields onto a coastal, aligned spot', () => {
      const [s] = buildWindowSpots(summary([
        slot({ tideState: 'HIGH', tideAligned: true, tideAlignmentQuality: 0.82 }),
      ]), new Map());
      expect(s.tideState).toBe('HIGH');
      expect(s.tideAligned).toBe(true);
      expect(s.tideQuality).toBe(0.82);
    });

    it('reads a coastal spot whose served match is absent as tideAligned null, not false (F0)', () => {
      const [s] = buildWindowSpots(summary([slot({ tideState: 'HIGH' })]), new Map());
      expect(s.tideState).toBe('HIGH');
      expect(s.tideAligned).toBeNull();
    });

    it('leaves all three null for an inland spot, which carries no tideState at all', () => {
      // `TideInfo.tideAligned` is a primitive `boolean` and defaults to `false` when the slot has
      // no tide facts at all (`TideInfo.NONE`) — so an inland spot with no `tideState` must not
      // copy that `false` through as a mismatch. Coastal is `tideState != null` (§1 #1, §5 #5).
      const [s] = buildWindowSpots(summary([
        slot({ tideState: null, tideAligned: false, tideAlignmentQuality: null }),
      ]), new Map());
      expect(s.tideState).toBeNull();
      expect(s.tideAligned).toBeNull();
      expect(s.tideQuality).toBeNull();
    });

    it('reads a coastal miss as tideAligned: false, not null', () => {
      const [s] = buildWindowSpots(summary([
        slot({ tideState: 'LOW', tideAligned: false, tideAlignmentQuality: null }),
      ]), new Map());
      expect(s.tideState).toBe('LOW');
      expect(s.tideAligned).toBe(false);
      expect(s.tideQuality).toBeNull();
    });

    it('reads a matched slot with a null quality — C0\'s own documented cache-staleness case', () => {
      // C0's phase log: a `daily_briefing_cache` payload written before C0 can read
      // `tideAligned: true` with a null `tideAlignmentQuality` until the next build.
      const [s] = buildWindowSpots(summary([
        slot({ tideState: 'MID', tideAligned: true, tideAlignmentQuality: null }),
      ]), new Map());
      expect(s.tideAligned).toBe(true);
      expect(s.tideQuality).toBeNull();
    });

    it('defaults every field absent from the slot to null, never to a falsy primitive', () => {
      const [s] = buildWindowSpots(summary([slot()]), new Map());
      expect(s.tideState).toBeNull();
      expect(s.tideAligned).toBeNull();
      expect(s.tideQuality).toBeNull();
    });
  });

  describe('tide comes from the window\'s served facts, not the slot (window-tide-facts-plan.md)', () => {
    const FACT = {
      locationId: 1, locationName: 'Bamburgh Castle', tideState: 'HIGH', tideAligned: true,
      tideAlignmentQuality: 0.7,
    };

    it('copies the tide from the fact when the slot carries none', () => {
      const [s] = buildWindowSpots(summary([slot()], undefined, [FACT]), new Map());
      expect(s.tideState).toBe('HIGH');
      expect(s.tideAligned).toBe(true);
      expect(s.tideQuality).toBe(0.7);
    });

    it('prefers the fact over a contradicting slot (the slot is not a source)', () => {
      const [s] = buildWindowSpots(summary(
        [slot({ tideState: 'LOW', tideAligned: false, tideAlignmentQuality: null })], undefined, [FACT],
      ), new Map());
      expect([s.tideState, s.tideAligned, s.tideQuality]).toEqual(['HIGH', true, 0.7]);
    });

    it('gives a slot with no fact no tide at all, whatever the slot carries', () => {
      const [s] = buildWindowSpots(summary(
        [slot({ tideState: 'HIGH', tideAligned: true, tideAlignmentQuality: 0.9 })], undefined, [],
      ), new Map());
      expect([s.tideState, s.tideAligned, s.tideQuality]).toEqual([null, null, null]);
    });

    it('does not make a spot of a fact with no slot: the population still comes from slots', () => {
      const spots = buildWindowSpots(summary(
        [slot({ locationId: 5, locationName: 'Elsewhere' })], undefined, [FACT],
      ), new Map());
      expect(spots.map((s) => s.locationName)).toEqual(['Elsewhere']);
      expect(spots[0].tideState).toBeNull();
    });

    it('mixes per spot: one location has a fact, its neighbour does not', () => {
      const spots = buildWindowSpots(summary(
        [slot(), slot({ locationId: 2, locationName: 'Craster' })], undefined, [FACT],
      ), new Map());
      const byName = Object.fromEntries(spots.map((s) => [s.locationName, s.tideState]));
      expect(byName).toEqual({ 'Bamburgh Castle': 'HIGH', Craster: null });
    });

    it('joins by name when the slot has no id (a legacy slot)', () => {
      const [s] = buildWindowSpots(summary(
        [slot({ locationId: undefined })], undefined, [{ ...FACT, locationId: undefined }],
      ), new Map());
      expect(s.tideAligned).toBe(true);
    });

    it('reads a coastal miss fact as tideAligned false, not null', () => {
      const [s] = buildWindowSpots(summary(
        [slot()], undefined, [{ ...FACT, tideState: 'LOW', tideAligned: false, tideAlignmentQuality: undefined }],
      ), new Map());
      expect([s.tideState, s.tideAligned, s.tideQuality]).toEqual(['LOW', false, null]);
    });
  });

  it('returns an empty list for a window whose regions carry no slots', () => {
    // Not hypothetical — this is exactly what the local briefing serves, and the card must then
    // render neither strip nor footer.
    expect(buildWindowSpots(summary([]), new Map())).toEqual([]);
    expect(buildWindowSpots({ regions: [] }, new Map())).toEqual([]);
    expect(buildWindowSpots(null, new Map())).toEqual([]);
    expect(buildWindowSpots(undefined, undefined)).toEqual([]);
  });

  it('flattens every region into one strip, in ranked order', () => {
    const es = {
      regions: [
        { regionName: 'The Dales', slots: [slot({ locationId: 7, locationName: 'Malham Cove', claudeRating: 2 })] },
        { regionName: 'The Lakes', slots: [slot({ locationId: 10, locationName: 'Buttermere', claudeRating: 4 })] },
      ],
    };
    expect(buildWindowSpots(es, new Map()).map((s) => s.locationName))
      .toEqual(['Buttermere', 'Malham Cove']);
  });
});

describe('compareSpots', () => {
  const s = (rating, driveMinutes, locationName) => ({ rating, driveMinutes, locationName });

  it('puts the higher rating first', () => {
    expect([s(3, 10, 'a'), s(5, 90, 'b')].sort(compareSpots).map((x) => x.locationName))
      .toEqual(['b', 'a']);
  });

  it('breaks an equal rating on the shorter drive', () => {
    expect([s(4, 90, 'a'), s(4, 20, 'b')].sort(compareSpots).map((x) => x.locationName))
      .toEqual(['b', 'a']);
  });

  it('breaks an equal rating and drive on the name, so the order is total', () => {
    expect([s(4, 20, 'Simonside'), s(4, 20, 'Bamburgh')].sort(compareSpots).map((x) => x.locationName))
      .toEqual(['Bamburgh', 'Simonside']);
  });

  it('sorts an unrated spot below every rated one', () => {
    // Unknown is not good. A spot nothing has looked at must not lead a strip over a 1★.
    expect([s(null, 5, 'a'), s(1, 90, 'b')].sort(compareSpots).map((x) => x.locationName))
      .toEqual(['b', 'a']);
  });

  it('sorts a spot with no drive time below one that has any drive time', () => {
    // The mirror rule: absence means "unknown, never out of reach", so it cannot read as "nearest".
    expect([s(4, null, 'a'), s(4, 140, 'b')].sort(compareSpots).map((x) => x.locationName))
      .toEqual(['b', 'a']);
  });
});

describe('spotOrderStatement', () => {
  it('names both keys when both fire', () => {
    expect(spotOrderStatement([{ rating: 4, driveMinutes: 20 }]))
      .toBe('Ranked by rating, then drive time.');
  });

  it('drops drive time when no spot has one', () => {
    // The normal first-run state — no home postcode, so no drive times at all. Naming a key that
    // never fired would describe a ranking that did not happen.
    expect(spotOrderStatement([{ rating: 4, driveMinutes: null }])).toBe('Ranked by rating.');
  });

  it('drops rating when nothing in the window is rated', () => {
    expect(spotOrderStatement([{ rating: null, driveMinutes: 20 }])).toBe('Ranked by drive time.');
  });

  it('claims no ranking at all when neither key fires', () => {
    // Both absent is a real state: an unevaluated briefing read by a user with no home postcode.
    // The order is then purely alphabetical, and the footer has to say so.
    expect(spotOrderStatement([{ rating: null, driveMinutes: null }])).toBe('Listed alphabetically.');
    expect(spotOrderStatement([])).toBe('Listed alphabetically.');
  });

  it('names a key that only one spot in the window carries', () => {
    expect(spotOrderStatement([{ rating: null, driveMinutes: null }, { rating: 2, driveMinutes: null }]))
      .toBe('Ranked by rating.');
  });
});

describe('the rating badge', () => {
  it.each([1, 2, 3, 4, 5])('prints %s★ readably — at least 4.5:1, the AA floor for 10px type', (rating) => {
    // The whole reason `readableInkOn` is computed rather than tabulated: the dark ramp's luminance
    // climbs from 1★ to 5★, so NO single ink clears AA on all five steps. Dark ink fails 1★, 2★ and
    // 3★; the light one fails 4★ and 5★.
    const { background, color } = spotBadgeStyle(rating, rampFor('dark'));
    expect(background).toBe(rampHex(rating));
    expect(contrast(background, color)).toBeGreaterThanOrEqual(4.5);
  });

  it('takes its fill from the score ramp, the app\'s single colour language', () => {
    // D2, the P5 half: a badge and the heat field beneath it mean the same thing by the same
    // colour. The ramp owns the stops (v1's separate marker palette is gone entirely, so there is no second table
    // left to disagree with), and the badge is theme-keyed: the light ramp's 5★ is a different colour.
    expect(spotBadgeStyle(5, rampFor('dark')).background).toBe(rampFor('dark').hex(5));
    expect(spotBadgeStyle(5, rampFor('dark')).background).not.toBe(rampFor('light').hex(5));
    expect(spotBadgeStyle(1, rampFor('dark')).background).toBe('#2B3A4B');
  });

  it('picks the light ink exactly where the dark one would fail', () => {
    // The flip lands between 2.8★ and 3★ on this ramp since the 3★ warm amendment (3★ is the first warm stop, a saturated
    // gold that takes white at only 3.03 and the dark ink at 5.89). Pinned per step rather than as a rule,
    // because a palette edit moves the flip first.
    expect(spotBadgeStyle(1, rampFor('dark')).color).toBe('#FFFFFF');
    expect(spotBadgeStyle(2, rampFor('dark')).color).toBe('#FFFFFF');
    expect(spotBadgeStyle(3, rampFor('dark')).color).toBe('#0F172A');
    expect(spotBadgeStyle(4, rampFor('dark')).color).toBe('#0F172A');
    expect(spotBadgeStyle(5, rampFor('dark')).color).toBe('#0F172A');
  });

  it('would fail AA at 3★ in white, which is why the dark ink is used there', () => {
    // The step the flip turns on: 3★ is a saturated gold, so white measures under 4.5 (3.03) and the
    // dark ink is the only answer. Stated as arithmetic so a retuned stop fails here with its own reason.
    expect(contrast(rampHex(3), '#FFFFFF')).toBeLessThan(4.5);
    expect(contrast(rampHex(3), '#0F172A')).toBeGreaterThanOrEqual(4.5);
  });

  it('renders no badge at all for an unrated spot', () => {
    // Not a grey placeholder: an unrated spot is one nothing has looked at, which is a different
    // statement from a poor one — the same rule that omits the header's star.
    expect(spotBadgeStyle(null, rampFor('dark'))).toBeNull();
    expect(spotBadgeStyle(undefined, rampFor('dark'))).toBeNull();
    expect(spotBadgeStyle(0, rampFor('dark'))).toBeNull();
  });

  it('renders no badge outside 1–5, where the ramp itself would clamp', () => {
    // The gate that had to be written out when the fill moved to the ramp. `RATING_COLOURS` was a
    // five-key table and answered `undefined` here; `rampHex` clamps, so without this a 6 would
    // paint the 5★ green and a 0 the 1★ red — both a claim nothing measured.
    expect(spotBadgeStyle(6, rampFor('dark'))).toBeNull();
    expect(spotBadgeStyle(-1, rampFor('dark'))).toBeNull();
  });

  it('renders no badge for a fractional rating the star glyph cannot print', () => {
    // The card prints `${rating}★`, so a 2.5 would read "2.5★" beside four whole stars. The table
    // gave the same answer by accident; the ramp interpolates, so it now has to be said.
    expect(spotBadgeStyle(2.5, rampFor('dark'))).toBeNull();
  });

  it('derives the ink rather than tabulating five pairs', () => {
    // A local table would let a ramp edit drop a step below AA in silence. The two extremes prove
    // the function is doing contrast arithmetic and not a lookup.
    expect(readableInkOn('#FFFFFF')).toBe('#0F172A');
    expect(readableInkOn('#000000')).toBe('#FFFFFF');
  });
});
