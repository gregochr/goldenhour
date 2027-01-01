/**
 * Tests for `utils/mapCallout.js` — the Map tab selection callout's pure logic (map-tab-v2-plan.md
 * §3 P9, `docs/design/map-tab-v2/README.md` §7).
 *
 * Covers: the facts row's `reachMeasured` discipline (drive/miles/leave-by/dark-sky, each independently gated); the
 * midnight-crossing leave-by rule's both branches; the tide-topic type-map filter; the docked place panel's width, pan
 * and fit padding; and the region-gloss index join. The phone sheet's geometry is `placeSheet.test.js`'s.
 */
import { describe, it, expect } from 'vitest';
import { SETUP_MINUTES } from '../utils/leaveBy.js';
import {
  buildRegionGlossIndex, calloutFacts, calloutLeaveBy, filterCalloutTopics, isCoastalTidalLocation,
  ASK_DOCK_WIDTHS, panelFitPadding, placePanelBesideAsk, placePanelNarrow, placePanelPan, placePanelWidth,
  regionGlossFor,
} from '../utils/mapCallout.js';
// Imported from its DEFINING module — `mapCallout.js` re-exports only the two names that had
// importers before the split; see that line's own note.
import { regionGlossEntry } from '../utils/regionGloss.js';

/** A journey with no walk recorded unless one is named. */
const trip = (driveMinutes, walkMinutes = null) => ({ driveMinutes, walkMinutes });

describe('calloutLeaveBy', () => {
  it('is null when the drive is unmeasured', () => {
    expect(calloutLeaveBy('2026-06-15T04:30:00Z', trip(null))).toBeNull();
    expect(calloutLeaveBy('2026-06-15T04:30:00Z', trip(undefined))).toBeNull();
  });

  it('is null when the event time is absent', () => {
    expect(calloutLeaveBy(null, trip(60))).toBeNull();
  });

  it('carries no day word when the departure shares the event\'s UK day', () => {
    // 04:30 UTC on 15 June = 05:30 BST; a 60-minute drive + 20 setup leaves 03:50 BST, same day.
    const leave = calloutLeaveBy('2026-06-15T04:30:00Z', trip(60));
    expect(leave).not.toBeNull();
    expect(leave.dayWord).toBeNull();
  });

  it('marks the day when the departure crosses midnight (never wraps silently)', () => {
    // 00:30 UTC on 15 June = 01:30 BST; a 100-minute drive + 20 setup (2h total) leaves 23:30 BST
    // on the 14th — the prototype's `m2hm` would silently wrap that to "23:30" with no day marker
    // at all (plan §4.12's own ban); this rule marks it instead of suppressing it.
    const leave = calloutLeaveBy('2026-06-15T00:30:00Z', trip(100));
    expect(leave).not.toBeNull();
    expect(leave.time).toBe('23:30');
    expect(leave.dayWord).not.toBeNull();
    expect(typeof leave.dayWord).toBe('string');
  });
});

