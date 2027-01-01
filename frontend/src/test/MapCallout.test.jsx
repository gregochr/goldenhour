/**
 * `components/map/MapCallout.jsx` — the Map tab's selection callout (map-tab-v2-plan.md §3 P9).
 *
 * The anchoring ARITHMETIC (below/flip/clamp/band) is `mapCallout.test.js`'s job, against pure
 * functions with no DOM at all; this file proves the React/Leaflet host wires content correctly —
 * the served-summary-then-region-gloss reason prose, the `reachMeasured` facts row (drive/miles/
 * leave-by/dark-sky, each independently gated), the tide-topic filter, the every-window strip's
 * honest unscored cells, the two actions, the close/open wiring, and the accessibility contract
 * (a real accessible name, no focus trap, no `aria-modal`).
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';
import { buildScoreIndex, buildSlotIndex } from '../utils/locationSheet.js';
import { buildRegionGlossIndex } from '../utils/mapCallout.js';
import { withFavourites } from './favouritesKit.jsx';

let currentMap = null;
import { CHEVIOT, LOW_HAUXLEY, SNOW_EVENT, SNOW_INDEX } from './placeTopicsByPlaceKit.js';

vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));

// Mutable per-test, `FiltersPopover.test.jsx`'s own pattern — defaults to desktop/tablet (286px),
// so every EXISTING test in this file (none of which mention width) is unaffected; only the phone
// describe block below (map-tab-v2-plan.md §3 P12) flips it to exercise the 266px card.
let mockIsMobile = false;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockIsMobile }));

import MapCallout from '../components/map/MapCallout.jsx';
import { openFullView } from './sheetKit.js';
import { withMeasuredLayout } from './measuredLayoutKit.js';
import { VERDICT_WORDS } from '../utils/verdictWords.js';

/** A Leaflet map stubbed to what this component touches — mirrors `MapLabels.test.jsx`'s own
 * `makeMap`, plus `panInside`/`flyTo`/`getZoom`, which that layer never calls. */
function makeMap({ size = { x: 800, y: 500 } } = {}) {
  const handlers = new Map();
  const wrap = document.createElement('div');
  const container = document.createElement('div');
  wrap.appendChild(container);
  document.body.appendChild(wrap);
  Object.defineProperty(container, 'offsetWidth', { value: size.x, configurable: true });
  return {
    zoom: 9,
    panInsideCalls: [],
    flyToCalls: [],
    container,
    getZoom() { return this.zoom; },
    getSize: () => size,
    getContainer: () => container,
    latLngToContainerPoint: ([lat, lng]) => ({ x: (lng + 3) * 100, y: (56 - lat) * 100 }),
    panInside(latlng, opts) { this.panInsideCalls.push([latlng, opts]); },
    flyTo(latlng, zoom) { this.flyToCalls.push([latlng, zoom]); },
    on(events, fn) { for (const e of events.split(' ')) handlers.set(e, [...(handlers.get(e) || []), fn]); },
    off(events, fn) {
      for (const e of events.split(' ')) {
        handlers.set(e, (handlers.get(e) || []).filter((h) => h !== fn));
      }
    },
    fire(event) { (handlers.get(event) || []).forEach((fn) => fn()); },
  };
}

const TODAY = '2026-06-15';

const LOCATION = {
  id: 7,
  name: 'Bamburgh',
  lat: 55.6,
  lon: -1.7,
  regionName: 'North East',
  bortleClass: 3,
  tideType: ['HIGH'],
  locationType: ['SEASCAPE'],
};

const SUNSET_EVENT = {
  id: `solar:${TODAY}:SUNSET`,
  kind: 'solar',
  eventType: 'SUNSET',
  date: TODAY,
  label: 'Tonight sunset',
  time: '21:10',
  badges: [
    { type: 'KING_TIDE', label: 'King tide', rarityRank: 1 },
    { type: 'DUST', label: 'Saharan dust', rarityRank: 2 },
  ],
};

/** The same window once it has gone: the one window that keeps "Zoom to it" (Fell F5g). */
const PAST_SUNSET_EVENT = { ...SUNSET_EVENT, past: true };
const ASTRO_EVENT = {
  id: `astro:${TODAY}:ASTRO`,
  kind: 'astro',
  eventType: 'ASTRO',
  date: TODAY,
  label: 'Tonight',
  time: '23:40',
  badges: [],
};

function scoreRow(overrides = {}) {
  return {
    locationId: LOCATION.id,
    locationName: LOCATION.name,
    date: TODAY,
    targetType: 'SUNSET',
    rating: 4,
    summary: 'A warm, layered sky with a clean sea horizon.',
    fierySkyPotential: 70,
    goldenHourPotential: 65,
    goldenHourStart: `${TODAY}T19:30:00Z`,
    goldenHourEnd: `${TODAY}T20:10:00Z`,
    blueHourStart: `${TODAY}T20:10:00Z`,
    blueHourEnd: `${TODAY}T20:50:00Z`,
    ...overrides,
  };
}

let frames = [];
// Saved and restored, matching `MapHeatLayer.test.jsx`. Symmetry, not a live fix: `isolate: true`
// keeps this out of every other file and `beforeEach` reinstalls the queue for every test in this one.
let originalRaf;
let originalCancel;
beforeEach(() => {
  frames = [];
  mockIsMobile = false;
  originalRaf = global.requestAnimationFrame;
  originalCancel = global.cancelAnimationFrame;
  global.requestAnimationFrame = (cb) => { frames.push(cb); return frames.length; };
  global.cancelAnimationFrame = (id) => { frames[id - 1] = null; };
});