describe('calloutFacts', () => {
  it('omits Drive AND Leave by entirely when the drive is unmeasured', () => {
    const facts = calloutFacts({ journey: trip(null), bortleClass: 3 });
    expect(facts.map((f) => f.key)).toEqual(['dark']);
  });

  it('shows a bare duration when miles are unknown (an away origin)', () => {
    const facts = calloutFacts({ journey: trip(95), distanceMiles: null });
    const drive = facts.find((f) => f.key === 'drive');
    // No trailing "· N mi" clause at all — not merely "not a match", since "min" itself contains
    // the substring "mi" and would falsely pass a bare `/mi/` check.
    expect(drive.value).toBe('1h 35min');
    expect(drive.value).not.toContain('·');
  });

  it('appends straight-line miles only when they are known (home origin)', () => {
    const facts = calloutFacts({ journey: trip(95), distanceMiles: 42 });
    const drive = facts.find((f) => f.key === 'drive');
    expect(drive.value).toBe('1h 35min · 42 mi');
  });

  it('names the drive point the minutes are to, and drops the miles measured to the pin', () => {
    const facts = calloutFacts({ journey: trip(80), distanceMiles: 20, driveTo: 'Glenridding' });
    expect(facts.find((f) => f.key === 'drive').value).toBe('1h 20min to Glenridding');
  });

  it('names the drive point under an away origin too (no miles there anyway)', () => {
    const facts = calloutFacts({ journey: trip(45), distanceMiles: null, driveTo: 'Glenridding' });
    expect(facts.find((f) => f.key === 'drive').value).toBe('45 min to Glenridding');
  });

  it('keeps the Leave-by fact beside a drive point, and says nothing of it when the drive is unmeasured', () => {
    const named = calloutFacts({ journey: trip(60), driveTo: 'Glenridding', eventTimeIso: '2026-06-15T04:30:00Z' });
    expect(named.map((f) => f.key)).toEqual(['drive', 'leave']);
    expect(calloutFacts({ journey: trip(null), driveTo: 'Glenridding' })).toEqual([]);
    expect(calloutFacts({ journey: trip(60), driveTo: 'Glenridding', past: true })).toEqual([]);
  });

  it('adds a Leave-by fact only when BOTH the drive and the event time are known', () => {
    const withTime = calloutFacts({ journey: trip(60), eventTimeIso: '2026-06-15T04:30:00Z' });
    expect(withTime.some((f) => f.key === 'leave')).toBe(true);
    const withoutTime = calloutFacts({ journey: trip(60), eventTimeIso: null });
    expect(withoutTime.some((f) => f.key === 'leave')).toBe(false);
  });

  it('marks the dark-sky fact when the Bortle class is at or below the threshold', () => {
    const dark = calloutFacts({ journey: trip(null), bortleClass: 3 });
    expect(dark.find((f) => f.key === 'dark').value).toBe('3 · dark');
  });

  it('does not claim dark-sky above the threshold', () => {
    const notDark = calloutFacts({ journey: trip(null), bortleClass: 7 });
    expect(notDark.find((f) => f.key === 'dark').value).toBe('7');
  });

  it('omits the dark-sky fact when the Bortle class is unknown', () => {
    const facts = calloutFacts({ journey: trip(null), bortleClass: null });
    expect(facts.find((f) => f.key === 'dark')).toBeUndefined();
  });

  it('returns an empty array when nothing is known at all', () => {
    expect(calloutFacts({ journey: trip(null), bortleClass: null })).toEqual([]);
  });

  it('orders Drive, then Leave by, then Dark sky', () => {
    const facts = calloutFacts({
      journey: trip(30), distanceMiles: 10, eventTimeIso: '2026-06-15T04:30:00Z', bortleClass: 2,
    });
    expect(facts.map((f) => f.key)).toEqual(['drive', 'leave', 'dark']);
  });

  describe('a PAST window (outcome-rating-plan.md §2 #2)', () => {
    const FULL = {
      journey: trip(30), distanceMiles: 10, eventTimeIso: '2026-06-15T04:30:00Z', bortleClass: 2,
    };

    it('hides Drive AND Leave by, and keeps Dark sky', () => {
      expect(calloutFacts({ ...FULL, past: true }).map((f) => f.key)).toEqual(['dark']);
    });

    it('control: the same inputs without the flag still carry all three', () => {
      expect(calloutFacts({ ...FULL, past: false }).map((f) => f.key)).toEqual(['drive', 'leave', 'dark']);
      expect(calloutFacts(FULL).map((f) => f.key)).toEqual(['drive', 'leave', 'dark']);
    });

    it('a past window with no Bortle class has no facts at all', () => {
      expect(calloutFacts({ ...FULL, bortleClass: null, past: true })).toEqual([]);
    });
  });
});

describe('calloutLeaveBy — arrival', () => {
  it('carries the UK arrival time, SETUP_MINUTES before the event (GMT)', () => {
    expect(calloutLeaveBy('2026-11-16T16:02:00', trip(22))).toMatchObject({ time: '15:20', arrive: '15:42' });
  });

  it('reads the arrival on the UK clock in summer (BST)', () => {
    // 20:11 UTC on 14 August is 21:11 BST; 20 minutes earlier is 20:51 BST.
    expect(calloutLeaveBy('2026-08-14T20:11:00', trip(66)).arrive).toBe('20:51');
  });

  it('is null (no leave-by at all) for a null event', () => {
    expect(calloutLeaveBy(null, trip(22))).toBeNull();
  });
});

describe('calloutFacts — the arrival on the leave fact', () => {
  const EVENT = '2026-11-16T16:02:00';
  const leaveFact = (args) => calloutFacts({ journey: trip(22), eventTimeIso: EVENT, ...args })
    .find((f) => f.key === 'leave');

  it('names the arrival and the sunset', () => {
    expect(leaveFact({ eventType: 'SUNSET' }))
      .toMatchObject({ arrive: '15:42', setupMinutes: 20, eventWord: 'sunset' });
  });

  it('names the sunrise for a sunrise window, with the buffer from the constant', () => {
    expect(leaveFact({ eventType: 'SUNRISE' }))
      .toMatchObject({ arrive: '15:42', setupMinutes: SETUP_MINUTES, eventWord: 'sunrise' });
  });

  it('carries no arrival for a null or non-solar event type', () => {
    expect(leaveFact({ eventType: null })).not.toHaveProperty('arrive');
    expect(leaveFact({ eventType: 'ASTRO' })).not.toHaveProperty('arrive');
    expect(leaveFact({})).not.toHaveProperty('eventWord');
  });

  it('has no leave fact for a past window or an unmeasured drive', () => {
    expect(leaveFact({ eventType: 'SUNSET', past: true })).toBeUndefined();
    expect(leaveFact({ eventType: 'SUNSET', journey: trip(null) })).toBeUndefined();
  });
});

describe('isCoastalTidalLocation', () => {
  it('is true when tideType carries at least one preference', () => {
    expect(isCoastalTidalLocation({ tideType: ['HIGH'] })).toBe(true);
  });

  it('is false for an empty tideType array', () => {
    expect(isCoastalTidalLocation({ tideType: [] })).toBe(false);
  });

  it('is false when tideType is absent or null', () => {
    expect(isCoastalTidalLocation({})).toBe(false);
    expect(isCoastalTidalLocation({ tideType: null })).toBe(false);
    expect(isCoastalTidalLocation(null)).toBe(false);
  });
});

describe('filterCalloutTopics', () => {
  const kingBadge = { type: 'KING_TIDE', label: 'King tide' };
  const springBadge = { type: 'SPRING_TIDE', label: 'Spring tide' };
  const dustBadge = { type: 'DUST', label: 'Saharan dust' };

  it('keeps a non-tide badge regardless of coastalTidal', () => {
    expect(filterCalloutTopics([dustBadge], false)).toEqual([dustBadge]);
    expect(filterCalloutTopics([dustBadge], true)).toEqual([dustBadge]);
  });

  it('drops KING_TIDE/SPRING_TIDE badges for a non-coastal-tidal location', () => {
    expect(filterCalloutTopics([kingBadge, springBadge, dustBadge], false)).toEqual([dustBadge]);
  });

  it('keeps KING_TIDE/SPRING_TIDE badges for a coastal-tidal location', () => {
    expect(filterCalloutTopics([kingBadge, springBadge], true)).toEqual([kingBadge, springBadge]);
  });

  it('tolerates a missing/undefined badges array', () => {
    expect(filterCalloutTopics(undefined, true)).toEqual([]);
    expect(filterCalloutTopics(null, false)).toEqual([]);
  });
});