afterEach(() => {
  global.requestAnimationFrame = originalRaf;
  global.cancelAnimationFrame = originalCancel;
  currentMap = null;
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

async function mount(props = {}, wrap = (node) => node) {
  let result;
  await act(async () => {
    result = render(
      wrap(<MapCallout
        location={LOCATION}
        event={SUNSET_EVENT}
        rating={4}
        walkMinutes={null}
        {...props}
      />),
    );
  });
  openFullView();
  return result;
}

describe('MapCallout — header and verdict', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(286, 260); });
  afterEach(() => restore());

  it('renders the location name, region and a real accessible name', async () => {
    await mount();
    const card = screen.getByTestId('map-callout');
    expect(card).toHaveTextContent('Bamburgh');
    // A real accessible name (frontend-test-standards.md: role queries where a role contract
    // exists) — not merely present text, since this is what a screen reader announces.
    expect(screen.getByRole('group', { name: /Bamburgh, selected/ })).toBe(card);
  });

  it('shows the rounded rating and the SERVED-threshold verdict word, never re-deriving it', async () => {
    await mount({ rating: 4 });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(new RegExp(`^${VERDICT_WORDS.WORTH_IT}$`));
  });

  it('reads "Maybe" and "Poor" at the documented thresholds', async () => {
    const { unmount } = await mount({ rating: 3 });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(new RegExp(`^${VERDICT_WORDS.MAYBE}$`));
    unmount();
    await mount({ rating: 2 });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(new RegExp(`^${VERDICT_WORDS.STAND_DOWN}$`));
  });

  it('shows an honest "Not scored yet" badge once the rating\'s own source has answered', async () => {
    // An astro night with `scoresKnown: false` on purpose — the state `MapView` produces when a
    // night's own request has answered before the SOLAR scores have: the headline's claim follows
    // `ratingKnown` alone, so the solar fetch cannot hold it back.
    await mount({
      event: ASTRO_EVENT, rating: null, ratingKnown: true, scoresKnown: false,
    });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Not scored yet');
  });

  it('shows "Loading…" — never "Not scored yet" — while the rating\'s own source has not answered, even with the solar scores landed', async () => {
    // ⚠️ The night-step defect's exact shape. The headline used to read `scoresKnown` — the SOLAR
    // fetch's flag — for every window, so with the solar scores in and an astro night's own request
    // still in flight it said "Not scored yet" for the whole round trip. A failed or in-flight
    // fetch is not evidence that nothing was rated (the P9 phase's review found `scoresKnown`
    // threaded to this component and never read at all).
    await mount({
      event: ASTRO_EVENT, rating: null, ratingKnown: false, scoresKnown: true,
    });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Loading…');
    expect(screen.getByTestId('map-callout-score')).not.toHaveTextContent('Not scored yet');
  });

  it('defaults to "Loading…" when no ratingKnown is supplied — a caller that forgets it never gets the definitive claim', async () => {
    await mount({ rating: null, scoresKnown: true });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Loading…');
  });

  it('claims no failure it was never told of — ratingRetrying defaults to false', async () => {
    // Review T6: the default was pinned only by a comment on the test above. A caller that forgets
    // the prop gets "Loading…", never a failure nobody reported.
    await mount({ event: ASTRO_EVENT, rating: null, ratingKnown: false });
    const score = screen.getByTestId('map-callout-score');
    expect(score).toHaveTextContent('Loading…');
    expect(score).not.toHaveTextContent('Couldn’t load');
  });

  it('says "Couldn’t load — trying again" in place of "Loading…" once the rating\'s own source has failed and is asked again', async () => {
    // "Loading…" claims a load under way, and between a long outage's retries nothing is in flight;
    // "trying again" claims only that the asking goes on (`MapView.jsx`'s `ratingRetrying`).
    await mount({
      event: ASTRO_EVENT, rating: null, ratingKnown: false, ratingRetrying: true, scoresKnown: true,
    });
    const score = screen.getByTestId('map-callout-score');
    expect(score).toHaveTextContent('Couldn’t load — trying again');
    expect(score).not.toHaveTextContent('Loading…');
    expect(score).not.toHaveTextContent('Not scored yet');
  });

  /**
   * unrated-verdict-plan.md U2, Codex review of #1140 (P1): the slot's own served `displayVerdict`
   * (on the `scoreIndex` row the card already reads for its prose) names an unrated window. What
   * breaks if these fail: the callout says "Not scored yet" over a window the server called UNRATED
   * or STAND_DOWN, while the pill and the Plan card above it say otherwise.
   */
  describe('names an unrated slot by its own served verdict', () => {
    const indexOf = (displayVerdict, over = {}) => buildScoreIndex([
      scoreRow({ rating: null, displayVerdict, ...over }),
    ]);

    it('says "Not rated" for UNRATED and "Poor" for a ruled-out row once the source has answered', async () => {
      const { unmount } = await mount({
        rating: null, ratingKnown: true, scoresKnown: true, scoreIndex: indexOf('UNRATED'),
      });
      expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Not rated');
      unmount();
      await mount({
        rating: null, ratingKnown: true, scoresKnown: true,
        scoreIndex: indexOf('STAND_DOWN', { triageReason: 'HIGH_CLOUD' }),
      });
      expect(screen.getByTestId('map-callout-score')).toHaveTextContent(/^Poor$/);
    });

    it.each([
      ['with no reason', {}],
      ['for the tide', { triageReason: 'TIDE_MISALIGNED' }],
    ])('says "Not rated", never "Poor", for a STAND_DOWN row %s', async (_, over) => {
      await mount({
        rating: null, ratingKnown: true, scoresKnown: true, scoreIndex: indexOf('STAND_DOWN', over),
      });
      expect(screen.getByTestId('map-callout-score')).toHaveTextContent(/^Not rated/);
    });

    it('keeps "Not scored yet" for AWAITING, a legacy row and no row at all', async () => {
      for (const scoreIndex of [
        indexOf('AWAITING'),
        buildScoreIndex([scoreRow({ rating: null })]),
        null,
      ]) {
        const { unmount } = await mount({
          rating: null, ratingKnown: true, scoresKnown: true, scoreIndex,
        });
        expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Not scored yet');
        unmount();
      }
    });

    it('⚠️ still says "Loading…" until the rating\'s own source has answered, verdict in hand or not', async () => {
      await mount({
        rating: null, ratingKnown: false, scoresKnown: true, scoreIndex: indexOf('UNRATED'),
      });
      const score = screen.getByTestId('map-callout-score');
      expect(score).toHaveTextContent('Loading…');
      expect(score).not.toHaveTextContent('Not rated');
    });

    it('speaks for a SOLAR window only — a night has no verdict word', async () => {
      await mount({
        event: ASTRO_EVENT, rating: null, ratingKnown: true, scoresKnown: true,
        scoreIndex: indexOf('UNRATED'),
      });
      expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Not scored yet');
    });

    // Codex review of #1140, round 2 (P1): the scores endpoint has NO row for a weather GO/MARGINAL
    // slot with no Claude result, so the word has to come from the briefing slot (`slotIndex`).
    describe('where the scores endpoint has no row, from the briefing slot', () => {
      const slotIndexOf = (displayVerdict, over = {}) => buildSlotIndex([{
        date: TODAY,
        eventSummaries: [{
          targetType: 'SUNSET',
          regions: [{ slots: [{
            locationId: LOCATION.id,
            locationName: LOCATION.name,
            solarEventTime: `${TODAY}T20:10:00`,
            ...(displayVerdict === undefined ? {} : { displayVerdict }),
            ...over,
          }] }],
        }],
      }]);
      const known = { rating: null, ratingKnown: true, scoresKnown: true };

      it('says "Not rated" for a briefing UNRATED slot and for a briefing STAND_DOWN one', async () => {
        const { unmount } = await mount({ ...known, scoreIndex: null, slotIndex: slotIndexOf('UNRATED') });
        expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Not rated');
        unmount();
        await mount({ ...known, scoreIndex: buildScoreIndex([]), slotIndex: slotIndexOf('STAND_DOWN') });
        expect(screen.getByTestId('map-callout-score')).toHaveTextContent(/^Not rated/);
      });

      it('⚠️ the score row wins when both speak: a ruled-out row beside a briefing UNRATED is "Poor"', async () => {
        await mount({
          ...known,
          scoreIndex: indexOf('STAND_DOWN', { triageReason: 'HIGH_CLOUD' }),
          slotIndex: slotIndexOf('UNRATED'),
        });
        expect(screen.getByTestId('map-callout-score')).toHaveTextContent(/^Poor$/);
      });

      it('keeps "Not scored yet" with no verdict on either side', async () => {
        for (const slotIndex of [slotIndexOf(undefined), slotIndexOf(null), null]) {
          const { unmount } = await mount({ ...known, scoreIndex: null, slotIndex });
          expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Not scored yet');
          unmount();
        }
      });

      it('⚠️ still says "Loading…" until the rating\'s own source has answered, briefing verdict in hand', async () => {
        await mount({
          rating: null, ratingKnown: false, scoresKnown: false, scoreIndex: null,
          slotIndex: slotIndexOf('UNRATED'),
        });
        expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Loading…');
      });

      it('speaks for a SOLAR window only — a night reads no briefing slot', async () => {
        await mount({
          event: ASTRO_EVENT, ...known, scoreIndex: null, slotIndex: slotIndexOf('UNRATED'),
        });
        expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Not scored yet');
      });
    });

    it('leaves a rated slot on its star', async () => {
      await mount({
        rating: 4, ratingKnown: true, scoresKnown: true,
        scoreIndex: buildScoreIndex([scoreRow({ rating: 4, displayVerdict: 'WORTH_IT' })]),
      });
      expect(screen.getByTestId('map-callout-score')).toHaveTextContent(new RegExp(`^${VERDICT_WORDS.WORTH_IT}$`));
    });
  });

  it('lets an answer in hand outrank a failure — "Not scored yet" while ratingRetrying is also true', async () => {
    // A night still holding its answer while a refresh of it fails: a failure takes nothing away, so
    // the answer is what the headline says — and all it says.
    await mount({
      event: ASTRO_EVENT, rating: null, ratingKnown: true, ratingRetrying: true,
    });
    const score = screen.getByTestId('map-callout-score');
    expect(score).toHaveTextContent('Not scored yet');
    expect(score).not.toHaveTextContent('Couldn’t load');
  });

  it('never lets the failure line stand in for a rating it has', async () => {
    await mount({ event: ASTRO_EVENT, rating: 4, ratingRetrying: true });
    const score = screen.getByTestId('map-callout-score');
    expect(score).toHaveTextContent(VERDICT_WORDS.WORTH_IT);
    expect(score).not.toHaveTextContent('Couldn’t load');
  });

  it('mounts no status region of its own — the tab\'s is the one that announces the failure', async () => {
    // Codex, #848: a region in this card is mounted by the selection, so a night that failed before
    // a place was picked arrived in it already holding the sentence, and live regions announce
    // changes. `MapView` owns the one region (`MapViewNightScoresLoading.test.jsx` pins it); a second
    // here would announce the same failure twice. By role: this card is placed, so it is in the tree.
    await mount({ event: ASTRO_EVENT, rating: null, ratingKnown: false, ratingRetrying: true });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Couldn’t load — trying again');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('gives a past window\'s stars readable ink at BOTH ends of the ramp, never a fixed dark ink', async () => {
    // The temperature ramp's hot (5★) end is nearly as dark as its cold (1★/2★) end is light, so the ink follows the
    // fill (`windowFirstSpots.readableInkOn`).
    const ink = () => screen.getByTestId('map-callout-score').querySelector('.wf-callout-verdict-score').style.color;
    const gone = { ...SUNSET_EVENT, past: true };
    const { unmount } = await mount({ rating: 2, event: gone });
    const poorInk = ink();
    unmount();
    await mount({ rating: 4, event: gone });
    expect(poorInk).not.toBe('');
    expect(ink()).not.toBe('');
    expect(ink()).not.toBe(poorInk);
  });

  it('names the window as its kind, weekday and time, whatever label the row carries', async () => {
    await mount({ event: { ...SUNSET_EVENT, label: 'Tonight sunset', dayLabel: 'Tonight' } });
    expect(screen.getByTestId('map-callout-when')).toHaveTextContent(/^sunset Mon 21:10$/);
  });

  it('renders subject tags as WORDS in the header subtitle, never the compact-row icon glyphs', async () => {
    await mount({ location: { ...LOCATION, locationType: ['SEASCAPE', 'WILDLIFE'] } });
    const sub = screen.getByTestId('map-callout').querySelector('.wf-callout-sub');
    expect(sub).toHaveTextContent('Seascape');
    expect(sub).toHaveTextContent('Wildlife');
    // The icon glyphs (🌊/🐾) are a compact-row form this line is explicitly NOT.
    expect(sub.textContent).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
  });

  it('carries the full "region · subject" line as the subtitle\'s title, since the line is ellipsised on a narrow card', async () => {
    await mount({ location: { ...LOCATION, locationType: ['SEASCAPE', 'WILDLIFE'] } });
    const sub = screen.getByTestId('map-callout').querySelector('.wf-callout-sub');
    expect(sub).toHaveAttribute('title', sub.textContent);
    expect(sub.getAttribute('title')).toContain(' · ');
  });

  it('is NOT a modal — no aria-modal, no focus trap', async () => {
    await mount();
    const card = screen.getByTestId('map-callout');
    expect(card).not.toHaveAttribute('aria-modal');
    // Tab order is not intercepted: the close button and the action buttons are ordinary
    // focusable elements with no wrapping trap logic.
    expect(screen.getByTestId('map-callout-close').tagName).toBe('BUTTON');
  });

  it('calls onClose when the ✕ is pressed', async () => {
    const onClose = vi.fn();
    await mount({ onClose });
    fireEvent.click(screen.getByTestId('map-callout-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('MapCallout — reason prose', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(286, 260); });
  afterEach(() => restore());

  it('shows the location\'s own served summary when the window is scored', async () => {
    const scoreIndex = buildScoreIndex([scoreRow()]);
    await mount({ scoreIndex });
    expect(screen.getByTestId('map-callout-reason'))
      .toHaveTextContent('A warm, layered sky with a clean sea horizon.');
  });

  it('falls back to the region gloss when this location\'s own window carries no summary', async () => {
    const scoreIndex = buildScoreIndex([scoreRow({ summary: null })]);
    const regionGlossIndex = buildRegionGlossIndex([{
      date: TODAY,
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{ regionName: 'North East', glossHeadline: null, glossDetail: 'A settled coastal evening across the region.' }],
      }],
    }]);
    await mount({ scoreIndex, regionGlossIndex });
    expect(screen.getByTestId('map-callout-reason'))
      .toHaveTextContent('A settled coastal evening across the region.');
  });

  it('renders no reason line at all when neither a summary nor a gloss exists', async () => {
    await mount({ scoreIndex: null, regionGlossIndex: null });
    expect(screen.queryByTestId('map-callout-reason')).toBeNull();
  });

  it('never invents a reason for a night row (no served summary source, no gloss index entry)', async () => {
    const scoreIndex = buildScoreIndex([scoreRow()]);
    const regionGlossIndex = buildRegionGlossIndex([{
      date: TODAY,
      eventSummaries: [{
        targetType: 'SUNSET',
        regions: [{ regionName: 'North East', glossHeadline: 'Clear', glossDetail: 'Clear all evening.' }],
      }],
    }]);
    await mount({ event: ASTRO_EVENT, scoreIndex, regionGlossIndex });
    expect(screen.queryByTestId('map-callout-reason')).toBeNull();
  });
});

describe('MapCallout — facts row (reachMeasured discipline)', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(286, 260); });
  afterEach(() => restore());

  it('omits Drive and Leave-by entirely when the drive is unmeasured: the go link reads Directions', async () => {
    await mount({ driveMinutes: null, distanceMiles: null });
    expect(screen.queryByTestId('map-callout-facts')?.textContent ?? '').not.toMatch(/Drive|Leave by/);
    expect(screen.getByTestId('map-callout-go-label')).toHaveTextContent('Directions');
    expect(screen.getByTestId('map-callout-go-sub')).toHaveTextContent(/^To /);
  });

  it('puts the drive in the go link\'s sub-line, not the facts row', async () => {
    await mount({ driveMinutes: 65, distanceMiles: 12 });
    expect(screen.getByTestId('map-callout-go-sub')).toHaveTextContent('1h 5min drive');
    expect(screen.queryByTestId('map-callout-facts')?.textContent ?? '').not.toMatch(/Drive|mi\b/);
  });

  it('names the drive point in the sub-line (reach-scoped-card-plan R1c)', async () => {
    await mount({
      driveMinutes: 80, distanceMiles: 20, driveTo: 'Glenridding',
      location: { ...LOCATION, drivePointName: 'Glenridding', drivePointLat: 54.5, drivePointLon: -2.9 },
    });
    expect(screen.getByTestId('map-callout-go-sub')).toHaveTextContent('1h 20min drive to Glenridding');
  });

  it('says "Leave by" only when the event carries a recoverable instant (a scored solar window)', async () => {
    const scoreIndex = buildScoreIndex([scoreRow()]);
    await mount({ driveMinutes: 30, scoreIndex });
    expect(screen.getByTestId('map-callout-go-label')).toHaveTextContent(/^Leave by \d{2}:\d{2}/);
  });

  it('says when you arrive in the sub-line, for a scored solar window with a drive', async () => {
    const scoreIndex = buildScoreIndex([scoreRow()]);
    await mount({ driveMinutes: 30, scoreIndex });
    expect(screen.getByTestId('map-callout-go-sub'))
      .toHaveTextContent(/^Arrive \d{2}:\d{2}, 30 min drive to /);
  });

  it('shows no arrival detail without a drive', async () => {
    const scoreIndex = buildScoreIndex([scoreRow()]);
    await mount({ driveMinutes: null, scoreIndex });
    expect(screen.getByTestId('map-callout-go-sub')).not.toHaveTextContent(/arrive|drive/i);
  });

  it('omits Leave-by for a night row, which carries no recoverable event instant', async () => {
    await mount({ event: ASTRO_EVENT, driveMinutes: 30 });
    expect(screen.getByTestId('map-callout').textContent).not.toMatch(/Leave by/);
    expect(screen.getByTestId('map-callout-go-label')).toHaveTextContent('Directions');
  });

  it('puts the dark-sky class and the drive in the head, under the name', async () => {
    await mount({ driveMinutes: 30 });
    expect(screen.getByTestId('map-callout-head')).toHaveTextContent('North East · Seascape · Dark sky 3 · 30 min');
  });
});