describe('filterCalloutTopics by place', () => {
  const snow = { type: 'SNOW_FRESH', label: 'Fresh snow' };
  const topic = (names, over = {}) => ({ ...snow, regions: ['Northumberland & Tyneside'], locationNames: names, ...over });
  const at = (topics, name = 'Cheviot', badges = [snow]) => filterCalloutTopics(badges, false, topics, name);

  it('keeps a badge whose topic names the place and drops one that names others in the same region', () => {
    const topics = [topic(['Blencathra', 'Cheviot'])];
    expect(at(topics)).toEqual([snow]);
    expect(at(topics, 'Low Hauxley')).toEqual([]);
  });

  it('compares the name byte for byte', () => {
    expect(at([topic(['cheviot '])])).toEqual([]);
  });

  it('considers every topic of the type and label, not only the first', () => {
    expect(at([topic(['Helvellyn']), topic(['Cheviot'])])).toEqual([snow]);
    expect(at([topic(['Helvellyn']), topic(['Scafell Pike'])])).toEqual([]);
  });

  it('joins by label as well as type', () => {
    const tops = { type: 'SNOW_FRESH', label: 'Snow on the tops' };
    const topics = [topic(['Helvellyn']), topic(['Cheviot'], tops)];
    expect(at(topics, 'Cheviot', [snow, tops])).toEqual([tops]);
  });

  it.each([
    ['there is no matching topic', []],
    ['the window has no topics', undefined],
    ['a match has no locationNames', [topic(undefined)]],
    ['a match has null locationNames', [topic(['Helvellyn']), topic(null)]],
    ['a match has a non-array locationNames', [topic('Helvellyn')]],
    ['a match has an empty locationNames', [topic([])]],
  ])('keeps the badge when %s', (_why, topics) => {
    expect(at(topics)).toEqual([snow]);
  });

  it.each(['AURORA', 'NLC', 'METEOR', 'SUPERMOON', 'EQUINOX', 'ECLIPSE', 'LUNAR_ECLIPSE', 'SOMETHING_NEW'])(
    'never filters %s by place',
    (type) => {
      const badge = { type, label: type };
      expect(at([{ ...badge, locationNames: ['Helvellyn'] }], 'Cheviot', [badge])).toEqual([badge]);
    },
  );

  it('leaves the tide rule as it was, whatever the topic names', () => {
    const tide = { type: 'SPRING_TIDE', label: 'Spring tide' };
    const topics = [{ ...tide, locationNames: ['Helvellyn'] }];
    expect(filterCalloutTopics([tide], true, topics, 'Cheviot')).toEqual([tide]);
    expect(filterCalloutTopics([tide], false, topics, 'Helvellyn')).toEqual([]);
  });

  it('filters nothing by place without a name, and keeps a null badge', () => {
    expect(filterCalloutTopics([snow], false, [topic(['Helvellyn'])])).toEqual([snow]);
    expect(filterCalloutTopics([null], false)).toEqual([null]);
    expect(filterCalloutTopics([null], false, [], 'Cheviot')).toEqual([null]);
  });
});

describe('buildRegionGlossIndex / regionGlossFor', () => {
  // ⚠️ `regionName`, never `name` — the served `BriefingRegion` field is `regionName`. This fixture
  // used `name` until an adversarial review pass caught it (map-tab-v2-plan.md §3 P11): the
  // implementation read the identical wrong field, so the suite stayed green while the index was
  // silently empty against real data. The dedicated test below pins the served shape specifically,
  // so a fixture cannot pre-satisfy its own wrong predicate a second time.
  function daysFixture() {
    return [
      {
        date: '2026-06-15',
        eventSummaries: [
          {
            targetType: 'SUNSET',
            regions: [
              { regionName: 'Northumberland', glossHeadline: 'Clear skies inland', glossDetail: 'A calm evening with light cloud burning off by dusk.' },
              { regionName: 'The Lakes', glossHeadline: null, glossDetail: null },
            ],
          },
        ],
      },
    ];
  }

  it('joins on date|targetType|regionName and prefers the detail over the headline', () => {
    const index = buildRegionGlossIndex(daysFixture());
    expect(regionGlossFor(index, '2026-06-15', 'SUNSET', 'Northumberland'))
      .toBe('A calm evening with light cloud burning off by dusk.');
  });

  it('falls back to the headline when detail is blank', () => {
    const days = [{
      date: '2026-06-15',
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{ regionName: 'Northumberland', glossHeadline: 'Clear skies inland', glossDetail: null }],
      }],
    }];
    const index = buildRegionGlossIndex(days);
    expect(regionGlossFor(index, '2026-06-15', 'SUNSET', 'Northumberland')).toBe('Clear skies inland');
  });

  it('does not index a region with neither headline nor detail', () => {
    const index = buildRegionGlossIndex(daysFixture());
    expect(regionGlossFor(index, '2026-06-15', 'SUNSET', 'The Lakes')).toBeNull();
  });

  it('returns null for a window the index was never built with', () => {
    const index = buildRegionGlossIndex(daysFixture());
    expect(regionGlossFor(index, '2026-06-16', 'SUNSET', 'Northumberland')).toBeNull();
    expect(regionGlossFor(index, '2026-06-15', 'SUNRISE', 'Northumberland')).toBeNull();
  });

  it('returns null with no region name, no index, or an unbuilt days array', () => {
    const index = buildRegionGlossIndex(daysFixture());
    expect(regionGlossFor(index, '2026-06-15', 'SUNSET', null)).toBeNull();
    expect(regionGlossFor(null, '2026-06-15', 'SUNSET', 'Northumberland')).toBeNull();
    expect(buildRegionGlossIndex(undefined).size).toBe(0);
    expect(buildRegionGlossIndex([{ date: null }]).size).toBe(0);
  });

  /**
   * `regionGlossEntry` — the UNFLATTENED lookup (map-landing-plan.md §3 L6). The Map tab's region
   * panel has room for both halves and the design asks for both; `regionGlossFor` above delegates
   * to it, so the composite key lives in the module that writes it rather than in a caller.
   */
  it('answers with BOTH halves where the collapse above keeps one', () => {
    const index = buildRegionGlossIndex(daysFixture());

    expect(regionGlossEntry(index, '2026-06-15', 'SUNSET', 'Northumberland')).toEqual({
      headline: 'Clear skies inland',
      detail: 'A calm evening with light cloud burning off by dusk.',
    });
  });

  it('...and is keyed on the window AND the region, degrading to null on either miss', () => {
    const index = buildRegionGlossIndex(daysFixture());

    expect(regionGlossEntry(index, '2026-06-15', 'SUNRISE', 'Northumberland')).toBeNull();
    expect(regionGlossEntry(index, '2026-06-16', 'SUNSET', 'Northumberland')).toBeNull();
    expect(regionGlossEntry(index, '2026-06-15', 'SUNSET', 'Nowhere')).toBeNull();
    expect(regionGlossEntry(null, '2026-06-15', 'SUNSET', 'Northumberland')).toBeNull();
    expect(regionGlossEntry(index, '2026-06-15', 'SUNSET', null)).toBeNull();
  });

  it('⚠️ builds from region.regionName specifically — a region.name fixture must index nothing (pre-existing P9 bug, fixed at map-tab-v2-plan.md §3 P11)', () => {
    const wrongFieldDays = [{
      date: '2026-06-15',
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{ name: 'Northumberland', glossHeadline: 'Clear skies inland', glossDetail: 'Detail' }],
      }],
    }];
    expect(buildRegionGlossIndex(wrongFieldDays).size).toBe(0);

    const rightFieldDays = [{
      date: '2026-06-15',
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{ regionName: 'Northumberland', glossHeadline: 'Clear skies inland', glossDetail: 'Detail' }],
      }],
    }];
    const index = buildRegionGlossIndex(rightFieldDays);
    expect(index.size).toBe(1);
    expect(regionGlossFor(index, '2026-06-15', 'SUNSET', 'Northumberland')).toBe('Detail');
  });
});

describe('placePanelWidth', () => {
  it('is 384px on a map wide enough for it', () => {
    expect(placePanelWidth(1000)).toBe(384);
    expect(placePanelWidth(768)).toBe(384);
  });

  it('is half the map on a narrow one, so a 640px tablet keeps half its map', () => {
    expect(placePanelWidth(640)).toBe(320);
    expect(placePanelWidth(700)).toBe(350);
  });
});