describe('MapCallout — whose prose the reason is', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(286, 260); });
  afterEach(() => restore());

  const regionGlossIndex = buildRegionGlossIndex([{
    date: TODAY,
    eventSummaries: [{
      targetType: 'SUNSET',
      regions: [{
        regionName: 'North East',
        glossHeadline: null,
        glossDetail: 'A settled coastal evening across the region.',
      }],
    }],
  }]);

  it('labels a borrowed region gloss on an unscored window as the region\'s', async () => {
    await mount({ rating: null, scoreIndex: null, regionGlossIndex });
    expect(screen.getByTestId('map-callout-reason'))
      .toHaveTextContent('A settled coastal evening across the region.');
    expect(screen.getByTestId('map-callout-reason-region')).toHaveTextContent('North East overall');
  });

  it('names the prose\'s owner first: the region kicker opens the paragraph', async () => {
    await mount({ rating: null, scoreIndex: null, regionGlossIndex });
    expect(screen.getByTestId('map-callout-reason').textContent).toMatch(/^North East overall · A settled coastal evening/);
  });

  it('a rated window shows its own prose and no region label', async () => {
    await mount({ rating: 4, scoreIndex: buildScoreIndex([scoreRow()]), regionGlossIndex });
    expect(screen.getByTestId('map-callout-reason')).toHaveTextContent('A warm, layered sky');
    expect(screen.queryByTestId('map-callout-reason-region')).toBeNull();
  });
});

/**
 * The eclipse spot line (L7, `docs/engineering/lunar-eclipse-plan.md` §3 L7) — a sibling block
 * right after the tide-fit block, mounted from the SAME `buildEclipseIndex`/`lookupForWindow` join
 * (L4) the popup's `DawnRace` reads. `EclipseSpotLine.test.jsx` covers the component's own
 * rendering exhaustively; this file proves the HOST passes the resolved per-location sight through.
 */
describe('MapCallout — the eclipse spot line (L7)', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(286, 260); });
  afterEach(() => restore());

  const SIGHT = {
    moonAltAtMax: 7, moonAzCardinal: 'WSW', moonset: `${TODAY}T06:16:00`, moonrise: null,
    setsInShadow: true, risesInShadow: false,
  };

  it('renders the line when a served sight is supplied', async () => {
    await mount({ eclipseSight: SIGHT });
    expect(screen.getByTestId('eclipse-spot-line'))
      .toHaveTextContent('moon 7° up WSW at max · sets 06:16 in shadow');
  });

  it('omits the block entirely with no eclipseSight at all', async () => {
    await mount({ eclipseSight: null });
    expect(screen.queryByTestId('eclipse-spot-line')).toBeNull();
  });
});

describe('MapCallout — topics filtered to the location', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(286, 260); });
  afterEach(() => restore());

  it('shows a tide topic on a coastal-tidal location', async () => {
    await mount({ location: { ...LOCATION, tideType: ['HIGH'] } });
    expect(screen.getByTestId('map-callout-topics')).toHaveTextContent('King tide');
  });

  it('drops the tide topic for a location with no tide preference at all', async () => {
    await mount({ location: { ...LOCATION, tideType: [] } });
    const topics = screen.getByTestId('map-callout-topics');
    expect(topics).not.toHaveTextContent('King tide');
    expect(topics).toHaveTextContent('Saharan dust');
  });
});

describe('MapCallout — actions', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(286, 260); });
  afterEach(() => restore());

  it('"Zoom to it" flies to the location, flooring the zoom at 12.6', async () => {
    currentMap.zoom = 10;
    await mount({ event: PAST_SUNSET_EVENT });
    fireEvent.click(screen.getByTestId('map-callout-zoom'));
    expect(currentMap.flyToCalls).toHaveLength(1);
    expect(currentMap.flyToCalls[0]).toEqual([[LOCATION.lat, LOCATION.lon], 12.6]);
  });

  it('"Zoom to it" never floors DOWN a deeper zoom the reader already has', async () => {
    currentMap.zoom = 14;
    await mount({ event: PAST_SUNSET_EVENT });
    fireEvent.click(screen.getByTestId('map-callout-zoom'));
    expect(currentMap.flyToCalls[0][1]).toBe(14);
  });
});

/**
 * A pure wildlife hide on the callout — its comfort forecast in place of "Not scored yet".
 *
 * <p><b>What breaks if these fail:</b> a hide's card goes back to saying "Not scored yet" for a
 * place that never will be; the comfort figures printed are not the served rows' (a different
 * hour's wind, a different tie-break); a hide loses its way into the four-day sheet that holds the
 * full table; or — the half that matters most — a SKY location's card changes, which this change
 * must not touch.
 */