describe('placePanelPan', () => {
  // A 1000x600 map with the 384px panel: the clear area is x 60..556, y 60..540, centred on (308, 300).
  const size = { x: 1000, y: 600 };
  const pan = (point, extra = {}) => placePanelPan({
    point, size, panelWidth: 384, ...extra,
  });
  const control = {
    left: 280, right: 340, top: 40, bottom: 120,
  };
  /**
   * Leaflet's `panBy(offset)` moves the VIEW by `offset`, so the content (and the point) moves by -offset. The
   * contract: after that, the point sits at the clear-area centre.
   */
  const landsAt = (point, offset) => ({ x: point.x - offset[0], y: point.y - offset[1] });

  it('returns the offset to give map.panBy: applying it (the content moves by its negative) centres the point', () => {
    for (const point of [{ x: 700, y: 300 }, { x: 20, y: 20 }, { x: 900, y: 580 }, { x: 557, y: 100 }]) {
      const offset = pan(point);
      expect(landsAt(point, offset)).toEqual({ x: 308, y: 300 });
    }
  });

  it('pans toward the clear area: a place under the panel gives a POSITIVE x offset (the view moves right)', () => {
    expect(pan({ x: 700, y: 300 })).toEqual([392, 0]);
    expect(pan({ x: 20, y: 300 })).toEqual([-288, 0]);
  });

  it('leaves the map where it is for a place inside the clear area', () => {
    expect(pan({ x: 300, y: 300 })).toBeNull();
    expect(pan({ x: 556, y: 540 })).toBeNull();
    expect(pan({ x: 60, y: 60 })).toBeNull();
  });

  it('pans a place that is just past the panel margin', () => {
    expect(pan({ x: 557, y: 300 })).toEqual([557 - 308, 0]);
  });

  it('pans a place within 60px of each of the four edges', () => {
    expect(pan({ x: 59, y: 300 })).toEqual([59 - 308, 0]);
    expect(pan({ x: 308, y: 59 })).toEqual([0, 59 - 300]);
    expect(pan({ x: 308, y: 541 })).toEqual([0, 541 - 300]);
  });

  it('pans a place that sits under a right-hand control even inside the clear area', () => {
    expect(pan({ x: 300, y: 100 })).toBeNull();
    const offset = pan({ x: 300, y: 100 }, { obstacles: [control] });
    expect(landsAt({ x: 300, y: 100 }, offset)).toEqual({ x: 308, y: 300 });
  });

  it('does not pan a place well beside an obstacle, and ignores empty entries', () => {
    expect(pan({ x: 300, y: 160 }, { obstacles: [null, control] })).toBeNull();
  });

  it('inflates each obstacle by the ring radius and a gap (24px): just outside the raw rect but inside the margin pans', () => {
    // The control is x 280..340, y 40..120. 130 is 10px under it: the ring (17px radius) would touch it.
    const point = { x: 300, y: 130 };
    expect(pan(point)).toBeNull();
    const offset = pan(point, { obstacles: [control] });
    expect(landsAt(point, offset)).toEqual({ x: 308, y: 300 });
    // Left and right and above, by the same margin.
    expect(pan({ x: 270, y: 80 }, { obstacles: [control] })).not.toBeNull();
    expect(pan({ x: 350, y: 80 }, { obstacles: [control] })).not.toBeNull();
    // Exactly the margin away is still too close (inclusive); one pixel past it is clear.
    expect(pan({ x: 300, y: 144 }, { obstacles: [control] })).not.toBeNull();
    expect(pan({ x: 300, y: 145 }, { obstacles: [control] })).toBeNull();
  });

  it('honours its own obstacleMargin argument', () => {
    expect(pan({ x: 300, y: 130 }, { obstacles: [control], obstacleMargin: 0 })).toBeNull();
    expect(pan({ x: 300, y: 130 }, { obstacles: [control], obstacleMargin: 10 })).not.toBeNull();
  });

  it('keeps a narrower panel on a 640px tablet: the clear area is that much wider', () => {
    // 640px map, panel 320: clear x 60..260, centre 160.
    const tablet = { x: 640, y: 600 };
    const offset = placePanelPan({ point: { x: 300, y: 300 }, size: tablet, panelWidth: 320 });
    expect(landsAt({ x: 300, y: 300 }, offset)).toEqual({ x: 160, y: 300 });
    expect(placePanelPan({ point: { x: 250, y: 300 }, size: tablet, panelWidth: 320 })).toBeNull();
  });

  it('honours its own edge argument', () => {
    const offset = pan({ x: 70, y: 300 }, { edge: 80 });
    expect(landsAt({ x: 70, y: 300 }, offset)).toEqual({ x: (80 + (1000 - 384 - 80)) / 2, y: 300 });
  });
});