describe('MapCallout — a wildlife hide shows its comfort forecast, not "Not scored yet"', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(286, 260); });
  afterEach(() => restore());

  // The callout's clock, injected. The window under test is 2026-06-15, so this makes it TOMORROW and
  // every figure below is a whole-day figure; the "rest of today" tests inject a clock ON the day.
  const DAY_BEFORE = new Date('2026-06-14T12:00:00Z');

  const HIDE = {
    id: 21,
    name: 'Gosforth Nature Reserve',
    lat: 55.0,
    lon: -1.62,
    regionName: 'Northumberland',
    tideType: [],
    locationType: ['WILDLIFE'],
  };

  // UTC instants on a BST date: the card prints the UK clock, one hour on.
  const hourlyRow = (time, t, feels, windSpeed, windDirection, rain) => ({
    solarEventTime: `${TODAY}T${time}:00`,
    temperatureCelsius: t,
    apparentTemperatureCelsius: feels,
    windSpeed,
    windDirection,
    precipitationProbabilityPercent: rain,
  });
  // Wind peaks at 6 m/s twice (08:00 and 09:00 UTC) and rain at 40 % twice (09:00 and 10:00 UTC):
  // the card must name the EARLIER hour in each case.
  const HOURS = [
    hourlyRow('07:00', 2.4, -0.6, 3, 270, 10),
    hourlyRow('08:00', 4.0, 1.2, 6, 250, 10),
    hourlyRow('09:00', 6.6, 4.4, 6, 240, 40),
    hourlyRow('10:00', 7.1, 5.0, 4, 240, 40),
  ];

  const lines = () => screen.getAllByTestId('map-callout-comfort-line').map((el) => el.textContent.trim());

  it('says what it is and what it carries, in place of "Not scored yet"', async () => {
    // `ratingKnown: true` is the state in which a sky location with no rating reads "Not scored
    // yet" — the very line a hide must not get.
    await mount({ now: DAY_BEFORE, location: HIDE, rating: null, ratingKnown: true, hourlyRows: HOURS });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Comfort only');
    expect(screen.getByTestId('map-callout-hide-note'))
      .toHaveTextContent('Wildlife hide: never scored for sky colour.');
    expect(screen.queryByText('Not scored yet')).toBeNull();
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  it('is not "Loading…" either while the rating\'s own source has not answered — nothing is coming', async () => {
    await mount({ now: DAY_BEFORE, location: HIDE, rating: null, ratingKnown: false, hourlyRows: HOURS });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Comfort only');
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  it('prints the served rows\' temperature, wind, rain and span, ties going to the earliest hour', async () => {
    await mount({ now: DAY_BEFORE, location: HIDE, rating: null, ratingKnown: true, hourlyRows: HOURS });
    expect(lines()).toEqual([
      '2 to 7°C, feels like -1 to 5°C.',
      // 08:00 UTC is 09:00 BST; the 09:00 UTC tie is not the one named.
      'Wind up to 13.4 mph W at 09:00.',
      'Rain chance up to 40% at 10:00.',
      'Daylight hours 08:00 to 11:00.',
    ]);
  });

  it('says plainly there is no hourly forecast when the day holds no rows', async () => {
    await mount({ now: DAY_BEFORE, location: HIDE, rating: null, ratingKnown: true, hourlyRows: null });
    expect(screen.getByTestId('map-callout-comfort-none'))
      .toHaveTextContent('No hourly forecast for this day yet.');
    expect(screen.queryByTestId('map-callout-comfort-line')).toBeNull();
    expect(screen.queryByText('Not scored yet')).toBeNull();
  });

  it('treats an empty array as no rows, the same as null', async () => {
    await mount({ now: DAY_BEFORE, location: HIDE, rating: null, ratingKnown: true, hourlyRows: [] });
    expect(screen.getByTestId('map-callout-comfort-none')).toBeInTheDocument();
  });

  it('is words on the card, not a button, and offers no route out to an hourly sheet', async () => {
    await mount({ now: DAY_BEFORE, location: HIDE, rating: null, ratingKnown: true, hourlyRows: HOURS });
    expect(screen.getByTestId('map-callout-comfort').tagName).toBe('DIV');
    expect(screen.queryByText('Hour by hour ›')).toBeNull();
    expect(screen.queryByRole('button', { name: /hourly comfort forecast/ })).toBeNull();
  });

  it('does not borrow the region\'s SKY gloss — a read of colour a hide was never given', async () => {
    const scoreIndex = buildScoreIndex([{
      locationId: HIDE.id, locationName: HIDE.name, date: TODAY, targetType: 'SUNSET',
      rating: null, summary: 'A warm, layered sky with a clean sea horizon.',
    }]);
    await mount({ now: DAY_BEFORE, location: HIDE, rating: null, ratingKnown: true, scoreIndex, hourlyRows: HOURS });
    expect(screen.queryByTestId('map-callout-reason')).toBeNull();
    expect(screen.queryByText(/layered sky/)).toBeNull();
  });

  it('has the hide note and comfort summary in the FIRST view of a solar window, the rest staying collapsed', async () => {
    await mount({ now: DAY_BEFORE, location: HIDE, rating: null, ratingKnown: true, hourlyRows: HOURS });
    fireEvent.click(screen.getByTestId('map-sheet-more'));
    const first = document.querySelector('.wf-psheet-first');
    expect(first).toContainElement(screen.getByTestId('map-callout-hide-note'));
    expect(first).toContainElement(screen.getByTestId('map-callout-comfort'));
    expect(screen.queryByTestId('map-sheet-rest')).toBeNull();
  });

  it('renders the same card on the phone — the callout IS the phone\'s selection surface', async () => {
    // The peek sheet holds no selected-place facts (its three sections are windows, tide and
    // layers), so the comfort summary has to live on the place sheet and nowhere else.
    mockIsMobile = true;
    await mount({ now: DAY_BEFORE, location: HIDE, rating: null, ratingKnown: true, hourlyRows: HOURS });
    expect(screen.getByTestId('map-callout')).toHaveAttribute('data-variant', 'card');
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Comfort only');
    expect(lines()[1]).toBe('Wind up to 13.4 mph W at 09:00.');
  });

  it('⚠️ leaves a sky location exactly as it was: "Not scored yet", no comfort block, rows ignored', async () => {
    await mount({ rating: null, ratingKnown: true, hourlyRows: HOURS });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Not scored yet');
    expect(screen.queryByTestId('map-callout-comfort')).toBeNull();
    expect(screen.queryByTestId('map-callout-hide-note')).toBeNull();
  });

  it('⚠️ leaves a rated sky location\'s verdict path alone even when rows are handed in', async () => {
    await mount({ rating: 4, hourlyRows: HOURS });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent(new RegExp(`^${VERDICT_WORDS.WORTH_IT}$`));
    expect(screen.queryByTestId('map-callout-comfort')).toBeNull();
  });

  it('treats a place that is a hide AND a landscape as a sky location — it keeps the sky verdict path, here the unscored line', async () => {
    await mount({
      now: DAY_BEFORE,
      location: { ...HIDE, locationType: ['WILDLIFE', 'LANDSCAPE'] },
      rating: null, ratingKnown: true, hourlyRows: HOURS,
    });
    expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Not scored yet');
    expect(screen.queryByTestId('map-callout-comfort')).toBeNull();
  });
});

/**
 * A hide on the callout: night windows, the rest of today, the day named, the rating order.
 *
 * <p><b>What breaks if these fail:</b> an astro or aurora night headlines daylight figures "for this
 * day" (at 02:00 on a night dated yesterday, a finished day); an afternoon callout leads with a rain
 * chance from 08:00; a screen reader hears a sunset and then whole-day figures with no date; or a
 * real star ends up under "never scored for sky colour".
 */
describe('MapCallout — a wildlife hide: night windows, the rest of today, the named day', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(286, 260); });
  afterEach(() => restore());

  const HIDE = {
    id: 21, name: 'Gosforth Nature Reserve', lat: 55.0, lon: -1.62,
    regionName: 'Northumberland', tideType: [], locationType: ['WILDLIFE'],
  };
  // UTC hours on a BST date: 08:00..17:00 UK is 07:00..16:00 UTC.
  const row = (hourUtc, rain) => ({
    solarEventTime: `${TODAY}T${String(hourUtc).padStart(2, '0')}:00:00`,
    temperatureCelsius: 10 + hourUtc / 10,
    apparentTemperatureCelsius: 8,
    windSpeed: 3,
    windDirection: 90,
    precipitationProbabilityPercent: rain,
  });
  // Rain peaks at 70 % at 07:00 UTC (08:00 UK) — a figure that must vanish once that hour has passed.
  const DAY_ROWS = [row(7, 70), row(10, 20), row(13, 30), row(16, 10)];
  const lines = () => screen.getAllByTestId('map-callout-comfort-line').map((el) => el.textContent.trim());

  describe('on a NIGHT window (astro or aurora)', () => {
    it('renders what a hide always did: "Not scored yet", no comfort summary, no "never scored" note', async () => {
      await mount({
        location: HIDE, event: ASTRO_EVENT, rating: null, ratingKnown: true, hourlyRows: DAY_ROWS,
      });
      expect(screen.getByTestId('map-callout-score')).toHaveTextContent('Not scored yet');
      expect(screen.queryByText('Comfort only')).toBeNull();
      expect(screen.queryByTestId('map-callout-hide-note')).toBeNull();
      expect(screen.queryByTestId('map-callout-comfort-line')).toBeNull();
      expect(screen.queryByTestId('map-callout-comfort')).toBeNull();
    });

    it('keeps a genuine night rating — a dark-sky hide may carry a real star, and no note sits under it', async () => {
      await mount({
        location: HIDE, event: ASTRO_EVENT, rating: 4, ratingKnown: true, hourlyRows: DAY_ROWS,
      });
      expect(screen.getByTestId('map-callout-score')).toHaveTextContent(VERDICT_WORDS.WORTH_IT);
      expect(screen.queryByTestId('map-callout-hide-note')).toBeNull();
      expect(screen.queryByTestId('map-callout-comfort-line')).toBeNull();
    });

    it('says the daylight forecast covers daylight hours, with one plain line', async () => {
      await mount({
        location: HIDE, event: ASTRO_EVENT, rating: null, ratingKnown: true, hourlyRows: DAY_ROWS,
      });
      const pointer = screen.getByTestId('map-callout-comfort-night');
      expect(pointer).toHaveTextContent('Comfort forecast covers daylight hours.');
      expect(pointer.tagName).toBe('P');
    });

    it('does not read the rows at all: an aurora night dated yesterday never summarises a finished day', async () => {
      const aurora = { ...ASTRO_EVENT, id: `aurora:${TODAY}:AURORA`, kind: 'aurora', eventType: 'AURORA' };
      await mount({
        now: new Date(`${TODAY}T01:00:00Z`), location: HIDE, event: aurora, rating: null,
        ratingKnown: true, hourlyRows: DAY_ROWS,
      });
      expect(screen.queryByTestId('map-callout-comfort-line')).toBeNull();
      expect(screen.queryByTestId('map-callout-comfort-none')).toBeNull();
    });

    it('leaves a sky location\'s night card without any comfort pointer', async () => {
      await mount({ event: ASTRO_EVENT, rating: null, ratingKnown: true, hourlyRows: DAY_ROWS });
      expect(screen.queryByTestId('map-callout-comfort-night')).toBeNull();
    });
  });

  describe('on TODAY — only the hours still to come', () => {
    it('drops the elapsed hours: at 13:30 UK the 08:00 rain peak is gone and the caption says so', async () => {
      // 12:30 UTC = 13:30 BST: the 07:00 and 10:00 UTC rows have started, 13:00 UTC has not ended.
      await mount({
        now: new Date(`${TODAY}T12:30:00Z`), location: HIDE, rating: null, ratingKnown: true, hourlyRows: DAY_ROWS,
      });
      expect(screen.getByTestId('map-callout-comfort-caption')).toHaveTextContent('Comfort for the rest of today');
      expect(lines()).toEqual([
        '11 to 12°C, feels like 8°C.',
        'Wind up to 6.7 mph E at 14:00.',
        'Rain chance up to 30% at 14:00.',
        'Daylight hours left, 14:00 to 17:00.',
      ]);
    });

    it('keeps the current hour: at exactly the start of an hour that hour is still counted', async () => {
      await mount({
        now: new Date(`${TODAY}T16:00:00Z`), location: HIDE, rating: null, ratingKnown: true, hourlyRows: DAY_ROWS,
      });
      expect(lines().at(-1)).toBe('Only the 17:00 hour is left.');
    });

    it('says so once every daylight hour has passed', async () => {
      await mount({
        now: new Date(`${TODAY}T18:00:00Z`), location: HIDE, rating: null, ratingKnown: true, hourlyRows: DAY_ROWS,
      });
      expect(screen.getByTestId('map-callout-comfort-none')).toHaveTextContent('Today’s daylight hours have passed.');
      expect(screen.queryByTestId('map-callout-comfort-line')).toBeNull();
    });

    it('does not claim hours "have passed" when there were never any rows today', async () => {
      await mount({
        now: new Date(`${TODAY}T12:30:00Z`), location: HIDE, rating: null, ratingKnown: true, hourlyRows: [],
      });
      expect(screen.getByTestId('map-callout-comfort-none')).toHaveTextContent('No hourly forecast for this day yet.');
    });

    it('measures TODAY on the UK civil date: 23:30 UTC in June is already tomorrow in the UK', async () => {
      // The window's date is the 15th; at 23:30Z on the 15th the UK date is the 16th, so the 15th is
      // a PAST day, not today — it takes the whole-day caption, not "the rest of today".
      await mount({
        now: new Date(`${TODAY}T23:30:00Z`), location: HIDE, rating: null, ratingKnown: true, hourlyRows: DAY_ROWS,
      });
      expect(screen.getByTestId('map-callout-comfort-caption')).not.toHaveTextContent('rest of today');
    });
  });

  describe('naming the day', () => {
    it('names a later day by weekday and date, never "Today" or "Tomorrow"', async () => {
      await mount({
        now: new Date('2026-06-12T09:00:00Z'), location: HIDE, rating: null, ratingKnown: true, hourlyRows: DAY_ROWS,
      });
      expect(screen.getByTestId('map-callout-comfort-caption')).toHaveTextContent('Comfort forecast · Mon 15 Jun');
      expect(lines().at(-1)).toBe('Daylight hours 08:00 to 17:00.');
    });
  });

  describe('the verdict slot order: a served star always wins', () => {
    it('a hide with a SOLAR rating shows the star, no "never scored" note, and still its comfort summary', async () => {
      await mount({
        now: new Date('2026-06-12T09:00:00Z'), location: HIDE, rating: 3, ratingKnown: true, hourlyRows: DAY_ROWS,
      });
      expect(screen.getByTestId('map-callout-score')).toHaveTextContent(new RegExp(`^${VERDICT_WORDS.MAYBE}$`));
      expect(screen.queryByText('Comfort only')).toBeNull();
      expect(screen.queryByTestId('map-callout-hide-note')).toBeNull();
      expect(screen.getAllByTestId('map-callout-comfort-line').length).toBeGreaterThan(0);
    });
  });
});

/**
 * DAY mode: a wildlife hide's card when the tab has no map event at all.
 *
 * <p><b>What breaks if these fail:</b> a forecast of hides alone leaves the Map tab open onto a dead
 * end — the hide can be picked and nothing comes of it; or the card invents a window (a sunset chip,
 * a verdict) it has no event for; or a SKY location with no event starts getting a card; or the card
 * speaks for a day that has nothing left in it while a later day holds the forecast.
 */
describe('MapCallout — day mode: a wildlife hide with no map event at all', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(286, 260); });
  afterEach(() => restore());

  // UTC hours on BST dates (08:00..17:00 UK is 07:00..16:00 UTC).
  const row = (date, hourUtc, rain) => ({
    solarEventTime: `${date}T${String(hourUtc).padStart(2, '0')}:00:00`,
    temperatureCelsius: 10 + hourUtc / 10,
    apparentTemperatureCelsius: 8,
    windSpeed: 3,
    windDirection: 90,
    precipitationProbabilityPercent: rain,
  });
  const dayOf = (date) => [row(date, 7, 70), row(date, 10, 20), row(date, 13, 30), row(date, 16, 10)];
  const entry = (hourly) => ({ sunrise: null, sunset: null, hourly });
  const hide = (byDate) => ({
    id: 21, name: 'Gosforth Nature Reserve', lat: 55.0, lon: -1.62, regionName: 'Northumberland',
    tideType: [], locationType: ['WILDLIFE'], forecastsByDate: new Map(byDate),
  });
  // 12:30Z = 13:30 UK on the 15th: the 07:00 and 10:00 UTC rows are gone, 13:00 and 16:00 are to come.
  const MIDDAY = new Date(`${TODAY}T12:30:00Z`);
  const mountDay = (location, extra = {}) => mount({
    location, event: null, dayMode: true, rating: null, now: MIDDAY, ...extra,
  });

  it('⚠️ renders the card with NO event: no verdict row, no every-event strip, no window label', async () => {
    await mountDay(hide([[TODAY, entry(dayOf(TODAY))]]));
    expect(screen.getByTestId('map-callout')).toBeInTheDocument();
    expect(screen.queryByTestId('map-callout-verdict')).toBeNull();
    expect(screen.queryByTestId('map-callout-score')).toBeNull();
    expect(screen.queryByTestId('map-callout-strip-toggle')).toBeNull();
    expect(screen.queryByText(/Not scored|Loading/)).toBeNull();
    expect(screen.getByTestId('map-callout-hide-note')).toHaveTextContent('Wildlife hide: never scored for sky colour.');
  });

  it('speaks for TODAY while it has hours left: the rest of today, from the start of the current hour', async () => {
    await mountDay(hide([[TODAY, entry(dayOf(TODAY))], ['2026-06-16', entry(dayOf('2026-06-16'))]]));
    expect(screen.getByTestId('map-callout-comfort-caption')).toHaveTextContent('Comfort for the rest of today');
    expect(screen.getAllByTestId('map-callout-comfort-line').map((el) => el.textContent.trim())).toEqual([
      '11 to 12°C, feels like 8°C.',
      'Wind up to 6.7 mph E at 14:00.',
      'Rain chance up to 30% at 14:00.',
      'Daylight hours left, 14:00 to 17:00.',
    ]);
  });

  it('⚠️ names the FIRST LATER day with rows when today has none left — and says which day', async () => {
    const gone = [row(TODAY, 7, 70), row(TODAY, 10, 20)];
    await mountDay(hide([[TODAY, entry(gone)], ['2026-06-17', entry(dayOf('2026-06-17'))]]));
    expect(screen.getByTestId('map-callout-comfort-caption')).toHaveTextContent('Comfort forecast · Wed 17 Jun');
    expect(screen.getAllByTestId('map-callout-comfort-line').at(-1)).toHaveTextContent('Daylight hours 08:00 to 17:00.');
  });

  it('says today\'s daylight has passed when it is the only day with rows', async () => {
    const gone = [row(TODAY, 7, 70), row(TODAY, 10, 20)];
    await mountDay(hide([[TODAY, entry(gone)]]));
    expect(screen.getByTestId('map-callout-comfort-none')).toHaveTextContent('Today’s daylight hours have passed.');
  });

  it('names no day, and says so plainly, when the hide has no rows from today on', async () => {
    await mountDay(hide([['2026-06-10', entry(dayOf('2026-06-10'))]]));
    expect(screen.getByTestId('map-callout-comfort-caption')).toHaveTextContent(/^Comfort forecast$/);
    expect(screen.getByTestId('map-callout-comfort-none')).toHaveTextContent('No hourly forecast yet.');
  });

  it('keeps the card\'s close button and actions, so the selection can be dismissed and the place zoomed to', async () => {
    const onClose = vi.fn();
    await mountDay(hide([[TODAY, entry(dayOf(TODAY))]]), { onClose });
    fireEvent.click(screen.getByTestId('map-callout-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
    // A live window's one action is the go link; with no drive it reads "Directions" (Fell F5g).
    expect(screen.getByTestId('map-callout-go')).toHaveTextContent('Directions');
  });

  it('⚠️ gives a SKY location with no event NO card — day mode is for a hide only', async () => {
    await mountDay({ ...LOCATION, forecastsByDate: new Map([[TODAY, entry(dayOf(TODAY))]]) });
    expect(screen.queryByTestId('map-callout')).toBeNull();
  });

  it('⚠️ ignores day mode when an event IS present — the window card is unchanged', async () => {
    await mount({
      location: hide([[TODAY, entry(dayOf(TODAY))]]), event: SUNSET_EVENT, dayMode: true, rating: null,
      ratingKnown: true, hourlyRows: dayOf(TODAY), now: new Date('2026-06-12T09:00:00Z'),
    });
    expect(screen.getByTestId('map-callout-verdict')).toBeInTheDocument();
    expect(screen.getByTestId('map-callout-comfort-caption')).toHaveTextContent('Comfort forecast · Mon 15 Jun');
    expect(screen.getByTestId('map-callout-window-row')).toBeInTheDocument();
  });

  it('has the comfort summary in the sheet\'s FIRST view, which would otherwise be a blank strip', async () => {
    await mountDay(hide([[TODAY, entry(dayOf(TODAY))]]));
    fireEvent.click(screen.getByTestId('map-sheet-more'));
    expect(screen.getByTestId('map-callout')).toHaveAttribute('data-view', 'first');
    const first = document.querySelector('.wf-psheet-first');
    expect(first).toContainElement(screen.getByTestId('map-callout-comfort'));
    expect(first).toContainElement(screen.getByTestId('map-callout-hide-note'));
    expect(screen.queryByTestId('map-callout-strip-toggle')).toBeNull();
  });

  it('renders the same day card on the phone', async () => {
    mockIsMobile = true;
    await mountDay(hide([[TODAY, entry(dayOf(TODAY))]]));
    expect(screen.getByTestId('map-callout')).toHaveAttribute('data-variant', 'card');
    expect(screen.getByTestId('map-callout-comfort-caption')).toHaveTextContent('Comfort for the rest of today');
  });
});