describe('placePanelNarrow', () => {
  it('is false on a map with room for the legend bar and the toast beside the panel', () => {
    expect(placePanelNarrow(1000)).toBe(false);
    expect(placePanelNarrow(932)).toBe(false);
    expect(placePanelNarrow(1440)).toBe(false);
  });

  it('is true when the clear map beside the panel falls under the 548px the legend bar and toast need: 931px, a 768 tablet, and 664', () => {
    expect(placePanelNarrow(931)).toBe(true);
    expect(placePanelNarrow(768)).toBe(true);
    expect(placePanelNarrow(664)).toBe(true);
    expect(placePanelNarrow(640)).toBe(true);
  });
});

describe('panelFitPadding', () => {
  it('is the plain symmetric padding with no panel open', () => {
    expect(panelFitPadding([28, 28], 0)).toEqual({ padding: [28, 28] });
  });

  it('adds the panel width to the right when one is open', () => {
    expect(panelFitPadding([60, 40], 384)).toEqual({
      paddingTopLeft: [60, 40],
      paddingBottomRight: [444, 40],
    });
  });
});

describe('calloutFacts, the leave-by arrival', () => {
  const base = {
    journey: trip(47), distanceMiles: 25, eventTimeIso: '2026-06-15T03:52:00Z', eventType: 'SUNRISE',
  };

  it('keeps all three parts by default', () => {
    const leave = calloutFacts(base).find((f) => f.key === 'leave');
    expect(leave).toMatchObject({ arrive: '04:32', setupMinutes: SETUP_MINUTES, eventWord: 'sunrise' });
  });
});

describe('placePanelBesideAsk (K5: beside Ask when the map keeps 900px with both columns)', () => {
  it('names the dock widths the stylesheet uses', () => {
    expect(ASK_DOCK_WIDTHS).toEqual({ desktop: 360, wide: 380 });
  });

  it.each([
    // [viewport, band, beside]: map = viewport - dock - 384
    [1643, 'desktop', false], // 1643 - 360 - 384 = 899
    [1644, 'desktop', true], // 900
    [1663, 'wide', false], // 1663 - 380 - 384 = 899
    [1664, 'wide', true], // 900
    [1280, 'wide', false],
    [1920, 'wide', true],
  ])('at %i px on the %s band: beside is %s', (viewportWidth, band, beside) => {
    expect(placePanelBesideAsk({ viewportWidth, band })).toBe(beside);
  });

  it('keeps a side-by-side layout until the map is 24px under the line, and not a pixel further', () => {
    // 1664 wide band = 900px map. Beside already: 876px still holds, 875px does not.
    expect(placePanelBesideAsk({ viewportWidth: 1640, band: 'wide', wasBeside: true })).toBe(true);
    expect(placePanelBesideAsk({ viewportWidth: 1639, band: 'wide', wasBeside: true })).toBe(false);
    // Not beside already: the same 1640 does not tip it over.
    expect(placePanelBesideAsk({ viewportWidth: 1640, band: 'wide', wasBeside: false })).toBe(false);
  });

  it('is never beside where there is no dock to be beside (the tablet and phone bands, no band)', () => {
    expect(placePanelBesideAsk({ viewportWidth: 3000, band: 'tablet' })).toBe(false);
    expect(placePanelBesideAsk({ viewportWidth: 3000, band: 'phone' })).toBe(false);
    expect(placePanelBesideAsk({ viewportWidth: 3000, band: null })).toBe(false);
  });

  it('measures on the map pane\'s real width when it is known: the shell\'s gutters are already out of it', () => {
    // The viewport estimate says 1800 - 380 - 384 = 1036px, but the pane is 1270px: 886px of clear map.
    expect(placePanelBesideAsk({ viewportWidth: 1800, band: 'wide', mapWidth: 1270 })).toBe(false);
    expect(placePanelBesideAsk({ viewportWidth: 1800, band: 'wide', mapWidth: 1284 })).toBe(true);
    // The hysteresis is on the same measure.
    expect(placePanelBesideAsk({ viewportWidth: 1800, band: 'wide', mapWidth: 1260, wasBeside: true })).toBe(true);
    expect(placePanelBesideAsk({ viewportWidth: 1800, band: 'wide', mapWidth: 1259, wasBeside: true })).toBe(false);
    // And a pane not yet measured falls back to the estimate.
    expect(placePanelBesideAsk({ viewportWidth: 1800, band: 'wide', mapWidth: 0 })).toBe(true);
  });
});