describe('MapCallout — Your places (find-and-favourites-plan.md F4)', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(286, 260); });
  afterEach(() => restore());

  it('puts the toggle in the header beside Close, pressed for a bookmarked place', async () => {
    await mount({}, (node) => withFavourites(node, { places: [LOCATION.id] }));
    const toggle = within(screen.getByTestId('map-callout')).getByTestId('map-callout-favourite');
    expect(toggle).toHaveAttribute('data-starred', 'true');
    expect(toggle).toHaveAccessibleName('Bookmarked');
    expect(screen.getByTestId('map-callout-close')).toBeInTheDocument();
  });

  it('draws no toggle without a provider (the callout is what it was)', async () => {
    await mount();
    expect(screen.queryByTestId('map-callout-favourite')).toBeNull();
  });

  it('a Lite reader gets the outline mark with the Pro pill and the upsell inside the card', async () => {
    await mount({}, (node) => withFavourites(node, { status: 'locked' }));
    fireEvent.click(screen.getByTestId('map-callout-favourite-locked'));
    expect(within(screen.getByTestId('map-callout')).getByTestId('favourite-upsell-panel')).toBeInTheDocument();
  });
});

describe('MapCallout, the phone card keeps its own layout state (map-place-panel-plan.md section 6 #2)', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(266, 260); });
  afterEach(() => restore());

  it('keeps the card form: a labelled bookmark space, the verdict line and one line per topic', async () => {
    await mount({ evRows: [SUNSET_EVENT] });
    expect(screen.getByTestId('map-callout')).toHaveAttribute('data-variant', 'card');
    expect(screen.getByTestId('map-callout-when')).toHaveTextContent('sunset Mon 21:10');
    expect(screen.getByTestId('map-callout-topics').querySelectorAll('li')).toHaveLength(2);
  });
});

describe('MapCallout, the phone card follows the map and survives a bare one', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(266, 260); });
  afterEach(() => restore());

  /** Runs the queued animation frames. */
  async function flush() {
    await act(async () => {
      const run = frames;
      frames = [];
      run.forEach((cb) => cb?.());
    });
  }

  it('coalesces move, zoom and resize events into ONE repaint on the next animation frame', async () => {
    await mount();
    await flush();
    const project = vi.spyOn(currentMap, 'latLngToContainerPoint');
    await act(async () => { currentMap.fire('move'); currentMap.fire('zoom'); currentMap.fire('resize'); });
    expect(frames.filter(Boolean)).toHaveLength(1);
    expect(project).not.toHaveBeenCalled();
    await flush();
    expect(project).toHaveBeenCalledTimes(1);
  });

  it('settles at once on moveend, taking back a frame already queued', async () => {
    await mount();
    await flush();
    const project = vi.spyOn(currentMap, 'latLngToContainerPoint');
    await act(async () => { currentMap.fire('move'); });
    expect(frames.filter(Boolean)).toHaveLength(1);
    await act(async () => { currentMap.fire('moveend'); });
    // Two projections: the card's one repaint, and the sheet noting where the reader left the place.
    expect(project).toHaveBeenCalledTimes(2);
    expect(frames.filter(Boolean)).toHaveLength(0);
  });

  it('cancels a queued frame when it unmounts', async () => {
    const view = await mount();
    await flush();
    await act(async () => { currentMap.fire('move'); });
    expect(frames.filter(Boolean)).toHaveLength(1);
    view.unmount();
    expect(frames.filter(Boolean)).toHaveLength(0);
  });

  it('survives a map with no event API, and Zoom to it with no flyTo or zoom reader', async () => {
    currentMap = { ...makeMap(), on: undefined, flyTo: undefined, getZoom: undefined };
    await mount({ event: PAST_SUNSET_EVENT });
    expect(screen.getByTestId('map-callout')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('map-callout-zoom'));
    expect(screen.getByTestId('map-callout')).toBeInTheDocument();
  });

  it('Zoom to it floors a zoom reader that reports nothing', async () => {
    currentMap = { ...makeMap(), getZoom: undefined };
    currentMap.flyTo = vi.fn();
    await mount({ event: PAST_SUNSET_EVENT });
    fireEvent.click(screen.getByTestId('map-callout-zoom'));
    expect(currentMap.flyTo).toHaveBeenCalledWith([55.6, -1.7], 12.6);
  });
});

describe('MapCallout, the ring, the drive, the go row and when there is no card', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(266, 260); });
  afterEach(() => restore());

  const HIDE = { ...LOCATION, locationType: ['WILDLIFE'] };

  it('draws one decorative ring at the place, on the map and not in the sheet', async () => {
    await mount();
    const ring = screen.getByTestId('map-selection-ring');

    expect(ring).toHaveClass('wf-selmk', { exact: true });
    expect(ring).toHaveAttribute('aria-hidden', 'true');
    const point = currentMap.latLngToContainerPoint([LOCATION.lat, LOCATION.lon]);
    expect(ring).toHaveStyle({ left: `${point.x}px`, top: `${point.y}px` });
    expect(ring.parentElement).toBe(currentMap.getContainer().parentElement);
  });

  it('hides the ring on a map that cannot say where the place is', async () => {
    currentMap = { ...makeMap(), latLngToContainerPoint: undefined };
    await mount();

    expect(screen.getByTestId('map-selection-ring')).toHaveStyle({ display: 'none' });
  });

  it('says the served miles in the go button\'s name, not on its visible line', async () => {
    await mount({ driveMinutes: 108, distanceMiles: 62 });

    expect(screen.getByTestId('map-callout-go')).toHaveAccessibleName(/, 62 mi/);
    expect(screen.getByTestId('map-callout-go-sub')).not.toHaveTextContent('62 mi');
  });

  it('drops the drive from the head of a past window', async () => {
    await mount({ driveMinutes: 108, event: PAST_SUNSET_EVENT });

    expect(screen.getByTestId('map-callout')).not.toHaveTextContent('1h 48min');
  });

  it('keeps the drive in the head of a window still to come', async () => {
    await mount({ driveMinutes: 108 });

    expect(screen.getByTestId('map-callout-close').closest('.wf-psheet')).toHaveTextContent('1h 48min');
  });

  it('draws no card for a hide with no window outside day mode', async () => {
    await mount({ location: HIDE, event: null, rating: null });

    expect(screen.queryByTestId('map-callout')).toBeNull();
  });

  it('draws nothing with no place selected', async () => {
    await mount({ location: null });

    expect(screen.queryByTestId('map-callout')).toBeNull();
    expect(screen.queryByTestId('map-selection-ring')).toBeNull();
  });

  it('lays the go button out as the card\'s action row', async () => {
    await mount();

    expect(screen.getByTestId('map-callout-go').parentElement).toHaveClass('wf-callout-actions', { exact: true });
  });
});

describe('MapCallout, what "More about this place" says it controls', () => {
  beforeEach(() => { currentMap = makeMap(); });

  it('names nothing while collapsed, and an element that exists once expanded', async () => {
    await act(async () => { render(<MapCallout location={LOCATION} event={SUNSET_EVENT} rating={4} />); });
    const more = screen.getByTestId('map-sheet-more');
    expect(more).not.toHaveAttribute('aria-controls');

    act(() => { fireEvent.click(more); });

    expect(document.getElementById(more.getAttribute('aria-controls'))).toBe(screen.getByTestId('map-sheet-rest'));
  });
});


describe('MapCallout — topics by place', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(286, 260); mockIsMobile = true; });
  afterEach(() => restore());

  it.each([
    [CHEVIOT, true],
    [LOW_HAUXLEY, false],
  ])('lists fresh snow on the phone sheet only at a place the topic names ($name)', async (location, hasSnow) => {
    await mount({ location, event: SNOW_EVENT, topicIndex: SNOW_INDEX });
    const topics = screen.getByTestId('map-callout-topics');
    expect(topics).toHaveTextContent('Meteor peak');
    expect(within(topics).queryByText(/Fresh snow/) != null).toBe(hasSnow);
  });
});

describe('MapCallout and the label placer', () => {
  let restore;
  beforeEach(() => { currentMap = makeMap(); restore = withMeasuredLayout(286, 260); });
  afterEach(() => restore());

  it('declares nothing: the phone card follows its point, and hides no label', async () => {
    await mount();
    expect(screen.getByTestId('map-callout')).not.toHaveAttribute('data-map-obstacle');
  });
});
