import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, render, screen, fireEvent, within } from '@testing-library/react';
import WindowFirstHeatStrip, {
  THUMB_ASPECT_MAX, THUMB_ASPECT_MIN, thumbAspect, VERDICT_TINT, verdictTint,
} from '../components/WindowFirstHeatStrip.jsx';
import { VERDICT_LABEL } from '../utils/windowFirstCards.js';
import { aspect, BBOX, bbox, drawGeo, land, load } from '../utils/heatField.js';
import { POINT_SCORE_INDEX } from '../utils/heatSpots.js';
import { GLANCE_MINUTES } from '../utils/planningArea.js';
import { STOPS_VERDICT, STOPS_TEMP, setMode } from '../utils/scoreRamp.js';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { favouritesValue, withFavourites } from './favouritesKit.jsx';
import { FavouritesContext } from '../context/FavouritesContext.jsx';

/**
 * The Plan pane's heat strip — six solar-window thumbnails, replacing the day rail (plan D1, §1.1).
 *
 * <h2>What this file can and cannot see</h2>
 *
 * <p>jsdom implements no layout and no canvas: every element measures 0, and
 * {@code getContext('2d')} returns null. So the FIELD is not asserted here at all — the kernel's own
 * arithmetic is pinned in {@code heatField.test.js} through a stub context, and what the six
 * canvases actually paint is browser-verified (§7.3 of the plan). A test claiming otherwise would be
 * the shape of test this project keeps finding and deleting.
 *
 * <p>What IS asserted is everything the strip is for besides the picture: which windows get a
 * thumbnail and in what order, the words each one carries, the accessible name they compose, which
 * cells are controls and which are not, and the two lines beneath. The canvas stub below exists so
 * the paint effect can run without throwing, not so it can be inspected.
 *
 * <p>{@code load()} is mocked at the kernel boundary rather than left to fetch the vendored
 * topology: it is a dynamic import of a 9 KB asset that every test here would pay for, and its own
 * behaviour (the shared in-flight promise, the rejection that does not latch) is pinned in
 * {@code heatField.test.js}.
 */

vi.mock('../utils/heatField.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    load: vi.fn(() => Promise.resolve({ type: 'FeatureCollection', features: [] })),
    land: vi.fn(() => ({ type: 'FeatureCollection', features: [] })),
    drawGeo: vi.fn(() => null),
  };
});

// `setup.js` stubs `matchMedia` to `matches: false` for the whole suite, so the phone branch is
// unreachable by rendering alone — mocked at the hook boundary (`setup.js:46`'s documented
// convention, the `WindowRowFieldMap.test.jsx` precedent) so a test can flip it mid-run with
// `rerender`, which a per-file matchMedia stub cannot do without flipping every other test in this
// large file too (matrix-axis plan §6.4).
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn(() => false) }));

const TODAY = '2026-08-04';

/** A pool entry, as `buildWindowSpots` shapes the fields the card face reads. */
function poolSpot(overrides = {}) {
  return {
    key: '1',
    locationId: 1,
    locationName: 'Bamburgh Beach',
    regionName: 'Northumberland & Tyneside',
    rating: 4,
    driveMinutes: 40,
    solarEventTime: `${TODAY}T20:11:00`,
    ...overrides,
  };
}

/**
 * A thumbnail descriptor as `buildHeatStripCards` shapes it.
 *
 * <p>The default pool is EMPTY, which is the state a card with no reach data lands in and is what
 * every block not about the pool should describe. Blocks that are about it hand their own.
 */
function stripCard(overrides = {}) {
  return {
    key: `${TODAY}:SUNSET`,
    date: TODAY,
    targetType: 'SUNSET',
    dow: 'Tue',
    sunrise: false,
    label: 'Tonight Sunset',
    time: '21:11',
    verdict: 'WORTH_IT',
    verdictLabel: 'Worth it',
    // Rated, because that is what all but one block below is describing. `null` is the payload's
    // "nothing in this window is rated" and is what draws the mark.
    bestRating: 4,
    pickKind: null,
    away: false,
    confidence: 'high',
    pool: [],
    // ⚠️ TRUE by default, which is the ordinary reader: a saved home postcode and drive times, so
    // the reach tier really does gate. It decides whether this card's empty-pool words may say "in
    // reach" at all — `buildWindowCards` computes it and `buildHeatStripCards` folds it on, and a
    // fixture that omitted it would put every card on the no-postcode wording and quietly change
    // what half this file is asserting. The false case has its own block.
    reachMeasured: true,
    // Places the lens chose from: the empty-pool "in reach" words need a finite tier to have been over some.
    reachTotal: 3,
    reachLimitMinutes: 45,
    bestReach: null,
    badges: [],
    ...overrides,
  };
}

/**
 * A card whose pool holds one 4★ spot 40 minutes away — the ordinary "something in reach" case.
 *
 * <p>⚠️ On the 45-minute tier, because "in reach" means a tier acted: `buildHeatStripCards` folds
 * {@code reachLimitMinutes} to a number (or {@code null} under Any, never {@code undefined}), and an
 * {@code undefined} keeps the Spread row's qualifier — and so the sentence's pool clause —
 * deliberately silent. A pool of measured drives on this tier draws "(within 45m)" and is voiced
 * "within 45 min". {@code stripCard} itself stays tier-less, which is the state the empty-pool
 * blocks describe; a block about another tier, or Any, overrides it here.
 */
function ratedCard(overrides = {}) {
  const pool = overrides.pool ?? [poolSpot()];
  return stripCard({
    reachLimitMinutes: 45,
    ...overrides,
    pool,
    bestReach: overrides.bestReach ?? pool[0] ?? null,
  });
}

/** One joined location, which is all the strip needs to decide it has something to draw. */
function spot(overrides = {}) {
  return {
    id: 1,
    name: 'Bamburgh Beach',
    lat: 55.61,
    lng: -1.71,
    regionName: 'Northumberland & Tyneside',
    rid: 'Northumberland & Tyneside',
    skySubject: true,
    bortleClass: 3,
    scores: [4],
    ...overrides,
  };
}

/**
 * One point per non-away window — the ORDINARY case, and the default fixture for that reason.
 *
 * <p>The default used to be an empty {@code Map}, which every assertion survived because nothing
 * read it but the mocked {@code drawGeo}. It no longer decides the unscored mark (that is
 * {@code bestRating}), but a strip whose every window has an empty field is still not the state
 * these tests describe. Built FROM the cards being rendered, so a test that passes its own set
 * gets points for its own windows rather than for a key it never used.
 *
 * @param {Array} cards the thumbnail descriptors being rendered
 * @returns {Map} window key → one kernel point
 */
function scoredWindows(cards) {
  return new Map(cards
    .filter((card) => !card.away)
    .map((card) => [card.key, [{
      id: 1, name: 'Bamburgh Beach', lat: 55.61, lng: -1.71, rid: 'Northumberland & Tyneside', r: [4],
    }]]));
}

/**
 * Renders and lets the geometry promise settle.
 *
 * <p>`await act` rather than a bare render: the strip resolves {@link load} on mount and bumps a
 * nonce when it lands, which is a state update React warns about if it happens outside an act
 * scope. Flushing it here also means every assertion below runs against the state the strip
 * settles into rather than its first frame.
 */
async function renderStrip({ wrap = (node) => node, ...props } = {}) {
  const onOpenWindow = vi.fn();
  const cards = props.cards ?? [stripCard()];
  // ⚠️ Computed ONCE, outside both JSX trees below, and reused by `rerender()` — not called fresh
  // each time. `spot()`/`scoredWindows(cards)` return a NEW array/Map on every call, and a flip test
  // that rebuilt them per render would give `paint` (and so `measureAndPaint`) a new prop identity
  // on every `rerender()`, which fires the hook's OWN natural repaint regardless of whether the
  // branch-flip fix under test does anything at all — the exact false-positive this file's
  // repaint-on-flip test exists to rule out. Production holds these references stable across a pure
  // `isMobile` re-render (they come from context state, not a fresh literal per render), so a stable
  // fixture here is the faithful one, not merely the convenient one.
  const spots = props.spots ?? [spot()];
  const pointSets = props.pointSets ?? scoredWindows(cards);
  let rerenderRoot;
  let unmountRoot;
  await act(async () => {
    const result = render(wrap(
      <WindowFirstHeatStrip
        spots={spots}
        todayStr={TODAY}
        onOpenWindow={onOpenWindow}
        {...props}
        cards={cards}
        pointSets={pointSets}
      />,
    ));
    rerenderRoot = result.rerender;
    unmountRoot = result.unmount;
  });
  // Re-renders the SAME props this call used — a flip test calls this once, mutates the hook mock,
  // then `await rerender()` with no arguments to re-commit against the new branch, rather than
  // needing to reconstruct the element itself. Wrapped in its own `act` for the same reason the
  // initial render is: the branch flip mounts/unmounts the `--wf-dh-h` effect.
  const rerender = async () => act(async () => {
    rerenderRoot(wrap(
      <WindowFirstHeatStrip
        spots={spots}
        todayStr={TODAY}
        onOpenWindow={onOpenWindow}
        {...props}
        cards={cards}
        pointSets={pointSets}
      />,
    ));
  });
  const unmount = async () => act(async () => { unmountRoot(); });
  return { onOpenWindow, rerender, unmount };
}

/**
 * jsdom's `getContext('2d')` returns null, and the strip now reads a null context as "this browser
 * cannot give us a canvas" — the guard P0 left to whoever mounts one — and answers by dropping the
 * canvases entirely. So the stub returns an OBJECT, the smallest thing that is not null: `drawGeo`
 * is mocked and nothing here paints into it. The null case is a named test of its own below.
 */
let originalGetContext;
beforeEach(() => {
  originalGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = () => ({});
});
afterEach(() => {
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  vi.clearAllMocks();
});

/**
 * Gives every element a measurable content box, which jsdom otherwise reports as 0.
 *
 * <p>Without it the strip's measurement gate declines and nothing paints — which is the correct
 * behaviour under jsdom and is asserted in its own test, but it makes every assertion about the
 * CALL unreachable. The stub is per test and restored after, so nothing else in the file sees a
 * fake layout.
 *
 * <p><b>What it does NOT prove.</b> The property is defined on {@code Element.prototype}, so every
 * element answers the same number — the button, the grid and the well alike. The component's choice
 * to measure the unpadded well rather than the padded button (which would need the prototype's
 * `- 12` constant subtracted) is therefore invisible here, and is a browser claim.
 */
async function withMeasuredThumbs(px, run) {
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
  Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => px });
  try {
    // AWAITED inside the try, not returned from it: `return run()` hands the promise back and the
    // `finally` restores the real descriptor before the render has measured anything, so every
    // assertion reads jsdom's 0 and the calls never happen.
    await run();
  } finally {
    if (original) Object.defineProperty(Element.prototype, 'clientWidth', original);
    else delete Element.prototype.clientWidth;
  }
}

/**
 * Gives each canvas well its OWN measurable width, in render order, while every other element
 * answers the first of them.
 *
 * <p>The discriminating half of {@link withMeasuredThumbs}. That stub defines one getter on
 * `Element.prototype`, so the grid, the button and every well answer the same number and a paint
 * that measured once and spent it on all six would pass — which is exactly the mutation the matrix's
 * per-card measurement exists to prevent. This keys on the well's own test id and hands out the
 * supplied widths in the order the wells are read.
 *
 * @param {number[]} widths one width per well, in DOM order
 * @param {Function} run    the render to make under the stub
 */
async function withWellWidths(widths, run) {
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
  const seen = new Map();
  Object.defineProperty(Element.prototype, 'clientWidth', {
    configurable: true,
    get() {
      if (this.dataset?.testid !== 'wf-heat-well') return widths[0];
      if (!seen.has(this)) seen.set(this, seen.size);
      return widths[seen.get(this)] ?? widths[widths.length - 1];
    },
  });
  try {
    // AWAITED inside the try — see `withMeasuredThumbs` for why returning the promise restores the
    // real descriptor before anything has measured.
    await run();
  } finally {
    if (original) Object.defineProperty(Element.prototype, 'clientWidth', original);
    else delete Element.prototype.clientWidth;
  }
}

describe('WindowFirstHeatStrip — which windows it draws', () => {
  it('draws one thumbnail per card, in the order it was handed them', async () => {
    // The strip's whole claim is that it is a time axis, so the order is the payload's and nothing
    // here may sort. (Through M1 an Order control could rank the card list below; that control and
    // that list both went at M2, so time is the only order this pane has.)
    await renderStrip({
      cards: [
        stripCard(),
        stripCard({ key: '2026-08-05:SUNRISE', date: '2026-08-05', dow: 'Wed', sunrise: true, label: 'Tomorrow sunrise', time: '05:20' }),
      ],
    });

    const names = screen.getAllByTestId('wf-heat-card').map((c) => c.textContent);
    expect(names[0]).toContain('Tonight Sunset');
    expect(names[1]).toContain('Tomorrow sunrise');
  });

  describe('the whole-day horizon (today to T+3): 8, 7 or 6 events, never a half-empty far column', () => {
    const DAYS = ['2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07'];

    /** One card per (day, event) in the given list, chronological as the payload is. */
    function horizonCards(events) {
      return events.map(([date, type]) => stripCard({
        key: `${date}:${type}`,
        date,
        targetType: type,
        sunrise: type === 'SUNRISE',
        label: `${date} ${type}`,
      }));
    }

    const both = (date) => [[date, 'SUNRISE'], [date, 'SUNSET']];

    it('draws four full columns from eight events, with no hole and no hole copy', async () => {
      await renderStrip({ cards: horizonCards(DAYS.flatMap(both)) });

      expect(screen.getAllByTestId('wf-heat-card')).toHaveLength(8);
      expect(screen.queryAllByTestId('wf-heat-empty')).toHaveLength(0);
      expect(screen.queryByText('past the end of the forecast')).toBeNull();
    });

    it('draws seven events with only the first day\'s morning hole, worded, and no end hole', async () => {
      await renderStrip({
        cards: horizonCards([['2026-08-04', 'SUNSET'], ...DAYS.slice(1).flatMap(both)]),
      });

      expect(screen.getAllByTestId('wf-heat-card')).toHaveLength(7);
      const holes = screen.getAllByTestId('wf-heat-empty');
      expect(holes).toHaveLength(1);
      expect(holes[0]).toHaveTextContent('this morning has gone');
      expect(screen.queryByText('past the end of the forecast')).toBeNull();
    });

    it('draws six events on three days as three full columns', async () => {
      await renderStrip({ cards: horizonCards(DAYS.slice(1).flatMap(both)) });

      expect(screen.getAllByTestId('wf-heat-card')).toHaveLength(6);
      expect(screen.getAllByTestId('wf-heat-day')).toHaveLength(3);
      expect(screen.queryAllByTestId('wf-heat-empty')).toHaveLength(0);
    });
  });

  it('withdraws entirely when there is no catalogue to draw', async () => {
    // §7.2's named degrade: a scores fetch that failed, or a session with no roster. Six empty
    // coastlines under a header claiming to summarise them would be worse than nothing, and the
    // window rows below are unaffected either way.
    await act(async () => {
      render(<WindowFirstHeatStrip cards={[stripCard()]} spots={[]} todayStr={TODAY} />);
    });
    expect(screen.queryByTestId('wf-heat-strip')).toBeNull();
  });

  it('withdraws entirely when there are no windows', async () => {
    await act(async () => {
      render(<WindowFirstHeatStrip cards={[]} spots={[spot()]} todayStr={TODAY} />);
    });
    expect(screen.queryByTestId('wf-heat-strip')).toBeNull();
  });
});

describe('WindowFirstHeatStrip — what a card says', () => {
  it('names its window, its time and its verdict in the accessible name', async () => {
    // Composed from REAL TEXT rather than an aria-label, which would REPLACE name-from-contents and
    // drop the verdict — the defect that cost a review round when the heatmap cells were named. The
    // day heading and the sun word are aria-hidden because the hidden phrase says the same thing in
    // words. With an empty pool the best-reach clause is the design's own "nothing in reach".
    await renderStrip();
    expect(screen.getByRole('button', { name: 'Open Tonight Sunset on the map, 21:11, Worth it, no locations within 45 min, best, nothing in reach' }))
      .toBeInTheDocument();
  });

  it('counts the pool and names the best-reach spot in the accessible name', async () => {
    // Plan §3 rule 15: the sentence counts what is actually RENDERED. The histogram draws the pool
    // and the row beneath it names its head, so both are in the name — the pool count verbatim, and
    // the spot's stars spelled out because ★ is an icon rather than a word.
    //
    // Five rated (clearing the minimum-sample gate) rather than the original two, so the band counts
    // are voiced too (S2: `spreadBandsSpoken`, non-zero bands only, highest first). The pool clause
    // names the tier the visible label names — "within 45 min", the lens bar's own long form — not
    // the tooltip's "within reach" (spread-row-plan.md §2 #5, §6 Q1).
    await renderStrip({
      cards: [ratedCard({
        pool: [
          poolSpot(),
          poolSpot({ locationId: 2, locationName: 'Blyth', rating: 2 }),
          poolSpot({ locationId: 3, locationName: 'Alnmouth', rating: 3 }),
          poolSpot({ locationId: 4, locationName: 'Amble', rating: 3 }),
          poolSpot({ locationId: 5, locationName: 'Seahouses', rating: 5 }),
        ],
      })],
    });
    expect(screen.getByRole('button', {
      name: 'Open Tonight Sunset on the map, 21:11, Worth it, 5 locations within 45 min, 1 at 5 stars, 1 at 4 stars, 2 at 3 stars, 1 at 2 stars, best Bamburgh Beach, 4 stars, Northumberland & Tyneside, 40 min, leave 20:11',
    })).toBeInTheDocument();
  });

  it('drops the tier from the name when a drive in the pool is unknown', async () => {
    // An unknown drive passes every tier, so a pool holding one was not wholly gated at 45 minutes
    // and neither the label nor the sentence may claim it was (S2: the pool-wide `withinReach`, not
    // `card.reachMeasured`). Bars mode — a pool that clears the gate, with the one spot the reader
    // will see (the best-reach head) missing a drive time. The bare "5 locations" is exactly what
    // the sentence said before the label existed.
    const pool = [
      poolSpot({ driveMinutes: null }),
      poolSpot({ locationId: 2, locationName: 'Blyth', driveMinutes: 20 }),
      poolSpot({ locationId: 3, locationName: 'Alnmouth', driveMinutes: 20 }),
      poolSpot({ locationId: 4, locationName: 'Amble', driveMinutes: 20 }),
      poolSpot({ locationId: 5, locationName: 'Seahouses', driveMinutes: 20 }),
    ];
    await renderStrip({ cards: [ratedCard({ pool })] });
    expect(screen.getByRole('button', {
      name: 'Open Tonight Sunset on the map, 21:11, Worth it, 5 locations, 5 at 4 stars, best Bamburgh Beach, 4 stars, Northumberland & Tyneside',
    })).toBeInTheDocument();
  });

  it('leaves a plain topic out of the accessible name — the day header says it once, the card keeps only clocked ones', async () => {
    // `ratedCard()`'s default pool is one rated spot — below the minimum-sample gate, so the pool
    // clause keeps its "N locations within 45 min" lead (SC 2.5.3 — the visible label says as much)
    // followed by the row's own compact "1/1 rated". glance-topic-strip-plan.md R5: the spoken sentence loses
    // exactly the clauses the visible labels lose, and both read one list.
    await renderStrip({
      cards: [ratedCard({
        badges: [
          { type: 'AURORA', label: 'Aurora', rarityRank: 1 },
          { type: 'KING_TIDE', label: 'King tide', rarityRank: 3 },
        ],
      })],
    });
    expect(screen.getByRole('button', {
      name: 'Open Tonight Sunset on the map, 21:11, Worth it, 1 location within 45 min, 1 of 1 rated, best Bamburgh Beach, 4 stars, Northumberland & Tyneside, 40 min, leave 20:11',
    })).toBeInTheDocument();
  });

  it('adds "best bet" to the name of the window the forecast picked', async () => {
    await renderStrip({ cards: [stripCard({ pickKind: 'best' })] });
    expect(screen.getByRole('button', {
      name: 'Open Tonight Sunset on the map, 21:11, Worth it, no locations within 45 min, best, nothing in reach, best bet',
    })).toBeInTheDocument();
  });

  it('adds "also good" for the runner-up, which P2\'s strip had no room to say', async () => {
    await renderStrip({ cards: [stripCard({ pickKind: 'also' })] });
    expect(screen.getByRole('button', {
      name: 'Open Tonight Sunset on the map, 21:11, Worth it, no locations within 45 min, best, nothing in reach, also good',
    })).toBeInTheDocument();
  });

  it('renders each pick as a passive span in the border, never a nested control', async () => {
    // Interactive content inside a <button> is invalid HTML, and the day rail's own equivalent WAS
    // a button (it opened the pick dialog). The legend states the pick; the dialog stays reachable
    // from the window row's own pick badge, which is where the prose it opens belongs.
    await renderStrip({ cards: [stripCard({ pickKind: 'best' })] });

    // The card is a `div` holding exactly ONE button, the stretched `wf-heat-card-button` that is its
    // whole control (a11y-heat-card-plan.md). The legend is not a second one: nothing nested in it.
    const card = screen.getByTestId('wf-heat-card');
    expect(card.tagName).toBe('DIV');
    expect(card).toHaveAttribute('data-control', 'true');
    const inside = within(card).getAllByRole('button');
    expect(inside).toHaveLength(1);
    expect(inside[0]).toBe(screen.getByTestId('wf-heat-card-button'));
    expect(within(screen.getByTestId('wf-heat-legend')).queryAllByRole('button')).toHaveLength(0);

    const legend = screen.getByTestId('wf-heat-legend');
    expect(legend.tagName).toBe('SPAN');
    expect(legend).toHaveTextContent('Best bet');
    expect(legend).toHaveAttribute('data-pick', 'best');
    expect(card).toHaveClass('best');
  });

  /**
   * ⚠️ §6 clause 7 on the card's two empty-pool words.
   *
   * <p>An unknown drive passes every tier (plan §2.5), so a reader with no home postcode has every
   * gate open — an empty pool then means this window has no sky-gated slots at all, and "in reach"
   * blames a control that did nothing. Found by an adversarial review of M5, which had fixed the
   * same claim in the window popup and stopped there. Both the visible line and the histogram's
   * tooltip read the SAME field, so they cannot come apart.
   */
  describe('when no drive time exists for the tier to gate on', () => {
    it('says "nothing to show" rather than "nothing in reach"', async () => {
      await renderStrip({ cards: [stripCard({ pool: [], reachMeasured: false })] });
      expect(screen.getByTestId('wf-heat-best')).toHaveTextContent('nothing to show');
      expect(screen.getByTestId('wf-heat-best')).not.toHaveTextContent('reach');
    });

    it('says it the same way in the histogram tooltip', async () => {
      await renderStrip({ cards: [stripCard({ pool: [], reachMeasured: false })] });
      expect(screen.getByTestId('wf-heat-spread'))
        .toHaveAttribute('title', 'Nothing to show for this one.');
    });

    it('still says "in reach" where a drive time exists, which is the ordinary case', async () => {
      // The control, so neither branch can be deleted by making the other unconditional.
      await renderStrip({ cards: [stripCard({ pool: [], reachMeasured: true })] });
      expect(screen.getByTestId('wf-heat-best')).toHaveTextContent('nothing in reach');
      expect(screen.getByTestId('wf-heat-spread'))
        .toHaveAttribute('title', 'Nothing within reach for this one.');
    });
  });

  it('renders the runner-up legend with its own word and its own border class', async () => {
    await renderStrip({ cards: [stripCard({ pickKind: 'also' })] });
    const legend = screen.getByTestId('wf-heat-legend');
    expect(legend).toHaveTextContent('Also good');
    expect(legend).toHaveAttribute('data-pick', 'also');
    expect(screen.getByTestId('wf-heat-card')).toHaveClass('also');
  });

  it('renders NO legend when the payload carries no pick for this window', async () => {
    // The state an away origin produces: `buildWindowCards` withholds a pick naming a scoped-out
    // region, and nothing here may reconstruct one (plan-matrix A4/D-5).
    await renderStrip({ cards: [stripCard({ pickKind: null })] });
    expect(screen.queryByTestId('wf-heat-legend')).toBeNull();
    const card = screen.getByTestId('wf-heat-card');
    expect(card).not.toHaveClass('best');
    expect(card).not.toHaveClass('also');
  });

  it('takes the verdict word from the payload and publishes the verdict it came from', async () => {
    // D3/A1: the vocabulary is `VERDICT_LABEL`'s and the design's own ≥3.7/≥2.8 thresholds are not
    // ported. The attribute is what the stylesheet colours off, so the word and the hue come from
    // one field rather than two.
    await renderStrip({ cards: [stripCard({ verdict: 'STAND_DOWN', verdictLabel: 'Poor' })] });

    const verdict = screen.getByTestId('wf-heat-verdict');
    expect(verdict).toHaveTextContent('Poor');
    expect(verdict).toHaveAttribute('data-verdict', 'STAND_DOWN');
  });

  it('⚠️ prints the served LABEL even when it contradicts every rating on the card', async () => {
    // The mutation this file exists to survive. A client threshold (the design's `vWord(avg)`)
    // would read the ratings and print "Worth it" here; the served verdict says STAND_DOWN and the
    // card must say Poor. The pool is deliberately all 5★ so the two answers cannot coincide.
    await renderStrip({
      cards: [ratedCard({
        verdict: 'STAND_DOWN',
        verdictLabel: 'Poor',
        pool: [poolSpot({ rating: 5 }), poolSpot({ locationId: 2, locationName: 'Blyth', rating: 5 })],
      })],
    });
    expect(screen.getByTestId('wf-heat-verdict')).toHaveTextContent('Poor');
    expect(screen.getByTestId('wf-heat-card')).toHaveClass('vp');
  });

  it('tints the whole card by the served verdict, one class per band', async () => {
    const tint = async (verdict, verdictLabel) => {
      cleanup();
      await renderStrip({ cards: [stripCard({ verdict, verdictLabel })] });
      return screen.getByTestId('wf-heat-card').className;
    };
    expect(await tint('WORTH_IT', 'Worth it')).toContain('vg');
    expect(await tint('MAYBE', 'Maybe')).toContain('vm');
    expect(await tint('STAND_DOWN', 'Poor')).toContain('vp');
  });

  it('renders an AWAITING window as Not scored, and takes no tint at all', async () => {
    // Neither AWAITING nor an away cell is a judgement about the sky, so a coloured card would read
    // as a fourth grade.
    await renderStrip({ cards: [stripCard({ verdict: 'AWAITING', verdictLabel: 'Not scored' })] });
    expect(screen.getByTestId('wf-heat-verdict')).toHaveTextContent('Not scored');
    const card = screen.getByTestId('wf-heat-card');
    expect(card.className).not.toMatch(/\bv[gmp]\b/);
  });

  it('says SUNSET or SUNRISE as a word, never an arrow', async () => {
    // The design's own call and it is right: a down arrow for sunset reads as a falling forecast.
    //
    // ⚠️ ['SUNRISE', 'SUNSET'], not day order — the desktop default renders the ROW-MAJOR structure
    // (matrix-axis plan §6 D1/D3): the whole sunrise row's cards, in day order, come before the
    // whole sunset row's, so this fixture's tomorrow-sunrise card (day 2's AM cell) precedes
    // today's sunset (day 1's PM cell) in DOM order even though today renders in the first column.
    await renderStrip({
      cards: [
        stripCard(),
        stripCard({ key: '2026-08-05:SUNRISE', date: '2026-08-05', targetType: 'SUNRISE', dow: 'Wed', sunrise: true, label: 'Tomorrow sunrise', time: '05:20' }),
      ],
    });
    expect(screen.getAllByTestId('wf-heat-sun').map((s) => s.textContent))
      .toEqual(['SUNRISE', 'SUNSET']);
  });

  it('tints the sunrise/sunset chip by which one it is (matrix-axis plan D13)', async () => {
    // Both in one render — kills the swap mutant (am/pm reversed) and the constant mutant (both
    // cards landing on the same class) at once.
    await renderStrip({
      cards: [
        stripCard(),
        stripCard({ key: '2026-08-05:SUNRISE', date: '2026-08-05', targetType: 'SUNRISE', dow: 'Wed', sunrise: true, label: 'Tomorrow sunrise', time: '05:20' }),
      ],
    });
    // ⚠️ Row-major order (see the test above): the sunrise row's card precedes the sunset row's.
    const [sunrise, sunset] = screen.getAllByTestId('wf-heat-sun');
    expect(sunset).toHaveClass('wf-hc-sun', 'pm');
    expect(sunset).not.toHaveClass('am');
    expect(sunrise).toHaveClass('wf-hc-sun', 'am');
    expect(sunrise).not.toHaveClass('pm');
  });
});

describe('WindowFirstHeatStrip — the spread histogram (bars mode, above the minimum-sample gate)', () => {
  const pool = (...ratings) => ratings.map((rating, index) => poolSpot({
    key: String(index + 1), locationId: index + 1, locationName: `Spot ${index + 1}`, rating,
  }));

  it('draws one bar per star band, lowest first, and fills only the bands that hold something', async () => {
    // Six rated, all rated (clears the minimum-sample gate: rated ≥ 5 and rated·2 ≥ total), so the
    // row reads as a distribution rather than as a variable-length list — an empty band is a
    // hairline, not an absence. No sixth, unrated bar here: nothing in this pool is unrated.
    await renderStrip({ cards: [ratedCard({ pool: pool(3, 3, 3, 3, 5, 5) })] });
    expect(screen.queryByTestId('wf-heat-spread-bar-unrated')).toBeNull();
    const bars = screen.getAllByTestId('wf-heat-spread-bar');
    expect(bars.map((b) => b.getAttribute('data-star'))).toEqual(['1', '2', '3', '4', '5']);
    // The 3★ band holds four and is the tallest, so it takes the full 13px; the 5★ band holds two
    // of that four and takes half of it. An empty band is a 1px hairline rather than nothing.
    // (The one-in-twenty case, where the proportion would round away and the floor catches it, is
    // pinned in `windowFirstSpread.test.js`.)
    expect(bars[2]).toHaveStyle({ height: '13px' });
    expect(bars[4]).toHaveStyle({ height: '7px' });
    expect(bars[0]).toHaveStyle({ height: '1px' });
  });

  it('counts the POOL in its tooltip, not the sum of the bars, and names the remainder', async () => {
    // A10, and the property the copy exists to disclose. Five rated and two not: the bars sum to
    // five, the count says seven, and the difference is stated rather than left to be noticed.
    await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 3, 3, 3, null, null) })] });
    expect(screen.getByTestId('wf-heat-spread')).toHaveAttribute(
      'title',
      '7 locations within reach — 2 at 5★, 0 at 4★, 3 at 3★, 0 at 2★, 0 at 1★ · 2 not yet rated',
    );
  });

  it('never says "scored" of the pool count', async () => {
    // Plan §3 rule 5: the count is places to go, which is the statement the lens readout already
    // makes — never "N of M scored", a count of our own data dressed as a fact about the sky.
    await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 5, 5, 5, null) })] });
    const title = screen.getByTestId('wf-heat-spread').getAttribute('title');
    expect(title).toContain('6 locations within reach');
    expect(title).not.toMatch(/scored\b(?! yet)/);
  });

  it('names the remainder in the accessible name too, via unratedPhrase, in bars mode', async () => {
    // The one property `unratedPhrase` exists to protect (A10): the count `N > Σbars` has to reach
    // the reader who cannot see the bars, not just the pointer-only tooltip. A mutant that dropped
    // `unratedPhrase` from the bars-mode spoken sentence left the suite silent about it — this is the
    // only accessible-name assertion in the file that would catch that specific deletion.
    await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 5, 5, 5, null, null) })] });
    expect(screen.getByRole('button', {
      name: 'Open Tonight Sunset on the map, 21:11, Worth it, 7 locations within 45 min, 5 at 5 stars, 2 not yet rated, best Spot 1, 5 stars, Northumberland & Tyneside, 40 min, leave 20:11',
    })).toBeInTheDocument();
  });

  it('draws no histogram at all on an away cell', async () => {
    // There is no card behind an away window, so there is no pool — and an empty histogram beside
    // "nothing in reach" would be a claim about a night nobody forecast.
    await renderStrip({ cards: [stripCard({ away: true, verdict: null, verdictLabel: 'Not forecast' })] });
    expect(screen.queryByTestId('wf-heat-spread')).toBeNull();
  });

  describe('the unrated remainder as a sixth, hatched bar (Part 2 of the minimum-sample rule)', () => {
    it('draws the hatched bar with its own class', async () => {
      await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 5, 5, 5, null, null) })] });
      expect(screen.getByTestId('wf-heat-spread-bar-unrated')).toHaveClass('wf-hc-hist-unrated');
    });

    it('draws it to the LEFT of the five bands, never the right', async () => {
      // Under-reporting is this project's safe direction, and a tall bar at the reading's right
      // edge would read as good news at a glance.
      await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 5, 5, 5, null, null) })] });
      const bar = screen.getByTestId('wf-heat-spread-bar-unrated');
      const allBars = screen.getAllByTestId(/^wf-heat-spread-bar/);
      expect(allBars[0]).toBe(bar);
      expect(allBars.slice(1).map((b) => b.getAttribute('data-star'))).toEqual(['1', '2', '3', '4', '5']);
    });

    it('scales against the bands\' own tallest band when the unrated count is smaller', async () => {
      // 2 unrated against a tallest band of 5 (the 5★ band) — smaller than the tallest band.
      await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 5, 5, 5, null, null) })] });
      expect(screen.getByTestId('wf-heat-spread-bar-unrated')).toHaveStyle({ height: '5px' });
    });

    it('has no footer note for the hatched bar — the legend\'s "not rated yet" swatch already says it', async () => {
      await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 5, 5, 5, null, null) })] });
      expect(screen.getByTestId('wf-heat-spread-bar-unrated')).toBeInTheDocument();
      expect(screen.queryByTestId('wf-heat-spread-unrated-note')).toBeNull();
      expect(screen.getByTestId('wf-heat-foot')).not.toHaveTextContent('hatched bar');
      expect(screen.getByTestId('wf-heat-key-hatch')).toHaveTextContent('not rated yet');
    });

    it('draws no sixth bar when nothing in the pool is unrated', async () => {
      await renderStrip({ cards: [ratedCard({ pool: pool(3, 3, 3, 3, 5, 5) })] });
      expect(screen.queryByTestId('wf-heat-spread-bar-unrated')).toBeNull();
    });

    it('shares the bands\' own scale rather than a scale of its own, so a big remainder shrinks the bands to match', async () => {
      // 10 rated, split evenly across two bands (5 apiece, so the tallest BAND is 5) and 8 unrated
      // — the unrated count is now the tallest thing on the row, so the bands must shrink against
      // the SAME scale rather than each drawing at their own full height. Coverage still clears the
      // gate (10·2 = 20 ≥ 18), which an unrated count larger than the total RATED count could not.
      await renderStrip({
        cards: [ratedCard({
          pool: pool(
            3, 3, 3, 3, 3, 4, 4, 4, 4, 4,
            null, null, null, null, null, null, null, null,
          ),
        })],
      });
      const unrated = screen.getByTestId('wf-heat-spread-bar-unrated');
      const bands = screen.getAllByTestId('wf-heat-spread-bar');
      expect(unrated).toHaveStyle({ height: '13px' }); // the new scale's own maximum
      // 5 of 8 on the shared scale (round(5/8*13) = 8px), not 5 of 5 on the bands' own (13px).
      expect(bands[2]).toHaveStyle({ height: '8px' });
      expect(bands[3]).toHaveStyle({ height: '8px' });
    });

    it('⚠️ draws no sixth bar for a BELOW-GATE card with real unrated places — `unratedBar` alone is not "is the bar drawn"', async () => {
      // `unratedBar(spread)` answers non-null here (the pool has a real remainder), but `state.bars`
      // is false (only 1 of 4 rated, below the absolute floor) — the render never draws the sixth bar.
      await renderStrip({ cards: [ratedCard({ pool: pool(4, null, null, null) })] });
      expect(screen.queryByTestId('wf-heat-spread-bar-unrated')).toBeNull();
    });

  });
});

describe('WindowFirstHeatStrip — below the minimum-sample gate: text instead of bars', () => {
  const pool = (...ratings) => ratings.map((rating, index) => poolSpot({
    key: String(index + 1), locationId: index + 1, locationName: `Spot ${index + 1}`, rating,
  }));

  it('⚠️ an empty pool is NOT a gate failure — it keeps the pre-existing five-hairline picture', async () => {
    // Reverted after adversarial review: an earlier cut of this rule put NEW text on an empty pool
    // ("nothing in reach"), which doubled the Best row's identical "nothing in reach" right below
    // it. An empty pool has no sample to distrust — there is nothing to show, not too little of it —
    // so `spreadRowState` answers `bars: true` for it exactly as it always did.
    await renderStrip({ cards: [stripCard()] });
    expect(screen.getByTestId('wf-heat-spread'))
      .toHaveAttribute('title', 'Nothing within reach for this one.');
    expect(screen.queryByTestId('wf-heat-spread-note')).toBeNull();
    expect(screen.getAllByTestId('wf-heat-spread-bar')).toHaveLength(5);
    expect(screen.queryByTestId('wf-heat-spread-bar-unrated')).toBeNull();
  });

  it('says "nothing to show", not "nothing in reach", in the empty pool\'s tooltip when the tier had nothing to gate on', async () => {
    await renderStrip({ cards: [stripCard({ pool: [], reachMeasured: false })] });
    expect(screen.getByTestId('wf-heat-spread'))
      .toHaveAttribute('title', 'Nothing to show for this one.');
    expect(screen.queryByTestId('wf-heat-spread-note')).toBeNull();
    expect(screen.getAllByTestId('wf-heat-spread-bar')).toHaveLength(5);
  });

  it('says "none rated yet" for a real, non-empty pool with nothing rated in it', async () => {
    // The ordinary far-horizon state — T+4 is never evaluated — not an edge case.
    await renderStrip({
      cards: [ratedCard({ pool: pool(null, null, null, null, null, null, null, null) })],
    });
    expect(screen.getByTestId('wf-heat-spread-note').textContent).toBe('none rated yet');
    expect(screen.queryByTestId('wf-heat-spread-bar')).toBeNull();
    expect(screen.queryByTestId('wf-heat-spread-bar-unrated')).toBeNull();
  });

  it('names both figures — the COMPACT "N/M rated", never "N of M rated" — for a real sample too small to trust', async () => {
    // Production shape this rule exists for: one rated location in a much larger pool. Compact, not
    // "1 of 11 rated": measured against the real card grid at 320/375/640px, the "of" form overflows
    // the value column for a realistic large pool even at a reduced 10px type (plan-matrix-plan.md
    // A27's measurement table).
    await renderStrip({
      cards: [ratedCard({ pool: pool(4, null, null, null, null, null, null, null, null, null, null) })],
    });
    expect(screen.getByTestId('wf-heat-spread-note').textContent).toBe('1/11 rated');
  });

  it('names both figures at the exact boundary — 4/4, one short of the absolute floor', async () => {
    await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 5, 5) })] });
    expect(screen.getByTestId('wf-heat-spread-note').textContent).toBe('4/4 rated');
  });

  it('draws bars once the fifth rated location clears the absolute floor', async () => {
    await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 5, 5, 5) })] });
    expect(screen.queryByTestId('wf-heat-spread-note')).toBeNull();
    expect(screen.getAllByTestId('wf-heat-spread-bar')).toHaveLength(5);
  });

  it('names both figures at the coverage boundary — 5/11, one short of half', async () => {
    await renderStrip({
      cards: [ratedCard({ pool: pool(5, 5, 5, 5, 5, null, null, null, null, null, null) })],
    });
    expect(screen.getByTestId('wf-heat-spread-note').textContent).toBe('5/11 rated');
  });

  it('draws bars once the pool reaches exactly half rated — the coverage boundary is inclusive', async () => {
    await renderStrip({
      cards: [ratedCard({ pool: pool(5, 5, 5, 5, 5, null, null, null, null, null) })],
    });
    expect(screen.queryByTestId('wf-heat-spread-note')).toBeNull();
    expect(screen.getAllByTestId('wf-heat-spread-bar')).toHaveLength(5);
  });

  it('the note never wraps — `white-space: nowrap` on `.wf-hc-hist-note`', async () => {
    // A4: the row reserves one line (`.wf-hc-pls > span`'s `min-height: 20px`), unlike the Best
    // row's own `.wf-hc-pv2` slot, which is built to absorb a second line. A wrap here would push
    // every row below it out of alignment with its neighbour. Asserted through the class, since
    // jsdom computes no layout and cannot measure an actual line count — the real-grid width
    // measurement lives in the browser-verification report, not in this suite.
    await renderStrip({ cards: [ratedCard({ pool: pool(4, null, null, null, null, null, null, null, null, null, null) })] });
    // The class rides the OUTER container (`wf-heat-spread`), which also carries the tooltip — the
    // inner `wf-heat-spread-note` span is bare text with no class of its own.
    expect(screen.getByTestId('wf-heat-spread')).toHaveClass('wf-hc-hist-note');
  });

  /**
   * The row, the tooltip and the spoken sentence must agree on the STATE they describe — but below
   * the gate the tooltip deliberately says MORE than the row (the pool size, and for a partial
   * sample the rated count), so "agree" here means "consistent", never "identical text". One
   * fixture per state, checked all three ways at once.
   */
  describe('the row, the tooltip and the spoken sentence are consistent', () => {
    it('in the empty-pool state — bars, not text, and the ORIGINAL two tooltip sentences', async () => {
      await renderStrip({ cards: [stripCard()] });
      expect(screen.queryByTestId('wf-heat-spread-note')).toBeNull();
      expect(screen.getAllByTestId('wf-heat-spread-bar')).toHaveLength(5);
      expect(screen.getByTestId('wf-heat-spread')).toHaveAttribute('title', 'Nothing within reach for this one.');
      // The spoken sentence stays silent about the pool here — `bestReachLine`'s own "best, nothing
      // in reach" clause already states the identical fact, and saying it twice would be the
      // one-fact-said-twice defect this file's header comment warns against.
      expect(screen.getByRole('button', { name: 'Open Tonight Sunset on the map, 21:11, Worth it, no locations within 45 min, best, nothing in reach' }))
        .toBeInTheDocument();
    });

    it('in the none-rated state — the row is bare, the tooltip keeps its lead and period, the sentence keeps the pool phrase', async () => {
      // `stripCard` directly, NOT `ratedCard` — `ratedCard`'s `bestReach: overrides.bestReach ??
      // pool[0] ?? null` treats an explicit `null` override as absent (`??` does not distinguish
      // "not provided" from "provided as null"), so it would still hand `bestReachLine` the pool's
      // first (unrated) spot. `stripCard`'s own default `bestReach: null` is exactly what this
      // state needs: a real, non-empty pool with nothing rated in it, and no best spot to name.
      await renderStrip({
        cards: [stripCard({ reachLimitMinutes: 45, pool: pool(null, null, null, null, null, null) })],
      });
      expect(screen.getByTestId('wf-heat-spread-note').textContent).toBe('none rated yet');
      // The tooltip has room the row does not — it keeps the ORIGINAL "lead — none rated yet."
      // sentence, unchanged since before this rule existed.
      expect(screen.getByTestId('wf-heat-spread'))
        .toHaveAttribute('title', '6 locations within reach — none rated yet.');
      // The spoken sentence keeps the pool phrase (SC 2.5.3 — visible text must appear in the
      // accessible name) and adds "none rated yet"; the best clause is suppressed because the
      // pool's own rated count is zero, not because of `notScored` (this window IS scored — its
      // `bestRating` is the fixture default 4 — the pool itself just holds no rated spot).
      expect(screen.getByRole('button', {
        name: 'Open Tonight Sunset on the map, 21:11, Worth it, 6 locations within 45 min, none rated yet',
      })).toBeInTheDocument();
    });

    it('in the partial-sample state — the row is compact, the tooltip names the rated count and remainder, the sentence keeps both', async () => {
      // The local `pool()` names its spots `Spot N`, not `Bamburgh Beach` — unlike `poolSpot()`'s
      // own default, used elsewhere in this file.
      await renderStrip({ cards: [ratedCard({ pool: pool(4, null, null, null) })] });
      expect(screen.getByTestId('wf-heat-spread-note').textContent).toBe('1/4 rated');
      expect(screen.getByTestId('wf-heat-spread'))
        .toHaveAttribute('title', '4 locations within reach — 1 rated · 3 not yet rated');
      const button = screen.getByRole('button', {
        name: 'Open Tonight Sunset on the map, 21:11, Worth it, 4 locations within 45 min, 1 of 4 rated, best Spot 1, 4 stars, Northumberland & Tyneside, 40 min, leave 20:11',
      });
      expect(button).toBeInTheDocument();
      // ⚠️ The defect this exact fixture was found with: the accessible name must never contain the
      // row's own "/" separator — a screen reader voices "1/4" as a fraction or a date, never as
      // the two counts it visually is. Read the name off the `aria-labelledby` target directly
      // (the `sr-only` sentence) rather than trusting the exact-match above alone, so a future edit
      // that reintroduces `facts.state.text` into the spoken sentence fails here even if some other
      // clause happened to make the exact-match pass.
      const nameId = button.getAttribute('aria-labelledby');
      expect(document.getElementById(nameId).textContent).not.toContain('/');
    });

    it('in the bars-drawn state — unchanged by this rule', async () => {
      await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 5, 5, 5) })] });
      expect(screen.queryByTestId('wf-heat-spread-note')).toBeNull();
      expect(screen.getByTestId('wf-heat-spread')).toHaveAttribute(
        'title',
        '5 locations within reach — 5 at 5★, 0 at 4★, 0 at 3★, 0 at 2★, 0 at 1★',
      );
      expect(screen.getByRole('button', {
        name: 'Open Tonight Sunset on the map, 21:11, Worth it, 5 locations within 45 min, 5 at 5 stars, best Spot 1, 5 stars, Northumberland & Tyneside, 40 min, leave 20:11',
      })).toBeInTheDocument();
    });
  });
});

/**
 * The Spread row's wrapper, pool label and printed counts (docs/engineering/spread-row-plan.md S2).
 *
 * <p>jsdom has no layout, so WHERE things sit is the cascade test's job (`spreadRowCascade.test.jsx`)
 * and the browser fixture's (plan §7); what is asserted here is the structure the stylesheet keys
 * on, the label's four tiers and its silences, the counts, and the sentence.
 */
describe('WindowFirstHeatStrip — the Spread row names its pool and prints its counts', () => {
  const pool = (...ratings) => ratings.map((rating, index) => poolSpot({
    key: String(index + 1), locationId: index + 1, locationName: `Spot ${index + 1}`, rating,
  }));
  /** n spots, all the same rating — for the counts that outgrow one digit. */
  const many = (count, rating) => pool(...Array.from({ length: count }, () => rating));
  const hist = () => screen.getByTestId('wf-heat-spread');
  const countsByStar = () => Object.fromEntries(
    screen.getAllByTestId('wf-heat-spread-count').map((el) => [el.getAttribute('data-star'), el.textContent]),
  );
  /** The card's accessible sentence — the `aria-labelledby` target, whatever the button is named. */
  const sentence = () => document.getElementById(
    screen.getByTestId('wf-heat-card-button').getAttribute('aria-labelledby'),
  ).textContent;

  describe('the wrapper', () => {
    it('lifts the label out of the shared grid: the auto column keeps only the time, the pill and the Best label', async () => {
      // The spec's own regression note: a longer label in the grid's shared `auto` column widens it
      // and pushes the `5★ <name>` row below out of shape. Asserted by structure, because
      // `getBoundingClientRect` reads 0 in jsdom — the wrapper is ONE grid child holding both the
      // label and the value, so nothing of the Spread row is left in either column.
      await renderStrip({ cards: [ratedCard({ pool: pool(3, 3, 3, 3, 5, 5) })] });
      const grid = screen.getByTestId('wf-heat-value-grid');
      const row = screen.getByTestId('wf-heat-spread-row');
      expect(row.parentElement).toBe(grid);
      expect(screen.getByTestId('wf-heat-spread-label').parentElement).toBe(row);
      expect(screen.getByTestId('wf-heat-spread-value').parentElement).toBe(row);
      expect(hist().parentElement).toBe(screen.getByTestId('wf-heat-spread-value'));
      expect(Array.from(grid.children).map((child) => child.className)).toEqual([
        'wf-hc-t', 'wf-hc-pv', 'wf-hc-sky', 'wf-hc-sprow', 'wf-hc-rt', 'wf-hc-pv2', 'wf-hc-tps',
      ]);
    });

    it('keeps the Best label the only label in the shared column when there is no rating to put there', async () => {
      await renderStrip({ cards: [stripCard()] });
      const grid = screen.getByTestId('wf-heat-value-grid');
      expect(Array.from(grid.children).map((child) => child.className)).toEqual([
        'wf-hc-t', 'wf-hc-pv', 'wf-hc-sky', 'wf-hc-sprow', 'wf-hc-k', 'wf-hc-pv2', 'wf-hc-tps',
      ]);
      expect(Array.from(grid.children).find((child) => child.className === 'wf-hc-k'))
        .toHaveTextContent('Best');
    });

    it('draws the label line in the below-gate text state too, inside the same wrapper', async () => {
      await renderStrip({ cards: [ratedCard({ pool: pool(4, null, null, null) })] });
      const row = screen.getByTestId('wf-heat-spread-row');
      expect(screen.getByTestId('wf-heat-spread-label')).toHaveTextContent('Spread(within 45m)');
      expect(screen.getByTestId('wf-heat-spread-note').textContent).toBe('1/4 rated');
      expect(screen.getByTestId('wf-heat-spread-value').parentElement).toBe(row);
      expect(screen.getByTestId('wf-heat-spread-value')).toContainElement(screen.getByTestId('wf-heat-spread-note'));
    });
  });

  describe('the qualifier — which pool the bars were counted over', () => {
    it.each([
      [45, '(within 45m)'],
      [90, '(within 1h30)'],
      [150, '(within 2h30)'],
    ])('names the %i-minute tier as %s when every drive in the pool is measured', async (reachLimitMinutes, text) => {
      await renderStrip({ cards: [ratedCard({ reachLimitMinutes, pool: pool(3, 3, 3, 3, 5, 5) })] });
      expect(screen.getByTestId('wf-heat-spread-qualifier').textContent).toBe(text);
      // Parenthesised in the markup, so what a text assertion reads is what a sighted reader sees,
      // and the label reads as the two lines the design stacks: the word, then its pool.
      expect(screen.getByTestId('wf-heat-spread-label')).toHaveTextContent(`Spread${text}`);
    });

    it('says "(any drive)" under Any — a claim of no gate, so it needs no measured drive', async () => {
      await renderStrip({
        cards: [ratedCard({ reachLimitMinutes: null, pool: pool(3, 3, 3, 3, 5, 5) })],
      });
      expect(screen.getByTestId('wf-heat-spread-qualifier').textContent).toBe('(any drive)');
    });

    it('says "(any drive)" under Any even when no drive in the pool is measured', async () => {
      // §4 #4: "(any drive)" is kept for every reader — it names no gate, so the unmeasured pool
      // that silences a finite tier cannot make it false.
      await renderStrip({
        cards: [ratedCard({
          reachLimitMinutes: null,
          reachMeasured: false,
          pool: pool(3, 3, 3, 3, 5, 5).map((s) => ({ ...s, driveMinutes: null })),
        })],
      });
      expect(screen.getByTestId('wf-heat-spread-qualifier').textContent).toBe('(any drive)');
    });

    /**
     * ⚠️ The pair a `card.reachMeasured` implementation fails. `reachMeasured` is true as soon as
     * ANY spot in the window has a drive, so a pool holding one unknown drive would wear
     * "(within 45m)" over bars that also count the place it never measured — and contradict its
     * own tooltip, which reads the pool-wide predicate. An unknown drive passes every tier.
     */
    const poolWithFirstDrive = (driveMinutes) => pool(3, 3, 3, 3, 5, 5)
      .map((spot, index) => (index === 0 ? { ...spot, driveMinutes } : spot));

    it('draws NO qualifier element on a 45-minute pool holding one unmeasured drive, though reachMeasured is true', async () => {
      await renderStrip({
        cards: [ratedCard({ reachMeasured: true, pool: poolWithFirstDrive(null) })],
      });
      expect(screen.queryByTestId('wf-heat-spread-qualifier')).toBeNull();
      expect(screen.getByTestId('wf-heat-spread-label').textContent).toBe('Spread');
      // The tooltip agrees: it too declines to claim reach for that pool.
      expect(hist().getAttribute('title')).toMatch(/^6 locations — /);
    });

    it('draws it on the same pool once every drive is measured', async () => {
      await renderStrip({
        cards: [ratedCard({ reachMeasured: true, pool: poolWithFirstDrive(35) })],
      });
      expect(screen.getByTestId('wf-heat-spread-qualifier').textContent).toBe('(within 45m)');
      expect(hist().getAttribute('title')).toMatch(/^6 locations within reach — /);
    });

    it('stays silent for an unresolved lens (undefined is not Any)', async () => {
      await renderStrip({ cards: [ratedCard({ reachLimitMinutes: undefined, pool: pool(3, 3, 3, 3, 5, 5) })] });
      expect(screen.queryByTestId('wf-heat-spread-qualifier')).toBeNull();
    });

    it('labels an EMPTY pool by the same rule: the tier when a drive was measured, silence when none was', async () => {
      await renderStrip({ cards: [stripCard({ reachLimitMinutes: 45, reachMeasured: true, pool: [] })] });
      expect(screen.getByTestId('wf-heat-spread-qualifier').textContent).toBe('(within 45m)');
      cleanup();
      await renderStrip({ cards: [stripCard({ reachLimitMinutes: 45, reachMeasured: false, pool: [] })] });
      expect(screen.queryByTestId('wf-heat-spread-qualifier')).toBeNull();
    });
  });

  describe('the counts under the bars', () => {
    it('prints each band\'s count in the column of its own bar', async () => {
      await renderStrip({ cards: [ratedCard({ pool: pool(3, 3, 3, 3, 5, 5) })] });
      expect(countsByStar()).toEqual({ 1: '0', 2: '0', 3: '4', 4: '0', 5: '2' });
      screen.getAllByTestId('wf-heat-spread-bar').forEach((bar) => {
        const star = bar.getAttribute('data-star');
        const count = screen.getAllByTestId('wf-heat-spread-count')
          .find((el) => el.getAttribute('data-star') === star);
        expect(bar.parentElement).toBe(count.parentElement);
        expect(bar.parentElement).toHaveClass('wf-hc-hb');
      });
    });

    it('marks the zero-count columns — and only those — for the quieter weight', async () => {
      await renderStrip({ cards: [ratedCard({ pool: pool(3, 3, 3, 3, 5, 5) })] });
      const zeroStars = screen.getAllByTestId('wf-heat-spread-count')
        .filter((el) => el.parentElement.classList.contains('wf-hc-hb-zero'))
        .map((el) => el.getAttribute('data-star'));
      expect(zeroStars).toEqual(['1', '2', '4']);
    });

    it('prints the unrated remainder under the hatched bar, in a column that carries the wider gap', async () => {
      await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 5, 5, 5, null, null) })] });
      const count = screen.getByTestId('wf-heat-spread-count-unrated');
      const bar = screen.getByTestId('wf-heat-spread-bar-unrated');
      expect(count.textContent).toBe('2');
      expect(bar.parentElement).toBe(count.parentElement);
      // The COLUMN, not the bar: inside a fixed-width column the bar's own margin would be spent in
      // the column and the hatched bar would lose the one spacing cue that marks it as another kind.
      expect(count.parentElement).toHaveClass('wf-hc-hb', 'wf-hc-hb-unrated');
      expect(bar).not.toHaveClass('wf-hc-hb-unrated');
      expect(count.parentElement).not.toHaveClass('wf-hc-hb-zero');
      // To the LEFT of the five bands, as before.
      expect(hist().firstElementChild).toBe(count.parentElement);
    });

    it('prints thousands compactly: 1,200 in one band reads "1.2k"', async () => {
      await renderStrip({ cards: [ratedCard({ pool: many(1200, 3) })] });
      expect(countsByStar()[3]).toBe('1.2k');
    });

    it('sizes the columns for the card\'s longest count: 9px for single digits, 15.6px at 999, 17px at 1.2k', async () => {
      await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 5, 5, 5) })] });
      expect(hist().style.getPropertyValue('--cw')).toBe('9px');
      cleanup();
      await renderStrip({ cards: [ratedCard({ pool: many(999, 3) })] });
      expect(hist().style.getPropertyValue('--cw')).toBe('15.6px');
      cleanup();
      await renderStrip({ cards: [ratedCard({ pool: many(1200, 3) })] });
      expect(hist().style.getPropertyValue('--cw')).toBe('17px');
    });

    it('drops to the small count type only when some count is four characters', async () => {
      await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 5, 5, 5) })] });
      expect(hist()).not.toHaveClass('sm');
      cleanup();
      await renderStrip({ cards: [ratedCard({ pool: many(999, 3) })] });
      expect(hist()).not.toHaveClass('sm');
      cleanup();
      await renderStrip({ cards: [ratedCard({ pool: many(1200, 3) })] });
      expect(hist()).toHaveClass('sm');
    });

    it('prints a thousand-plus remainder compactly too, and sizes the columns and the type for it', async () => {
      // The hatched count goes through the same formatter as the bands: 1,100 unrated is "1.1k" in a
      // column sized for four characters, not a raw "1100" overflowing one sized for three. Rated
      // 1,100 of 2,200 is exactly half, which clears the gate's inclusive coverage boundary.
      const rated = Array.from({ length: 1100 }, () => 3);
      const unrated = Array.from({ length: 1100 }, () => null);
      await renderStrip({ cards: [ratedCard({ pool: pool(...rated, ...unrated) })] });
      expect(screen.getByTestId('wf-heat-spread-count-unrated').textContent).toBe('1.1k');
      expect(hist().style.getPropertyValue('--cw')).toBe('17px');
      expect(hist()).toHaveClass('sm');
    });

    it('lets the hatched bar\'s count size the columns: 200 unrated beside 40-a-band is three characters', async () => {
      // Forty rated in each of the five bands (two characters) and 200 unrated (three): the
      // remainder is the card's longest count, and sizing the columns without it would clip it.
      // Rated 200 of 400 — exactly half, which clears the gate's inclusive coverage boundary.
      const bands = [1, 2, 3, 4, 5].flatMap((star) => Array.from({ length: 40 }, () => star));
      const unrated = Array.from({ length: 200 }, () => null);
      await renderStrip({ cards: [ratedCard({ pool: pool(...bands, ...unrated) })] });
      expect(screen.getByTestId('wf-heat-spread-count-unrated').textContent).toBe('200');
      expect(countsByStar()[3]).toBe('40');
      expect(hist().style.getPropertyValue('--cw')).toBe('15.6px');
    });

    describe('one column width across the whole strip', () => {
      const SUNRISE_KEY = `${TODAY}:SUNRISE`;
      const hists = () => screen.getAllByTestId('wf-heat-spread');
      const widths = () => hists().map((el) => el.style.getPropertyValue('--cw'));

      it('draws a 91 card and a 125 card at the same 15.6px, so neighbouring wells line up', async () => {
        await renderStrip({
          cards: [
            ratedCard({ key: SUNRISE_KEY, targetType: 'SUNRISE', pool: many(91, 3) }),
            ratedCard({ pool: many(125, 3) }),
          ],
        });
        expect(widths()).toEqual(['15.6px', '15.6px']);
      });

      it('lets one four-character count widen and shrink the type on every card', async () => {
        await renderStrip({
          cards: [
            ratedCard({ key: SUNRISE_KEY, targetType: 'SUNRISE', pool: pool(5, 5, 5, 5, 5) }),
            ratedCard({ pool: many(1200, 3) }),
          ],
        });
        expect(widths()).toEqual(['17px', '17px']);
        hists().forEach((el) => expect(el).toHaveClass('sm'));
      });

      it('is not widened by a below-gate card, which draws no bars', async () => {
        // 120 rated 3★ in a pool of 1,120: below the gate's half-rated coverage, so it prints text even
        // though its band count ("120", three characters) would have widened the strip if counted.
        await renderStrip({
          cards: [
            ratedCard({ key: SUNRISE_KEY, targetType: 'SUNRISE', pool: pool(5, 5, 5, 5, 5) }),
            ratedCard({ pool: pool(...Array.from({ length: 120 }, () => 3), ...Array.from({ length: 1000 }, () => null)) }),
          ],
        });
        const [drawn, text] = hists();
        expect(drawn.style.getPropertyValue('--cw')).toBe('9px');
        expect(drawn).not.toHaveClass('sm');
        expect(text).not.toHaveAttribute('style');
      });
    });

    it('prints no counts, no column width and no small type in the below-gate text state', async () => {
      await renderStrip({ cards: [ratedCard({ pool: pool(4, null, null, null) })] });
      expect(screen.queryByTestId('wf-heat-spread-count')).toBeNull();
      expect(screen.queryByTestId('wf-heat-spread-count-unrated')).toBeNull();
      expect(hist()).not.toHaveAttribute('style');
      expect(hist()).not.toHaveClass('sm');
    });
  });

  describe('the sentence — the grid is aria-hidden, so the pool and the counts are spoken', () => {
    it('names the tier in the lens bar\'s own long form, not the compact "45m" a reader would hear as a letter', async () => {
      await renderStrip({ cards: [ratedCard({ reachLimitMinutes: 90, pool: pool(5, 5, 5, 5, 5) })] });
      expect(sentence()).toBe(
        'Open Tonight Sunset on the map, 21:11, Worth it, 5 locations within 1h 30min, 5 at 5 stars, best Spot 1, 5 stars, Northumberland & Tyneside, 40 min, leave 20:11',
      );
    });

    it('says "any drive" under Any with measured drives — never "within reach"', async () => {
      await renderStrip({ cards: [ratedCard({ reachLimitMinutes: null, pool: pool(5, 5, 5, 5, 5) })] });
      expect(sentence()).toBe(
        'Open Tonight Sunset on the map, 21:11, Worth it, 5 locations, any drive, 5 at 5 stars, best Spot 1, 5 stars, Northumberland & Tyneside, 40 min, leave 20:11',
      );
      expect(sentence()).not.toContain('within reach');
    });

    it('voices only the non-zero bands, highest first, "star" in the singular for one', async () => {
      await renderStrip({ cards: [ratedCard({ pool: pool(1, 3, 3, 3, 3, 5, 5) })] });
      expect(sentence()).toContain('7 locations within 45 min, 2 at 5 stars, 4 at 3 stars, 1 at 1 star, best');
      expect(sentence()).not.toMatch(/\b0 at\b/);
    });

    it('places the band counts before the unrated remainder', async () => {
      await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 3, 3, 3, null, null) })] });
      expect(sentence()).toContain('7 locations within 45 min, 2 at 5 stars, 3 at 3 stars, 2 not yet rated, best');
    });

    it('speaks no band counts below the gate — only the pool clause moves, and "1/4" is still never voiced', async () => {
      await renderStrip({ cards: [ratedCard({ pool: pool(4, null, null, null) })] });
      expect(sentence()).toBe(
        'Open Tonight Sunset on the map, 21:11, Worth it, 4 locations within 45 min, 1 of 4 rated, best Spot 1, 4 stars, Northumberland & Tyneside, 40 min, leave 20:11',
      );
      expect(sentence()).not.toMatch(/\bat \d stars?\b/);
    });

    it('voices the tier on an EMPTY pool — and keeps the Best row\'s own words beside it, in that order', async () => {
      // The visible label reads "(within 45m)" over an empty well, so the sentence says so too
      // (the empty-pool path used to short-circuit to silence). The Best clause STAYS: the
      // sentence carries the visible best-reach words verbatim (SC 2.5.3), and "no locations
      // within 45 min" is not those words.
      await renderStrip({ cards: [stripCard({ reachLimitMinutes: 45, reachMeasured: true, pool: [] })] });
      expect(sentence()).toBe(
        'Open Tonight Sunset on the map, 21:11, Worth it, no locations within 45 min, best, nothing in reach',
      );
    });

    it('voices "no locations, any drive" on an empty pool under Any, with the unmeasured Best words', async () => {
      await renderStrip({ cards: [stripCard({ reachLimitMinutes: null, reachMeasured: false, pool: [] })] });
      expect(sentence()).toBe('Open Tonight Sunset on the map, 21:11, Worth it, no locations, any drive, best, nothing to show');
    });

    it('leaves an empty pool with no measured drive exactly as it was: no pool clause, "nothing to show"', async () => {
      await renderStrip({ cards: [stripCard({ reachLimitMinutes: 45, reachMeasured: false, pool: [] })] });
      expect(sentence()).toBe('Open Tonight Sunset on the map, 21:11, Worth it, best, nothing to show');
    });

    it('keeps the tooltip\'s own words — "within reach" — beside the label that names the tier', async () => {
      await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 5, 5, 5) })] });
      expect(hist()).toHaveAttribute(
        'title', '5 locations within reach — 5 at 5★, 0 at 4★, 0 at 3★, 0 at 2★, 0 at 1★',
      );
      cleanup();
      await renderStrip({ cards: [stripCard({ reachLimitMinutes: 45, reachMeasured: true, pool: [] })] });
      expect(hist()).toHaveAttribute('title', 'Nothing within reach for this one.');
    });
  });
});

describe('WindowFirstHeatStrip — the best you could actually reach', () => {
  it('names the pool head and prints its rating in the ramp colour', async () => {
    await renderStrip({ cards: [ratedCard()] });
    expect(screen.getByTestId('wf-heat-best')).toHaveTextContent('Bamburgh Beach');
    expect(screen.getByTestId('wf-heat-best-rating')).toHaveTextContent('4★');
  });

  it('carries region, drive and leave-by in the title, and only the parts it has', async () => {
    await renderStrip({ cards: [ratedCard()] });
    // 20:11 UTC event, 40 min drive, 20 min setup → 21:11 BST minus an hour = leave 20:11 BST.
    expect(screen.getByTestId('wf-heat-best'))
      .toHaveAttribute('title', 'Northumberland & Tyneside · 40 min · leave 20:11');
  });

  it('drops the drive and the leave time from the title when the drive is unknown', async () => {
    // The first-run user with no home postcode: a title reading "Region · · leave " is worse than
    // one naming the region alone.
    await renderStrip({
      cards: [ratedCard({ pool: [poolSpot({ driveMinutes: null })] })],
    });
    expect(screen.getByTestId('wf-heat-best'))
      .toHaveAttribute('title', 'Northumberland & Tyneside');
  });

  it('says nothing is in reach when the pool is empty, with no rating chip', async () => {
    await renderStrip({ cards: [stripCard()] });
    expect(screen.getByTestId('wf-heat-best')).toHaveTextContent('nothing in reach');
    expect(screen.queryByTestId('wf-heat-best-rating')).toBeNull();
  });

  it('says NOT SCORED YET when the pool holds places but none of them is rated', async () => {
    // The ordinary far-horizon state, and the one the card must not read as "nothing in reach":
    // there ARE places, they are simply unrated, and naming the alphabetical head "best" would
    // claim a ranking that never ran.
    await renderStrip({
      cards: [stripCard({ pool: [poolSpot({ rating: null })], bestReach: null })],
    });
    expect(screen.getByTestId('wf-heat-best')).toHaveTextContent('not scored yet');
    expect(screen.getByTestId('wf-heat-best')).not.toHaveTextContent('nothing in reach');
    expect(screen.queryByTestId('wf-heat-best-rating')).toBeNull();
  });

  it('draws no best line at all on an away cell', async () => {
    await renderStrip({ cards: [stripCard({ away: true, verdict: null, verdictLabel: 'Not forecast' })] });
    expect(screen.queryByTestId('wf-heat-best')).toBeNull();
  });

  /**
   * The tide glyph before the named spot (tide-plan-card-plan.md §3 C2 task 1). §7 check 4: the
   * glyph is match-only, and it must stay silent — no mark, no recolour — on every other state.
   */
  describe('the tide glyph on the named spot', () => {
    it('draws the glyph and adds the axis clause to the tooltip and the accessible name when the water matches', async () => {
      await renderStrip({
        cards: [ratedCard({
          pool: [poolSpot({ tideState: 'HIGH', tideAligned: true, tideQuality: 0.9 })],
        })],
      });
      expect(screen.getByTestId('wf-heat-best-tide')).toBeInTheDocument();
      // The timing phrase ("high water on the light") is never used — the glyph asks the
      // preference question, not the timing one (§1 #6, §4 #3, §7 check 10).
      expect(screen.getByTestId('wf-heat-best')).toHaveAttribute(
        'title',
        'Northumberland & Tyneside · 40 min · leave 20:11 · high water — the water it wants',
      );
      expect(screen.getByRole('button', {
        name: 'Open Tonight Sunset on the map, 21:11, Worth it, 1 location within 45 min, 1 of 1 rated, best Bamburgh Beach, 4 stars, '
          + 'Northumberland & Tyneside, 40 min, leave 20:11, high water, right here',
      })).toBeInTheDocument();
    });

    /** tide-window-plan.md §4 #21: the match glyph now spends the wide box's slot on the matched
     * water's own letter, mirroring the miss glyph's direction arrow. */
    it('letters the glyph with the matched state — H for HIGH, M for MID, L for LOW', async () => {
      await renderStrip({
        cards: [ratedCard({
          pool: [poolSpot({ tideState: 'MID', tideAligned: true, tideQuality: 0.9 })],
        })],
      });
      const glyph = screen.getByTestId('wf-heat-best-tide');
      expect(glyph).toHaveAttribute('data-wide', 'true');
      expect(glyph.querySelector('path[data-letter]')).toHaveAttribute('data-letter', 'M');
      expect(screen.getByRole('button', {
        name: 'Open Tonight Sunset on the map, 21:11, Worth it, 1 location within 45 min, 1 of 1 rated, best Bamburgh Beach, 4 stars, '
          + 'Northumberland & Tyneside, 40 min, leave 20:11, mid tide, right here',
      })).toBeInTheDocument();
    });

    it('leaves the name\'s class untouched when the glyph shows — the glyph carries the signal, not a recolour', async () => {
      await renderStrip({
        cards: [ratedCard({
          pool: [poolSpot({ tideState: 'HIGH', tideAligned: true, tideQuality: 0.9 })],
        })],
      });
      // No conditional class and no inline colour: `--color-plex-text` stays the only ink rule in
      // play, whichever way the water lies.
      expect(screen.getByTestId('wf-heat-best').className).toBe('wf-hc-best');
      expect(screen.getByTestId('wf-heat-best')).not.toHaveAttribute('style');
    });

    it('draws no glyph, and adds no clause anywhere, when the best-reach spot is coastal but its water misses', async () => {
      await renderStrip({
        cards: [ratedCard({
          pool: [poolSpot({ tideState: 'LOW', tideAligned: false, tideQuality: null })],
        })],
      });
      expect(screen.queryByTestId('wf-heat-best-tide')).toBeNull();
      expect(screen.getByTestId('wf-heat-best'))
        .toHaveAttribute('title', 'Northumberland & Tyneside · 40 min · leave 20:11');
      expect(screen.getByRole('button', {
        name: 'Open Tonight Sunset on the map, 21:11, Worth it, 1 location within 45 min, 1 of 1 rated, best Bamburgh Beach, 4 stars, '
          + 'Northumberland & Tyneside, 40 min, leave 20:11',
      })).toBeInTheDocument();
    });

    it('draws no glyph when the best-reach spot is inland', async () => {
      // `poolSpot()`'s default carries no tide fields at all — the ordinary inland shape.
      await renderStrip({ cards: [ratedCard()] });
      expect(screen.queryByTestId('wf-heat-best-tide')).toBeNull();
    });
  });
});

describe('WindowFirstHeatStrip — topics on the card', () => {
  const AURORA_TOPIC = {
    type: 'AURORA',
    label: 'Aurora',
    detail: 'Kp 6 forecast',
    date: TODAY,
    eventType: 'NIGHT',
    // ⚠️ POPULATED, and it is Bortle-enrichment coverage rather than an eligibility roster — the
    // exact shape an unexempted scope intersection would delete from every away plan.
    regions: ['Galloway'],
    rarityRank: 1,
  };
  const TIDE_TOPIC = {
    type: 'KING_TIDE',
    label: 'King tide',
    detail: 'HW 06:18',
    date: TODAY,
    eventType: 'SUNSET',
    regions: ['Northumberland & Tyneside'],
    rarityRank: 3,
  };

  it('draws no plain topic label on the card — the days-ahead lanes carry each topic once', async () => {
    // glance-topic-strip-plan.md: the card's plain topic-name labels moved to the header (now the days-ahead lanes).
    // stays reserved (the next test), so a card's rows keep their baselines.
    await renderStrip({
      cards: [ratedCard({
        badges: [
          { type: 'KING_TIDE', label: 'King tide', rarityRank: 3 },
          { type: 'AURORA', label: 'Aurora', rarityRank: 1 },
        ],
      })],
      hotTopics: [AURORA_TOPIC, TIDE_TOPIC],
    });
    expect(screen.queryAllByTestId('wf-heat-topic')).toHaveLength(0);
    const pills = screen.getAllByTestId('wf-glance-lane');
    expect(pills.map((pill) => pill.getAttribute('data-topic'))).toEqual(['AURORA', 'KING_TIDE']);
  });

  /**
   * The clocked chip (lunar-eclipse-plan.md §2.6) — a badge whose own clock is a different
   * instant from the window's (both eclipse types) prints it after a divider, in the tide chip's
   * emphasised shape. Every other badge's chip is unchanged.
   */
  describe('the clocked chip', () => {
    const LUNAR_ECLIPSE_TOPIC = {
      type: 'LUNAR_ECLIPSE', label: 'Lunar eclipse', date: TODAY, eventType: 'SUNSET',
      regions: [], rarityRank: 2,
    };

    it('prints a LUNAR_ECLIPSE badge\'s own eventTime after a divider', async () => {
      await renderStrip({
        cards: [ratedCard({
          badges: [{ type: 'LUNAR_ECLIPSE', label: 'Lunar eclipse', eventTime: '05:13', rarityRank: 2 }],
        })],
        hotTopics: [LUNAR_ECLIPSE_TOPIC],
      });
      const chip = screen.getByTestId('wf-heat-topic');
      expect(chip).toHaveClass('wf-hc-clocked');
      expect(screen.getByTestId('wf-heat-topic-clock')).toHaveTextContent('05:13');
      expect(chip).toHaveTextContent('Lunar eclipse05:13');
    });

    /**
     * ⚠️ Found by Codex review of #915 (P1): `.wf-hc-tw`'s base rule clips its content as ONE
     * `nowrap`/`ellipsis` run, so at the supported ~137px card width a long label ("Deep partial
     * eclipse") already fills the chip and the trailing clock is clipped away with it — invisible
     * here, since jsdom does no layout and never measures an actual card width. These tests pin
     * the DOM SHAPE the fix depends on (a separate, non-shrinking clock node and a separately
     * ellipsized label) rather than the pixel outcome, which is a browser-only claim — see the
     * real-browser `getBoundingClientRect` check in the L3 changelog entry / PR description.
     */
    it('renders the clock as a SEPARATE node from the label, never a second text run inside it', async () => {
      await renderStrip({
        cards: [ratedCard({
          badges: [{ type: 'LUNAR_ECLIPSE', label: 'Lunar eclipse', eventTime: '05:13', rarityRank: 2 }],
        })],
        hotTopics: [LUNAR_ECLIPSE_TOPIC],
      });
      const label = screen.getByTestId('wf-heat-topic-label');
      const clock = screen.getByTestId('wf-heat-topic-clock');
      // Two distinct elements, not one span with two text nodes — the clock has to be its own
      // flex item to be reservable with `flex: none`.
      expect(label).not.toBe(clock);
      expect(label.tagName).toBe('SPAN');
      expect(clock.tagName).toBe('EM');
      expect(label).toHaveTextContent('Lunar eclipse');
      expect(label).not.toHaveTextContent('05:13');
      expect(clock).toHaveTextContent('05:13');
      expect(clock).not.toHaveTextContent('Lunar eclipse');
    });

    it('gives the label its own ellipsis class, distinct from the chip\'s own base clipping', async () => {
      await renderStrip({
        cards: [ratedCard({
          badges: [{ type: 'LUNAR_ECLIPSE', label: 'Lunar eclipse', eventTime: '05:13', rarityRank: 2 }],
        })],
        hotTopics: [LUNAR_ECLIPSE_TOPIC],
      });
      expect(screen.getByTestId('wf-heat-topic-label')).toHaveClass('wf-hc-clocked-label');
      // The chip's OWN class list carries no `nowrap`/ellipsis styling class of its own beyond
      // the shared `wf-hc-tw` base — the point of the fix is that clipping moved from the whole
      // chip (which would have taken the clock with it) onto the label alone.
      expect(screen.getByTestId('wf-heat-topic')).not.toHaveClass('wf-hc-clocked-label');
    });

    it('draws NO chip for an UNCLOCKED topic — only the days-ahead lanes name it', async () => {
      await renderStrip({
        cards: [ratedCard({ badges: [{ type: 'KING_TIDE', label: 'King tide', rarityRank: 3 }] })],
        hotTopics: [TIDE_TOPIC],
      });
      expect(screen.queryByTestId('wf-heat-topic')).toBeNull();
      expect(screen.queryByTestId('wf-heat-topic-label')).toBeNull();
      expect(screen.queryByTestId('wf-heat-topic-clock')).toBeNull();
      expect(screen.getByTestId('wf-glance-lane'))
        .toHaveAttribute('data-topic', 'KING_TIDE');
    });

    it('prints the solar ECLIPSE badge\'s own eventTime too (§6 Q8 — identical reasoning)', async () => {
      await renderStrip({
        cards: [ratedCard({
          badges: [{ type: 'ECLIPSE', label: 'Eclipse', eventTime: '18:45', rarityRank: 1 }],
        })],
        hotTopics: [{
          type: 'ECLIPSE', label: 'Eclipse', date: TODAY, eventType: 'SUNSET', regions: [], rarityRank: 1,
        }],
      });
      expect(screen.getByTestId('wf-heat-topic')).toHaveClass('wf-hc-clocked');
      expect(screen.getByTestId('wf-heat-topic-clock')).toHaveTextContent('18:45');
    });

    it('draws NO chip and NO clock for a SUPERMOON badge carrying an eventTime', async () => {
      // A badge outside CLOCKED_TOPIC_TYPES never prints its eventTime as a chip clause, whatever
      // the payload carries — only ECLIPSE and LUNAR_ECLIPSE are listed — and, unclocked, it has no card chip
      // at all now: the header's pill says it.
      await renderStrip({
        cards: [ratedCard({
          badges: [{ type: 'SUPERMOON', label: 'Supermoon', eventTime: '21:30', rarityRank: 3 }],
        })],
        hotTopics: [{
          type: 'SUPERMOON', label: 'Supermoon', date: TODAY, eventType: 'NIGHT', regions: [], rarityRank: 3,
        }],
      });
      expect(screen.queryByTestId('wf-heat-topic')).toBeNull();
      expect(screen.queryByTestId('wf-heat-topic-clock')).toBeNull();
      expect(screen.getByTestId('wf-heat-topics')).not.toHaveTextContent('21:30');
    });

    it('draws NO chip when a CLOCKED_TOPIC_TYPES badge carries no eventTime — it has no instant of its own to add', async () => {
      await renderStrip({
        cards: [ratedCard({
          badges: [{ type: 'LUNAR_ECLIPSE', label: 'Lunar eclipse', rarityRank: 2 }],
        })],
        hotTopics: [LUNAR_ECLIPSE_TOPIC],
      });
      expect(screen.queryByTestId('wf-heat-topic')).toBeNull();
      expect(screen.queryByTestId('wf-heat-topic-clock')).toBeNull();
    });

    it('names the clocked topic\'s own instant in the accessible name', async () => {
      await renderStrip({
        cards: [ratedCard({
          badges: [{ type: 'LUNAR_ECLIPSE', label: 'Lunar eclipse', eventTime: '05:13', rarityRank: 2 }],
        })],
        hotTopics: [LUNAR_ECLIPSE_TOPIC],
      });
      expect(screen.getByRole('button', {
        name: 'Open Tonight Sunset on the map, 21:11, Worth it, 1 location within 45 min, 1 of 1 rated, best Bamburgh Beach, 4 stars, Northumberland & Tyneside, 40 min, leave 20:11, Lunar eclipse at 05:13',
      })).toBeInTheDocument();
    });
  });

  it('⚠️ the days-ahead lanes are UNSCOPED, as the Coming up block they replaced was — an away origin hides no topic there', async () => {
    // The cards' own topic rows were scope-filtered; the header, like that block, is not (glance-topic-strip-plan.md
    // R5: the design's stated data source, accepted and recorded in plan-tab.md). The scoped view lives on in the
    // window popup and the location sheet.
    await renderStrip({
      cards: [ratedCard({ badges: [{ type: 'KING_TIDE', label: 'King tide', rarityRank: 3 }] })],
      hotTopics: [TIDE_TOPIC, AURORA_TOPIC],
      origin: { name: 'The Lake District', baseName: 'Keswick' },
      spots: [spot({ regionName: 'The Lake District', rid: 'The Lake District' })],
    });
    expect(screen.queryByTestId('wf-heat-topic')).toBeNull();
    expect(screen.getAllByTestId('wf-glance-lane').map((lane) => lane.getAttribute('data-topic')))
      .toEqual(['KING_TIDE', 'AURORA']);
  });

  it('keeps tonight\'s aurora as a lane under tomorrow\'s column when the strip starts tomorrow', async () => {
    // The aurora is dated today; a lane covers only the dusk date, but with no live column for today the night is
    // still a live opportunity, so it shows under tomorrow's column and says it began earlier.
    await renderStrip({
      cards: [stripCard({
        key: '2026-08-05:SUNRISE',
        date: '2026-08-05',
        targetType: 'SUNRISE',
        sunrise: true,
        dow: 'Wed',
        label: 'Tomorrow sunrise',
        time: '05:20',
        badges: [{ type: 'AURORA', label: 'Aurora', rarityRank: 1 }],
      })],
      hotTopics: [AURORA_TOPIC],
    });
    expect(screen.queryByTestId('wf-heat-topic')).toBeNull();
    const lane = screen.getByTestId('wf-glance-lane');
    expect(lane).toHaveAttribute('data-topic', 'AURORA');
    expect(lane).toHaveAttribute('data-starts-before', 'true');
  });

  it('reserves the topics row even on a card with no topics', async () => {
    // So a topic-free card's value rows land on the same baselines as its neighbours'.
    await renderStrip({ cards: [ratedCard()] });
    expect(screen.getByTestId('wf-heat-topics')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-heat-topic')).toBeNull();
  });

  it('draws no topics row at all on an away cell', async () => {
    await renderStrip({
      cards: [stripCard({
        away: true,
        verdict: null,
        verdictLabel: 'Not forecast',
        badges: [{ type: 'AURORA', label: 'Aurora', rarityRank: 1 }],
      })],
      hotTopics: [AURORA_TOPIC],
    });
    expect(screen.queryByTestId('wf-heat-topics')).toBeNull();
  });

  /**
   * The tide chip, first in the topics line (tide-plan-card-plan.md §3 C2 task 2). It is a
   * client-derived mark rather than a served badge, so it is asserted here rather than as a member
   * of {@code facts.topics}.
   */
  describe('the tide chip', () => {
    it('renders nothing when the window is below the gate', async () => {
      await renderStrip({
        cards: [ratedCard({ tideFit: { coastal: 4, matched: 2, live: false, meanQuality: null } })],
      });
      expect(screen.queryByTestId('wf-heat-tide-chip')).toBeNull();
    });

    it('renders nothing when the card carries no tide fit at all', async () => {
      await renderStrip({ cards: [ratedCard()] });
      expect(screen.queryByTestId('wf-heat-tide-chip')).toBeNull();
    });

    it('names the matched count and the served window state in its tooltip when live', async () => {
      await renderStrip({
        cards: [ratedCard({
          tideFit: { coastal: 14, matched: 9, live: true, meanQuality: 0.8 },
          tide: { state: 'MID', direction: 'FALLING' },
          reachMeasured: true,
        })],
      });
      const chip = screen.getByTestId('wf-heat-tide-chip');
      expect(chip).toHaveTextContent('9 on tide');
      expect(chip).not.toHaveAttribute('data-best');
      expect(chip).toHaveAttribute(
        'title',
        '9 of 14 coastal locations in reach get the water they want — mid tide, falling',
      );
    });

    it('drops "in reach" from the tooltip when the reach axis could not have acted', async () => {
      await renderStrip({
        cards: [ratedCard({
          tideFit: { coastal: 14, matched: 9, live: true, meanQuality: 0.8 },
          tide: { state: 'HIGH', direction: 'RISING' },
          reachMeasured: false,
        })],
      });
      const title = screen.getByTestId('wf-heat-tide-chip').getAttribute('title');
      expect(title).not.toContain('in reach');
      expect(title).toContain('9 of 14 coastal locations get the water they want');
    });

    it('carries no emphasis and no run clause when it is the only live window', async () => {
      await renderStrip({
        cards: [ratedCard({
          tideFit: { coastal: 14, matched: 9, live: true, meanQuality: 0.8 },
          tide: { state: 'HIGH', direction: 'RISING' },
        })],
      });
      const chip = screen.getByTestId('wf-heat-tide-chip');
      expect(chip).not.toHaveAttribute('data-best');
      expect(chip).not.toHaveTextContent('best of');
      const title = chip.getAttribute('title');
      expect(title).not.toContain('windows in this run are live');
      expect(title).not.toContain('the most of any of them');
    });

    it('emphasises only the run\'s ranked best when more than one window is live', async () => {
      const lowerQuality = ratedCard({
        key: `${TODAY}:SUNSET`,
        tideFit: { coastal: 14, matched: 9, live: true, meanQuality: 0.3 },
        tide: { state: 'HIGH', direction: 'RISING' },
      });
      const higherQuality = ratedCard({
        key: '2026-08-05:SUNRISE',
        date: '2026-08-05',
        targetType: 'SUNRISE',
        sunrise: true,
        dow: 'Wed',
        label: 'Tomorrow sunrise',
        time: '05:20',
        tideFit: { coastal: 14, matched: 9, live: true, meanQuality: 0.9 },
        tide: { state: 'HIGH', direction: 'RISING' },
      });
      await renderStrip({ cards: [lowerQuality, higherQuality] });
      const chips = screen.getAllByTestId('wf-heat-tide-chip');
      expect(chips).toHaveLength(2);
      const emphasised = chips.filter((c) => c.hasAttribute('data-best'));
      expect(emphasised).toHaveLength(1);
      expect(emphasised[0]).toHaveTextContent('best of 2');
      expect(emphasised[0].getAttribute('title')).toContain('2 windows in this run are live');
      expect(emphasised[0].getAttribute('title')).toContain('the most of any of them');
      // The non-winning window states only its own count — already the comparison.
      const other = chips.find((c) => c !== emphasised[0]);
      expect(other).toHaveTextContent('9 on tide');
      expect(other).not.toHaveTextContent('best of');
      expect(other.getAttribute('title')).toContain('2 windows in this run are live');
      expect(other.getAttribute('title')).not.toContain('the most of any of them');
    });

    it('adds its own clause to the accessible name, and only when live', async () => {
      await renderStrip({
        cards: [ratedCard({
          key: `${TODAY}:SUNSET`,
          pool: [poolSpot()],
          tideFit: { coastal: 14, matched: 9, live: true, meanQuality: 0.8 },
          tide: { state: 'HIGH', direction: 'RISING' },
        })],
      });
      expect(screen.getByRole('button', {
        name: 'Open Tonight Sunset on the map, 21:11, Worth it, 1 location within 45 min, 1 of 1 rated, best Bamburgh Beach, 4 stars, '
          + 'Northumberland & Tyneside, 40 min, leave 20:11, 9 on tide',
      })).toBeInTheDocument();
    });

    it('says "9 on tide, best of 3" in the accessible name of the run\'s best live card', async () => {
      const a = ratedCard({
        key: `${TODAY}:SUNSET`,
        tideFit: { coastal: 14, matched: 9, live: true, meanQuality: 0.3 },
        tide: { state: 'HIGH', direction: 'RISING' },
      });
      const b = ratedCard({
        key: '2026-08-05:SUNRISE',
        date: '2026-08-05',
        targetType: 'SUNRISE',
        sunrise: true,
        dow: 'Wed',
        label: 'Tomorrow sunrise',
        time: '05:20',
        tideFit: { coastal: 14, matched: 9, live: true, meanQuality: 0.6 },
        tide: { state: 'HIGH', direction: 'RISING' },
      });
      const c = ratedCard({
        key: '2026-08-06:SUNRISE',
        date: '2026-08-06',
        targetType: 'SUNRISE',
        sunrise: true,
        dow: 'Thu',
        label: 'Thursday sunrise',
        time: '05:22',
        tideFit: { coastal: 14, matched: 9, live: true, meanQuality: 0.9 },
        tide: { state: 'HIGH', direction: 'RISING' },
      });
      await renderStrip({ cards: [a, b, c] });
      // Through the real accessible-name algorithm (`getByRole`'s own route via `aria-labelledby`),
      // not `textContent` — the visible chip's own DOM has no comma between its two text runs, so a
      // `textContent` match would prove less than it claims to.
      expect(screen.getByRole('button', { name: /Thursday sunrise.*9 on tide, best of 3/ }))
        .toBeInTheDocument();
    });

    it('never renders the timing phrase "on the light" anywhere on the card', async () => {
      await renderStrip({
        cards: [ratedCard({
          pool: [poolSpot({ tideState: 'HIGH', tideAligned: true, tideQuality: 0.9 })],
          tideFit: { coastal: 14, matched: 9, live: true, meanQuality: 0.8 },
          tide: { state: 'HIGH', direction: 'RISING' },
        })],
      });
      expect(document.body.innerHTML).not.toContain('on the light');
    });

    it('places no sr-only element inside the aria-hidden value grid — only the one hidden sentence', async () => {
      await renderStrip({
        cards: [ratedCard({
          pool: [poolSpot({ tideState: 'HIGH', tideAligned: true, tideQuality: 0.9 })],
          tideFit: { coastal: 14, matched: 9, live: true, meanQuality: 0.8 },
          tide: { state: 'HIGH', direction: 'RISING' },
        })],
      });
      const grid = screen.getByTestId('wf-heat-value-grid');
      expect(grid.querySelector('.sr-only')).toBeNull();
    });
  });
});

describe('WindowFirstHeatStrip — the tide chip\'s gate across a six-card fixture (tide-plan-card-plan.md §7 checks 1 and 2)', () => {
  const SIX = [
    stripCard({
      key: `${TODAY}:SUNRISE`, targetType: 'SUNRISE', sunrise: true, label: 'Today sunrise', time: '05:49',
      tideFit: { coastal: 14, matched: 2, live: false, meanQuality: null },
    }),
    stripCard({
      key: `${TODAY}:SUNSET`, targetType: 'SUNSET', label: 'Tonight Sunset', time: '21:11',
      tideFit: { coastal: 14, matched: 9, live: true, meanQuality: 0.3 },
      tide: { state: 'HIGH', direction: 'RISING' },
    }),
    stripCard({
      key: '2026-08-05:SUNRISE', date: '2026-08-05', targetType: 'SUNRISE', sunrise: true, dow: 'Wed',
      label: 'Tomorrow sunrise', time: '05:51',
      tideFit: { coastal: 14, matched: 1, live: false, meanQuality: null },
    }),
    stripCard({
      key: '2026-08-05:SUNSET', date: '2026-08-05', targetType: 'SUNSET', dow: 'Wed',
      label: 'Tomorrow sunset', time: '21:09',
      tideFit: { coastal: 14, matched: 9, live: true, meanQuality: 0.6 },
      tide: { state: 'HIGH', direction: 'RISING' },
    }),
    stripCard({
      key: '2026-08-06:SUNRISE', date: '2026-08-06', targetType: 'SUNRISE', sunrise: true, dow: 'Thu',
      label: 'Thursday sunrise', time: '05:53',
      tideFit: { coastal: 14, matched: 0, live: false, meanQuality: null },
    }),
    stripCard({
      key: '2026-08-06:SUNSET', date: '2026-08-06', targetType: 'SUNSET', dow: 'Thu',
      label: 'Thursday sunset', time: '21:07',
      tideFit: { coastal: 14, matched: 9, live: true, meanQuality: 0.9 },
      tide: { state: 'HIGH', direction: 'RISING' },
    }),
  ];

  it('renders a chip count equal to the gate count — the spec\'s own 3-of-6 shape (§7 check 1)', async () => {
    await renderStrip({ cards: SIX });
    expect(screen.getAllByTestId('wf-heat-tide-chip')).toHaveLength(3);
  });

  it('emphasises exactly one of the three live chips (§7 check 2)', async () => {
    await renderStrip({ cards: SIX });
    const best = screen.getAllByTestId('wf-heat-tide-chip').filter((c) => c.hasAttribute('data-best'));
    expect(best).toHaveLength(1);
    expect(best[0]).toHaveTextContent('best of 3');
  });
});

describe('WindowFirstHeatStrip — the tide chip and glyph leave scoring untouched (tide-plan-card-plan.md §7 check 5)', () => {
  /**
   * Identical ratings and pool either way — only the tide facts differ, and they differ enough to
   * put BOTH marks on screen in the `matches` fixture and neither in the miss one: `coastal: 14,
   * matched: 9` genuinely clears the live gate (`>= 4` coastal, `>= max(3, ceil(coastal*0.5))`
   * matched), rather than a `coastal` too small for the gate to ever fire regardless of `matches` —
   * the fixture found NOT to exercise the chip at all by adversarial review's first cut.
   */
  function fixture(matches) {
    return ratedCard({
      // Five rated, clearing the minimum-sample gate, so `wf-heat-spread-bar` actually renders —
      // below the gate the row draws text instead and this test's own `getAllByTestId` would throw.
      // The three added spots carry no tide fields at all (inland, no bearing on the chip/glyph
      // this test is about) and are identical between the `matches`/`!matches` fixtures, so they
      // add nothing for the byte-identical comparison to catch a difference in.
      pool: [
        poolSpot({ tideState: matches ? 'HIGH' : 'LOW', tideAligned: matches, tideQuality: matches ? 0.9 : null }),
        poolSpot({
          locationId: 2, locationName: 'Blyth', rating: 2,
          tideState: matches ? 'HIGH' : 'LOW', tideAligned: matches, tideQuality: matches ? 0.8 : null,
        }),
        poolSpot({ locationId: 3, locationName: 'Alnmouth', rating: 3 }),
        poolSpot({ locationId: 4, locationName: 'Amble', rating: 3 }),
        poolSpot({ locationId: 5, locationName: 'Seahouses', rating: 5 }),
      ],
      tideFit: matches
        ? { coastal: 14, matched: 9, live: true, meanQuality: 0.85 }
        : { coastal: 14, matched: 0, live: false, meanQuality: null },
      tide: { state: 'HIGH', direction: 'RISING' },
    });
  }

  it('keeps the verdict word, the histogram bars and the star chip byte-identical whether the water matches or misses', async () => {
    await renderStrip({ cards: [fixture(true)] });
    // Both new marks are genuinely ON here — otherwise this test would prove nothing about them.
    expect(screen.getByTestId('wf-heat-tide-chip')).toBeInTheDocument();
    expect(screen.getByTestId('wf-heat-best-tide')).toBeInTheDocument();
    const verdict = screen.getByTestId('wf-heat-verdict').textContent;
    const bars = screen.getAllByTestId('wf-heat-spread-bar').map((b) => b.getAttribute('style'));
    const star = screen.getByTestId('wf-heat-best-rating').textContent;

    cleanup();
    await renderStrip({ cards: [fixture(false)] });
    // And genuinely OFF here.
    expect(screen.queryByTestId('wf-heat-tide-chip')).toBeNull();
    expect(screen.queryByTestId('wf-heat-best-tide')).toBeNull();
    expect(screen.getByTestId('wf-heat-verdict').textContent).toBe(verdict);
    expect(screen.getAllByTestId('wf-heat-spread-bar').map((b) => b.getAttribute('style'))).toEqual(bars);
    expect(screen.getByTestId('wf-heat-best-rating').textContent).toBe(star);
  });
});

describe('WindowFirstHeatStrip — the grid it lays out', () => {
  /** The ordinary week: today's sunrise gone, four days, the last sunset past the cap. */
  const WEEK = [
    stripCard(),
    stripCard({ key: '2026-08-05:SUNRISE', date: '2026-08-05', targetType: 'SUNRISE', sunrise: true, dow: 'Wed', label: 'Tomorrow sunrise', time: '05:20' }),
    stripCard({ key: '2026-08-05:SUNSET', date: '2026-08-05', targetType: 'SUNSET', dow: 'Wed', label: 'Tomorrow sunset', time: '21:09' }),
    stripCard({ key: '2026-08-06:SUNRISE', date: '2026-08-06', targetType: 'SUNRISE', sunrise: true, dow: 'Thu', label: 'Thursday sunrise', time: '05:22' }),
  ];

  it('publishes the day count so the stylesheet can make a column per day', async () => {
    await renderStrip({ cards: WEEK });
    expect(screen.getByTestId('wf-heat-grid')).toHaveStyle({ '--dc': '3' });
  });

  it('places each cell in its own column and row rather than flowing them', async () => {
    // Explicit placement is what lets the phone transpose the identical markup into two columns
    // under a spanning day heading with no second render path.
    //
    // ⚠️ Row-major DOM order (matrix-axis plan §6.4): the desktop default renders the whole sunrise
    // row before the whole sunset row, so `getAllByTestId` returns day 2's sunrise card, then day
    // 3's sunrise card, THEN day 1's sunset card, then day 2's sunset card — day order within each
    // row, but the two rows themselves in sunrise-then-sunset order rather than day order. `--c`/
    // `--r` are unaffected; only which index each card lands at changes.
    await renderStrip({ cards: WEEK });
    const cards = screen.getAllByTestId('wf-heat-card');
    // Row 2 was the day header's topic row (now the lanes grid, outside this grid), so the cards still sit on rows 3 and 4.
    expect(cards[0]).toHaveStyle({ '--c': '2', '--r': '3' });
    expect(cards[1]).toHaveStyle({ '--c': '3', '--r': '3' });
    expect(cards[2]).toHaveStyle({ '--c': '1', '--r': '4' });
    expect(cards[3]).toHaveStyle({ '--c': '2', '--r': '4' });
  });

  it('heads each column with its weekday and date, once per day', async () => {
    await renderStrip({ cards: WEEK });
    expect(screen.getAllByTestId('wf-heat-day').map((d) => d.textContent))
      .toEqual(['Today4', 'Wed5', 'Thu6']);
  });

  it('⚠️ names today in WORDS, not by colour alone', async () => {
    // SC 1.4.1. The design marks today with a gold tile border and a gold digit and nothing else, on
    // the stated grounds that the cards carry "Today"/"Tonight" in their own labels — which was true
    // of P2's thumbnail and is false of the v3 card face, where `card.label` reaches the DOM only
    // inside the visually-hidden sentence. The word goes in the weekday's own slot.
    await renderStrip({ cards: WEEK });
    const days = screen.getAllByTestId('wf-heat-day');
    expect(days[0]).toHaveTextContent('Today');
    expect(days[0]).not.toHaveTextContent('Tue');
    expect(days[1]).toHaveTextContent('Wed');
    expect(days[1]).not.toHaveTextContent('Today');
  });

  it('marks the today column and no other', async () => {
    await renderStrip({ cards: WEEK });
    const days = screen.getAllByTestId('wf-heat-day');
    expect(days[0]).toHaveAttribute('data-today', 'true');
    expect(days[1]).not.toHaveAttribute('data-today');
  });

  it('says why this morning is missing, and why the last evening is', async () => {
    await renderStrip({ cards: WEEK });
    expect(screen.getAllByTestId('wf-heat-empty').map((e) => e.textContent))
      .toEqual(['this morning has gone', 'past the end of the forecast']);
  });

  it('renders a mid-span hole as a dashed cell with NO words', async () => {
    // Degrade is silence: a cell that cannot explain itself must not borrow a sentence from one of
    // the two holes that can.
    await renderStrip({
      cards: [
        stripCard(),
        stripCard({ key: '2026-08-05:SUNSET', date: '2026-08-05', targetType: 'SUNSET', dow: 'Wed', label: 'Tomorrow sunset', time: '21:09' }),
        stripCard({ key: '2026-08-06:SUNRISE', date: '2026-08-06', targetType: 'SUNRISE', sunrise: true, dow: 'Thu', label: 'Thursday sunrise', time: '05:22' }),
        stripCard({ key: '2026-08-06:SUNSET', date: '2026-08-06', targetType: 'SUNSET', dow: 'Thu', label: 'Thursday sunset', time: '21:06' }),
      ],
    });
    const holes = screen.getAllByTestId('wf-heat-empty');
    expect(holes.map((e) => e.textContent)).toEqual(['this morning has gone', '']);
  });

  it('marks a day holding one window as solo', async () => {
    // The class is a marker only (the phone keeps a solo card half width); jsdom has no layout.
    //
    // ⚠️ Row-major indices (matrix-axis plan §6.4, same fixture and DOM order as the placement test
    // above): [day2 sunrise, day3 sunrise, day1 sunset, day2 sunset]. Day 1 (sunset only) and day 3
    // (sunrise only) are the solo days, which is now cards[2] and cards[1] respectively.
    await renderStrip({ cards: WEEK });
    const cards = screen.getAllByTestId('wf-heat-card');
    expect(cards[0]).not.toHaveClass('solo');
    expect(cards[1]).toHaveClass('solo');
    expect(cards[2]).toHaveClass('solo');
    expect(cards[3]).not.toHaveClass('solo');
  });

  it('phone: renders the empty cells with their desktop copy beside the lone cards', async () => {
    useIsMobile.mockReturnValue(true);
    await renderStrip({ cards: WEEK });
    expect(screen.getAllByTestId('wf-heat-empty').map((e) => e.textContent))
      .toEqual(['this morning has gone', 'past the end of the forecast']);
    useIsMobile.mockReturnValue(false);
  });
});

describe('WindowFirstHeatStrip — the click', () => {
  it('opens the window its thumbnail names', async () => {
    const { onOpenWindow } = await renderStrip();
    fireEvent.click(screen.getByRole('button', { name: /Tonight Sunset/ }));
    expect(onOpenWindow).toHaveBeenCalledWith(`${TODAY}:SUNSET`);
  });

  it('renders without a handler rather than throwing, so the strip is legible either way', async () => {
    await act(async () => {
      render(<WindowFirstHeatStrip cards={[stripCard()]} spots={[spot()]} todayStr={TODAY} />);
    });
    fireEvent.click(screen.getByRole('button', { name: /Tonight Sunset/ }));
    expect(screen.getByTestId('wf-heat-card')).toBeInTheDocument();
  });
});

describe('WindowFirstHeatStrip — the away window', () => {
  const AWAY = stripCard({
    key: '2026-08-05:SUNRISE',
    date: '2026-08-05',
    dow: 'Wed',
    sunrise: true,
    label: 'Tomorrow sunrise',
    time: '05:20',
    verdict: null,
    verdictLabel: 'Not forecast',
    away: true,
  });

  it('is not a control, because there is no row for it to open', async () => {
    // §6 bans a control with no visible effect. A travel day has no card and no anchor to scroll
    // to, so the cell states its slot and stops there.
    await renderStrip({ cards: [AWAY] });

    // The away cell is no control, and the strip draws no heading ? any more: no button at all.
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.getByTestId('wf-heat-card')).toHaveAttribute('data-away', 'true');
  });

  it('keeps its slot, its sun time and the arm\'s own word for the state', async () => {
    await renderStrip({ cards: [stripCard(), AWAY] });

    const cells = screen.getAllByTestId('wf-heat-card');
    expect(cells).toHaveLength(2);
    expect(cells[1]).toHaveTextContent('05:20');
    expect(cells[1]).toHaveTextContent('Not forecast');
  });

  it('takes no verdict colour, since nothing about the sky was judged', async () => {
    await renderStrip({ cards: [AWAY] });
    expect(screen.getByTestId('wf-heat-verdict')).toHaveAttribute('data-verdict', 'AWAY');
  });

  it('mounts no heat-map canvas or well for an away card, in either layout', async () => {
    const check = () => {
      expect(screen.getAllByTestId('wf-heat-canvas')).toHaveLength(1);
      const card = screen.getAllByTestId('wf-heat-card').find((el) => el.getAttribute('data-away') === 'true');
      expect(within(card).queryByTestId('wf-heat-canvas')).toBeNull();
      expect(within(card).queryByTestId('wf-heat-well')).toBeNull();
      // The time and the verdict stay; the sun chip is hidden by the desktop stylesheet only, so the phone keeps it.
      expect(within(card).getByTestId('wf-heat-time')).toHaveTextContent('05:20');
      expect(within(card).getByTestId('wf-heat-sun')).toBeInTheDocument();
    };
    await renderStrip({ cards: [stripCard(), AWAY] });
    check();
    cleanup();
    useIsMobile.mockReturnValue(true);
    try {
      await renderStrip({ cards: [stripCard(), AWAY] });
      check();
    } finally {
      useIsMobile.mockReturnValue(false);
    }
  });

  it('⚠️ an away sunrise in the FIRST column does not leave the other heat maps blank', async () => {
    // The measuring gate used to take the first placed card; an away card mounts no canvas, so it would have waited
    // on a ref that never arrives and painted nothing anywhere.
    const awayFirst = stripCard({
      key: '2026-08-04:SUNRISE', date: '2026-08-04', targetType: 'SUNRISE', sunrise: true, dow: 'Tue',
      label: 'Today sunrise', time: '05:10', verdict: null, verdictLabel: 'Not forecast', away: true,
    });
    const rated = stripCard({
      key: '2026-08-05:SUNRISE', date: '2026-08-05', targetType: 'SUNRISE', sunrise: true, dow: 'Wed', time: '05:20',
    });
    await withMeasuredThumbs(160, async () => {
      await renderStrip({ cards: [awayFirst, stripCard(), rated] });
    });
    expect(drawGeo).toHaveBeenCalledTimes(2);
  });

  it('does not run the measuring gate at all when every card is away', async () => {
    await withMeasuredThumbs(160, async () => {
      await renderStrip({ cards: [AWAY] });
    });
    expect(drawGeo).not.toHaveBeenCalled();
  });
});

describe('WindowFirstHeatStrip — the movement channel', () => {
  const moved = (delta, regionName = 'Northumberland & Tyneside') => stripCard({
    movement: { regionName, delta },
  });

  it('⚠️ draws NO per-card movement chip — the change line is the whole channel now', async () => {
    // The deletion M1 makes (deletion ledger). P6 put a delta chip on every thumbnail beside this
    // line; the design's note is that it earned nothing, because a magnitude on a tile with no room
    // to name the region it belonged to left the reader with a number attributable to nothing.
    // The card face reclaims the row; the line below still names the movers and their regions.
    await renderStrip({ cards: [moved(0.6)] });

    expect(screen.queryByTestId('wf-heat-move')).toBeNull();
    expect(screen.getByTestId('wf-heat-change')).toHaveTextContent('Northumberland & Tyneside');
  });

  it('⚠️ leaves the movement OUT of the accessible name, because nothing renders it there', async () => {
    // Plan §3 rule 15 in the direction a deletion tests it: the sentence counts what is actually
    // rendered, so when the chip went the clause went with it. A name still carrying "up 0.6"
    // would describe an element the card no longer draws.
    await renderStrip({ cards: [moved(0.6)] });

    const name = screen.getByTestId('wf-heat-card').textContent;
    expect(name).not.toContain('up 0.6');
    expect(screen.getByRole('button', {
      name: 'Open Tonight Sunset on the map, 21:11, Worth it, no locations within 45 min, best, nothing in reach',
    })).toBeInTheDocument();
  });

  it('renders NOTHING at all when the payload carries no delta', async () => {
    // The ordinary state on the first serve after a deploy, and for any region the previous build
    // did not hold. A `—` here would claim a measurement nobody made.
    await renderStrip({ cards: [stripCard()] });

    expect(screen.queryByTestId('wf-heat-change')).toBeNull();
  });

  it('names the top two movers, their regions and the run age under the strip', async () => {
    await renderStrip({
      runAge: '52m ago',
      cards: [
        moved(0.6, 'Northumberland & Tyneside'),
        stripCard({ key: `${TODAY}:SUNRISE`, targetType: 'SUNRISE', sunrise: true, label: 'Today Sunrise', movement: { regionName: 'Cumbria', delta: -0.9 } }),
        stripCard({ key: '2026-08-05:SUNSET', date: '2026-08-05', label: 'Tomorrow Sunset', movement: { regionName: 'Yorkshire', delta: 0.2 } }),
      ],
    });

    const line = screen.getByTestId('wf-heat-change');
    expect(line).toHaveTextContent('Changed at the last forecast run, 52m ago');
    // Two, not three — and biggest first. Asserted per item rather than as one string, because the
    // visually-hidden spoken form sits between the glyph and the region: a whole-line match would
    // be pinning the concatenation of the visible and hidden halves, which is a string no reader
    // ever perceives in either channel.
    const items = within(line).getAllByTestId('wf-heat-change-item');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Today Sunrise');
    expect(items[0]).toHaveTextContent('▼0.9');
    expect(items[0]).toHaveTextContent('in Cumbria');
    expect(items[1]).toHaveTextContent('Tonight Sunset');
    expect(items[1]).toHaveTextContent('▲0.6');
    expect(items[1]).toHaveTextContent('in Northumberland & Tyneside');
    expect(line).not.toHaveTextContent('Yorkshire');
  });

  it('tones each mover in the change line by its own direction', async () => {
    // The chips on the thumbnails pin `data-tone`; the change line's marks did not, so deleting
    // the attribute here (or hardcoding it) painted a falling window green with a green suite.
    await renderStrip({
      runAge: '52m ago',
      cards: [
        moved(0.6),
        stripCard({ key: `${TODAY}:SUNRISE`, targetType: 'SUNRISE', sunrise: true, label: 'Today Sunrise', movement: { regionName: 'Cumbria', delta: -0.9 } }),
      ],
    });

    const marks = screen.getAllByTestId('wf-heat-change-mark');
    expect(marks.map((m) => m.getAttribute('data-tone'))).toEqual(['down', 'up']);
  });

  it('keeps the separator and the region OUTSIDE the unbreakable atom', async () => {
    // ⚠️ A reflow regression guard, not a structure preference. With `wf-hstrip-chg` on the whole
    // item the clause was one unbreakable run — JSX strips the whitespace-only lines between array
    // elements, so the paragraph's last break opportunity was the space before the run age, and a
    // 25-character region name put ~328px of text into a 315px column at 375px: a horizontal page
    // scroller, which `.wf-hstrip`'s own comment says the strip exists not to be. jsdom does no
    // layout and `css: false` loads no stylesheet, so the WIDTH is unassertable here — what is
    // assertable is the containment that makes wrapping possible, which is the thing that changed.
    await renderStrip({ runAge: '52m ago', cards: [moved(0.6)] });

    const item = screen.getByTestId('wf-heat-change-item');
    const atom = item.querySelector('.wf-hstrip-chg');
    expect(atom).toContainElement(screen.getByTestId('wf-heat-change-mark'));
    expect(atom.textContent).not.toContain('·');
    expect(atom.textContent).not.toContain('Northumberland');
    expect(item.textContent).toContain('in Northumberland & Tyneside');
  });

  it('withholds the change line entirely when nothing moved', async () => {
    // `topMovers` drops a measured zero, so two windows that did not move leave nothing to name —
    // and with the per-card chip gone, that is the whole movement channel withdrawing rather than
    // degrading to six flat marks.
    await renderStrip({ runAge: '52m ago', cards: [moved(0), moved(0)] });

    expect(screen.queryByTestId('wf-heat-change')).toBeNull();
  });

  /**
   * The age's own line, which M3 gave this component when it deleted the rail footer.
   *
   * <p>⚠️ The two forms are MUTUALLY EXCLUSIVE by construction, and that is the whole point: the
   * page states one age (Rule 7), where before M3 the footer and the change line each printed the
   * same `generatedAt`. The no-movement form also drops the verb — "Changed at the last forecast run"
   * over an empty list would assert a movement the same element has just declined to name.
   */
  it('states the run age on its own when nothing moved, rather than losing it with the line', async () => {
    await renderStrip({ runAge: '52m ago', cards: [moved(0), moved(0)] });

    const line = screen.getByTestId('wf-heat-runage');
    expect(line).toHaveTextContent('Last forecast run 52m ago');
    expect(line.textContent).not.toMatch(/moved/i);
  });

  it('⚠️ never draws both age forms at once', async () => {
    await renderStrip({ runAge: '52m ago', cards: [moved(0.6), moved(0)] });

    expect(screen.getByTestId('wf-heat-change')).toHaveTextContent('52m ago');
    expect(screen.queryByTestId('wf-heat-runage')).toBeNull();
  });

  it('says nothing at all when there is no age and nothing moved', async () => {
    // Degrade is silence. An empty "Last forecast run" is a claim with nothing behind it, and the
    // rail footer that used to hold this fact applied the same rule.
    await renderStrip({ cards: [moved(0)] });

    expect(screen.queryByTestId('wf-heat-runage')).toBeNull();
    expect(screen.queryByTestId('wf-heat-change')).toBeNull();
  });

  it('still names its movers when the run age is unknown', async () => {
    // `formatRelativeAge` answers null for an absent or unparseable stamp. The movers are what the
    // line is for, so an absent age costs the age and nothing else.
    await renderStrip({ cards: [moved(0.6)] });

    const line = screen.getByTestId('wf-heat-change');
    expect(line).toHaveTextContent('Changed at the last forecast run ·');
    const item = within(line).getByTestId('wf-heat-change-item');
    expect(item).toHaveTextContent('▲0.6');
    expect(item).toHaveTextContent('in Northumberland & Tyneside');
  });
});

describe('WindowFirstHeatStrip — a window nobody rated', () => {
  /**
   * The defect this block exists for, in one sentence: a window with no ratings and a window whose
   * whole roster was rated 1 rendered IDENTICALLY, because the kernel returns null for an empty
   * point set and the tile falls back to bare geography — while the verdict word underneath comes
   * from the briefing's weather thresholds, which run the full horizon and print a confident
   * "Poor" either way. Reported against a real Saturday sunrise at T+3, where Gate 4 evaluates
   * SETTLED cells only.
   */
  // 3, not 2: a day whose every window is at most 2 stars folds (screen-spec.md D5), and this block is about the cards.
  const SCORED = stripCard({ verdict: 'STAND_DOWN', verdictLabel: 'Poor', bestRating: 3 });
  const UNSCORED = stripCard({
    key: '2026-08-07:SUNRISE',
    date: '2026-08-07',
    // ⚠️ `targetType` was missing here pre-matrix-axis: the fixture's own key, `sunrise: true` and
    // label all say sunrise, but `stripCard`'s default `targetType: 'SUNSET'` silently survived,
    // which only mattered once row-major placement started keying the matrix off `targetType`
    // (§6.4) — day-major placement never let a mismatched row leak into DOM order.
    targetType: 'SUNRISE',
    dow: 'Sat',
    sunrise: true,
    label: 'Saturday sunrise',
    time: '05:49',
    verdict: 'STAND_DOWN',
    verdictLabel: 'Poor',
    bestRating: null,
  });
  /** Both tiles, same verdict, same word — only the served rating differs. */
  const BOTH = [SCORED, UNSCORED];

  it('hatches the plate of the unrated window and leaves the rated one alone', async () => {
    // The pair is the assertion. A test that rendered only the unscored tile would pass against a
    // component that hatched every plate unconditionally — which is the same defect with the
    // opposite sign, since a hatch on all six says nothing about any of them.
    await withMeasuredThumbs(160, async () => {
      await renderStrip({ cards: BOTH, });
    });

    expect(drawGeo).toHaveBeenCalledTimes(2);
    expect(drawGeo.mock.calls.map((c) => c[5].hatch)).toEqual([false, true]);
  });

  it('marks the unrated tile and not its identically-worded neighbour', async () => {
    await renderStrip({ cards: BOTH });
    // ⚠️ Row-major DOM order (matrix-axis plan §6.4): SCORED is a sunset (day 1's PM cell) and
    // UNSCORED is a sunrise on a later day (day 2's AM cell), so the whole sunrise row — UNSCORED —
    // precedes the whole sunset row — SCORED — in document order, inverting this destructuring.
    const [unrated, scored] = screen.getAllByTestId('wf-heat-card');

    expect(scored).not.toHaveAttribute('data-unscored');
    expect(unrated).toHaveAttribute('data-unscored', 'true');
    // Same word, same channel, on both — which is the point. The rating is what is missing, so
    // the RATING channel is what is withheld; the weather verdict is a true statement either way,
    // and `index.css` measured this 9px word to AA on the assumption it keeps its own colour.
    const verdicts = screen.getAllByTestId('wf-heat-verdict');
    expect(verdicts.map((v) => v.textContent)).toEqual(['Poor', 'Poor']);
    verdicts.forEach((v) => expect(v).toHaveAttribute('data-verdict', 'STAND_DOWN'));
  });

  it('says "not scored" in the accessible name, straight after the verdict it qualifies', async () => {
    // A hatch is not vocabulary. Without this clause the whole mark is invisible to a screen
    // reader, which would hear the same sentence for both tiles above.
    await renderStrip({ cards: BOTH });

    // ⚠️ The unscored card carries NO best-reach clause WHEN ITS POOL HOLDS SOMETHING. The window
    // has no rating anywhere, so its pool has no rated spot either, and "not scored" followed by
    // "best, not scored yet" would be one fact said twice in a sentence that has to stay scannable
    // across six cards. With an EMPTY pool the clause returns: "nothing is scored" and "nothing is
    // reachable" are different claims, and only the second is on the face.
    await cleanup();
    await renderStrip({
      cards: [BOTH[0], { ...BOTH[1], reachLimitMinutes: 45, pool: [poolSpot({ rating: null })] }],
    });
    // Below the minimum-sample gate (a single-spot pool, rated 0 of it) the spread clause keeps the
    // pool phrase (SC 2.5.3 — the visible label still names "within 45m", per-card, even
    // when there are no bars) but OMITS `spreadRowState`'s own "none rated yet" text: the window is
    // ALSO `notScored`, so "not scored" (already in the sentence) and "none rated yet" would be one
    // fact said twice.
    expect(screen.getByRole('button', { name: 'Open Saturday sunrise on the map, 05:49, Poor, not scored, 1 location within 45 min' }))
      .toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Tonight Sunset on the map, 21:11, Poor, no locations within 45 min, best, nothing in reach' }))
      .toBeInTheDocument();
  });

  it('⚠️ speaks "no clear pick" and its reason for a withheld window, never "not scored"', async () => {
    // `stripCard`, not `ratedCard`: `ratedCard` coalesces `bestReach: null` to `pool[0]`, which
    // would name the very outlier the guard withheld. The pool holds rated spots, so a suppression
    // keyed on a zero rated count must not swallow this clause either.
    const pool = [poolSpot({ rating: 4, neighbourOutlier: true }), poolSpot({ rating: 2 })];
    await renderStrip({
      cards: [stripCard({
        reachLimitMinutes: 45, pool, bestReach: null, bestReachWithheld: true,
      })],
    });
    const name = screen.getByTestId('wf-heat-card').getAttribute('aria-label')
      ?? screen.getByTestId('wf-heat-card').textContent;
    expect(name).toContain('Best, no clear pick: the top rating within reach is well above the places around it');
    expect(name).not.toMatch(/not scored/);
    expect(screen.getByTestId('wf-heat-best')).toHaveTextContent('no clear pick');
  });

  it('keeps the "nothing in reach" clause on an unscored window whose pool is empty too', async () => {
    // Both suppressions could fire at once, and then the card face said "Best — nothing in reach"
    // while its name said only "not scored". Two different claims; the reader who cannot see the
    // face was told the wrong one.
    await renderStrip({ cards: [BOTH[1]] });
    expect(screen.getByRole('button', { name: 'Open Saturday sunrise on the map, 05:49, Poor, not scored, no locations within 45 min, best, nothing in reach' }))
      .toBeInTheDocument();
  });

  it('names the three grounds in the footer, always — and no longer says "unshaded"', async () => {
    // Thin-sample F2: the old conditional "unshaded — not scored" note is replaced by two standing
    // swatches (hatch = not rated yet, plain = no places), which hold with or without a hatched plate.
    await renderStrip({ cards: BOTH });
    const foot = screen.getByTestId('wf-heat-foot');
    expect(foot).not.toHaveTextContent('unshaded');
    expect(screen.getByTestId('wf-heat-key-hatch')).toHaveTextContent('not rated yet');
    expect(screen.getByTestId('wf-heat-key-plain')).toHaveTextContent('no places');

    cleanup();
    await renderStrip({ cards: [SCORED] });
    expect(screen.getByTestId('wf-heat-key-hatch')).toBeInTheDocument();
    expect(screen.getByTestId('wf-heat-key-plain')).toBeInTheDocument();
  });

  describe('the per-place "not rated yet" layer (thin-sample F2)', () => {
    const UNRATED = [{ id: 9, name: 'Alnmouth', lat: 55.4, lng: -1.6, rid: 'R', r: [0] }];

    it('hands a rated window its unrated places', async () => {
      await withMeasuredThumbs(160, async () => {
        await renderStrip({
          cards: [stripCard({ bestRating: 4 })],
          unratedSets: new Map([[`${TODAY}:SUNSET`, UNRATED]]),
        });
      });
      expect(drawGeo.mock.calls.at(-1)[5].unrated).toBe(UNRATED);
    });

    it('passes none on an unscored window, nor when the set is empty, nor on an away cell', async () => {
      await withMeasuredThumbs(160, async () => {
        await renderStrip({
          cards: [UNSCORED],
          unratedSets: new Map([[UNSCORED.key, UNRATED]]),
        });
      });
      expect(drawGeo.mock.calls.at(-1)[5]).not.toHaveProperty('unrated');

      drawGeo.mockClear();
      await withMeasuredThumbs(160, async () => {
        await renderStrip({
          cards: [stripCard({ bestRating: 4 })],
          unratedSets: new Map([[`${TODAY}:SUNSET`, []]]),
        });
      });
      expect(drawGeo.mock.calls.at(-1)[5]).not.toHaveProperty('unrated');

      drawGeo.mockClear();
      const away = stripCard({
        key: '2026-08-06:SUNSET', date: '2026-08-06', bestRating: null, away: true,
        verdict: null, verdictLabel: 'Not forecast',
      });
      await withMeasuredThumbs(160, async () => {
        await renderStrip({ cards: [away], unratedSets: new Map([[away.key, UNRATED]]) });
      });
      drawGeo.mock.calls.forEach((c) => expect(c[5]).not.toHaveProperty('unrated'));
    });
  });

  describe('the per-place "stood down" layer (big-seas F4)', () => {
    const KEY = `${TODAY}:SUNSET`;
    const STOOD = [
      { lat: 55.4, lng: -1.6, reason: 'HIGH_CLOUD', rid: 'Northumberland & Tyneside', key: '#9' },
      { lat: 55.5, lng: -1.7, reason: 'PRECIPITATION', rid: 'Northumberland & Tyneside', key: '#10' },
    ];
    const cardName = () => screen.getByTestId('wf-heat-card').textContent;

    it('hands a thumbnail its stood places, and the rated neighbour keeps its own point', async () => {
      const pointSets = scoredWindows([stripCard({ bestRating: 4 })]);
      await withMeasuredThumbs(160, async () => {
        await renderStrip({
          cards: [stripCard({ bestRating: 4 })], pointSets, stoodSets: new Map([[KEY, STOOD]]),
        });
      });
      const [, , , points, , opts] = drawGeo.mock.calls.at(-1);
      expect(opts.stood).toBe(STOOD);
      expect(points).toBe(pointSets.get(KEY));
      expect(points[0].r).toEqual([4]);
      expect(opts).not.toHaveProperty('standRadius');
    });

    it('still hatches a whole-window stand-down (unscored: no rating, so no bestRating gate)', async () => {
      await withMeasuredThumbs(160, async () => {
        await renderStrip({ cards: [UNSCORED], stoodSets: new Map([[UNSCORED.key, STOOD]]) });
      });
      const opts = drawGeo.mock.calls.at(-1)[5];
      expect(opts.stood).toBe(STOOD);
      // The whole-plate "not rated yet" is withdrawn where places stood down: it would lie over them.
      expect(opts.hatch).toBe(false);
    });

    describe('the stood field (stood-down-field plan D2/D3)', () => {
      afterEach(() => {
        setMode('verdict');
      });

      it('hands the kernel the weather-stood places as stoodField, leaving points untouched', async () => {
        const pointSets = scoredWindows([stripCard({ bestRating: 4 })]);
        await withMeasuredThumbs(160, async () => {
          await renderStrip({
            cards: [stripCard({ bestRating: 4 })], pointSets, stoodSets: new Map([[KEY, STOOD]]),
          });
        });
        const [, , , points, , opts] = drawGeo.mock.calls.at(-1);
        expect(opts.stoodField).toEqual(STOOD);
        expect(points).toBe(pointSets.get(KEY));
      });

      it('drops a tide stand-down that reached the list from the field, as from the hatch', async () => {
        const tide = { lat: 55.6, lng: -1.8, reason: 'TIDE_MISALIGNED', rid: 'Northumberland & Tyneside', key: '#11' };
        await withMeasuredThumbs(160, async () => {
          await renderStrip({ cards: [UNSCORED], stoodSets: new Map([[UNSCORED.key, [...STOOD, tide]]]) });
        });
        expect(drawGeo.mock.calls.at(-1)[5].stoodField).toEqual(STOOD);
      });

      it('carries no stoodField key when nothing stood', async () => {
        await withMeasuredThumbs(160, async () => {
          await renderStrip({ cards: [stripCard({ bestRating: 4 })] });
        });
        expect(drawGeo.mock.calls.at(-1)[5]).not.toHaveProperty('stoodField');
      });

      it('caps the haze and withholds the bloom for an UNRATED window; MAYBE keeps both', async () => {
        setMode('temp');
        const render = async (verdict) => {
          drawGeo.mockClear();
          await withMeasuredThumbs(160, async () => {
            await renderStrip({ cards: [stripCard({ verdict, confidence: 'high' })] });
          });
          cleanup();
          return drawGeo.mock.calls.at(-1)[5];
        };
        const maybe = await render('MAYBE');
        const unrated = await render('UNRATED');
        expect(maybe.conf).toBe(1);
        expect(maybe.bloom).toBe(1);
        expect(unrated.conf).toBe(0.5);
        expect(unrated).not.toHaveProperty('bloom');
      });
    });

    it('keeps the plate hatch when nothing stood in frame (none, or tide-only so no entry)', async () => {
      await withMeasuredThumbs(160, async () => {
        await renderStrip({ cards: [UNSCORED] });
      });
      expect(drawGeo.mock.calls.at(-1)[5].hatch).toBe(true);
    });

    it('draws still-unrated places beside stood ones on an unscored window, and speaks it', async () => {
      const unrated = [{ id: 9, name: 'Alnmouth', lat: 55.4, lng: -1.6, rid: 'R', r: [0] }];
      await withMeasuredThumbs(160, async () => {
        await renderStrip({
          cards: [UNSCORED],
          stoodSets: new Map([[UNSCORED.key, STOOD]]),
          unratedSets: new Map([[UNSCORED.key, unrated]]),
        });
      });
      const opts = drawGeo.mock.calls.at(-1)[5];
      expect(opts.hatch).toBe(false);
      expect(opts.unrated).toBe(unrated);
      expect(opts.stood).toBe(STOOD);
      expect(cardName()).toContain('some places stood down by the weather — none rated yet');
      expect(cardName()).not.toContain('not scored');
    });

    it('speaks a fully stood-down window as stood down, never "not scored"', async () => {
      await renderStrip({ cards: [UNSCORED], stoodSets: new Map([[UNSCORED.key, STOOD]]) });
      expect(cardName()).toContain('stood down by the weather — no place rated');
      expect(cardName()).not.toContain('not scored');
    });

    describe('the visible Spread and Best rows say "stood down" where the sentence does', () => {
      // Readers took "none rated yet" / "not scored yet" under the stood-down hatch for a fault or "too far
      // ahead". The rows now agree with the card's spoken name and the Map's "Stood down by the weather".
      const POOLED = (extra = {}) => stripCard({
        ...UNSCORED, reachLimitMinutes: 45, pool: [poolSpot({ rating: null })], bestReach: null, ...extra,
      });
      const UNRATED_HERE = [{ id: 9, name: 'Alnmouth', lat: 55.4, lng: -1.6, rid: 'R', r: [0] }];

      it('says "stood down" in the Spread note and tooltip and "stood down by the weather" in Best when every place stood', async () => {
        const card = POOLED();
        await renderStrip({ cards: [card], stoodSets: new Map([[card.key, STOOD]]) });
        expect(screen.getByTestId('wf-heat-spread-note')).toHaveTextContent(/^stood down$/);
        expect(screen.getByTestId('wf-heat-spread'))
          .toHaveAttribute('title', '1 location within reach — stood down by the weather.');
        expect(screen.getByTestId('wf-heat-best')).toHaveTextContent(/^stood down by the weather$/);
        // The spoken name is exactly today's: the new visible words are substrings of it.
        expect(cardName()).toContain('stood down by the weather — no place rated');
        expect(cardName()).not.toContain('not scored');
        expect(cardName()).not.toContain('best, not scored yet');
      });

      it('appends the no-route count to the stood-down tooltip too', async () => {
        const card = POOLED({ reachUnroutableCount: 2, reachOriginName: 'Keswick' });
        await renderStrip({ cards: [card], stoodSets: new Map([[card.key, STOOD]]) });
        expect(screen.getByTestId('wf-heat-spread')).toHaveAttribute(
          'title', '1 location within reach — stood down by the weather. · 2 places have no route from Keswick',
        );
      });

      it('keeps "none rated yet" in the Spread note and says "some places stood down" in Best while unrated places remain', async () => {
        const card = POOLED();
        await renderStrip({
          cards: [card],
          stoodSets: new Map([[card.key, STOOD]]),
          unratedSets: new Map([[card.key, UNRATED_HERE]]),
        });
        expect(screen.getByTestId('wf-heat-spread-note')).toHaveTextContent('none rated yet');
        expect(screen.getByTestId('wf-heat-spread'))
          .toHaveAttribute('title', '1 location within reach — none rated yet.');
        expect(screen.getByTestId('wf-heat-best')).toHaveTextContent(/^some places stood down$/);
        expect(cardName()).toContain('some places stood down by the weather — none rated yet');
      });

      it('changes nothing where no ground stood down', async () => {
        const card = POOLED();
        await renderStrip({ cards: [card] });
        expect(screen.getByTestId('wf-heat-spread-note')).toHaveTextContent('none rated yet');
        expect(screen.getByTestId('wf-heat-best')).toHaveTextContent('not scored yet');
      });

      it('keeps "nothing in reach" on an empty pool even with stood ground', async () => {
        await renderStrip({ cards: [UNSCORED], stoodSets: new Map([[UNSCORED.key, STOOD]]) });
        expect(screen.getByTestId('wf-heat-best')).toHaveTextContent('nothing in reach');
        expect(screen.getByTestId('wf-heat-best')).not.toHaveTextContent('stood down');
      });

      it('leaves a rated window\'s rows alone when places stood down beside the rated ones', async () => {
        const card = ratedCard();
        await renderStrip({ cards: [card], stoodSets: new Map([[card.key, STOOD]]) });
        expect(screen.getByTestId('wf-heat-best')).not.toHaveTextContent('stood down');
        expect(screen.getByTestId('wf-heat-best-rating')).toHaveTextContent('4★');
        expect(screen.getByTestId('wf-heat-spread-note')).toHaveTextContent('1/1 rated');
      });
    });

    it('counts, speaks and keys only stood places inside the thumbnail\'s frame, but paints them all', async () => {
      const outside = [{ lat: 54, lng: -1.2, reason: 'HIGH_CLOUD', rid: 'Yorkshire', key: '#77' }];
      await withMeasuredThumbs(160, async () => {
        await renderStrip({
          cards: [stripCard({ bestRating: 4 })], stoodSets: new Map([[KEY, outside]]),
        });
      });
      expect(drawGeo.mock.calls.at(-1)[5].stood).toBe(outside);
      expect(screen.queryByTestId('wf-heat-key-standdown')).toBeNull();
      expect(cardName()).not.toContain('stood down by the weather');

      cleanup();
      await renderStrip({
        cards: [stripCard({ bestRating: 4 })], stoodSets: new Map([[KEY, [...STOOD, ...outside]]]),
      });
      expect(cardName()).toContain('2 locations stood down by the weather');
    });

    it('passes none when the set is empty or absent, nor on an away cell', async () => {
      await withMeasuredThumbs(160, async () => {
        await renderStrip({ cards: [stripCard({ bestRating: 4 })], stoodSets: new Map([[KEY, []]]) });
      });
      expect(drawGeo.mock.calls.at(-1)[5]).not.toHaveProperty('stood');

      drawGeo.mockClear();
      await withMeasuredThumbs(160, async () => {
        await renderStrip({ cards: [stripCard({ bestRating: 4 })] });
      });
      expect(drawGeo.mock.calls.at(-1)[5]).not.toHaveProperty('stood');

      drawGeo.mockClear();
      const away = stripCard({
        key: '2026-08-06:SUNSET', date: '2026-08-06', bestRating: null, away: true,
        verdict: null, verdictLabel: 'Not forecast',
      });
      await withMeasuredThumbs(160, async () => {
        await renderStrip({ cards: [away], stoodSets: new Map([[away.key, STOOD]]) });
      });
      drawGeo.mock.calls.forEach((c) => expect(c[5]).not.toHaveProperty('stood'));
    });

    it('shows the legend\'s third swatch only while a visible thumbnail has stood ground', async () => {
      await renderStrip({
        cards: [stripCard({ bestRating: 4 })], stoodSets: new Map([[KEY, STOOD]]),
      });
      const key = screen.getByTestId('wf-heat-key-standdown');
      expect(key).toHaveTextContent('stood down — ruled out by the weather');
      expect(screen.getByTestId('wf-heat-key-standdown-swatch').className).toContain('wf-legend-swatch-standdown');
      // The two existing swatches are undisturbed.
      expect(screen.getByTestId('wf-heat-key-hatch')).toHaveTextContent('not rated yet');
      expect(screen.getByTestId('wf-heat-key-plain')).toHaveTextContent('no places');

      cleanup();
      await renderStrip({ cards: [stripCard({ bestRating: 4 })], stoodSets: new Map([[KEY, []]]) });
      expect(screen.queryByTestId('wf-heat-key-standdown')).toBeNull();

      cleanup();
      const away = stripCard({
        key: '2026-08-06:SUNSET', date: '2026-08-06', bestRating: null, away: true,
        verdict: null, verdictLabel: 'Not forecast',
      });
      await renderStrip({ cards: [away], stoodSets: new Map([[away.key, STOOD]]) });
      expect(screen.queryByTestId('wf-heat-key-standdown')).toBeNull();
      expect(cardName()).not.toContain('stood down by the weather');
    });

    it('says how many places stood down in the hidden sentence, singular for one', async () => {
      await renderStrip({
        cards: [stripCard({ bestRating: 4 })], stoodSets: new Map([[KEY, STOOD]]),
      });
      expect(cardName()).toContain('2 locations stood down by the weather');

      cleanup();
      await renderStrip({
        cards: [stripCard({ bestRating: 4 })], stoodSets: new Map([[KEY, STOOD.slice(0, 1)]]),
      });
      expect(cardName()).toContain('1 location stood down by the weather');
      expect(cardName()).not.toContain('1 locations');

      cleanup();
      await renderStrip({ cards: [stripCard({ bestRating: 4 })], stoodSets: new Map([[KEY, []]]) });
      expect(cardName()).not.toContain('stood down by the weather');
    });
  });

  it('leaves a RATED window alone even when its field has no points to paint', async () => {
    // ⚠️ The production defect, in one test. An empty point set is a fact about the join behind
    // the picture, not about the forecast — on 2026-08-19 three windows the payload was rating had
    // one, and a Saturday drew a hatched plate reading "not scored" directly above its own card
    // reading `best spot 5★`. Marking a window the surface beneath it is rating is worse than the
    // blank this whole channel was built to fix.
    await withMeasuredThumbs(160, async () => {
      await renderStrip({ cards: [stripCard({ bestRating: 5 })], pointSets: new Map() });
    });

    expect(drawGeo.mock.calls.at(-1)[5].hatch).toBe(false);
    expect(screen.getByTestId('wf-heat-card')).not.toHaveAttribute('data-unscored');
  });

  it('marks a window with no served rating even when its field DOES have points', async () => {
    // The converse, and the reason the predicate is not "either signal will do": the two can
    // disagree in both directions, and the payload's own answer is the one that governs.
    await withMeasuredThumbs(160, async () => {
      await renderStrip({
        cards: [UNSCORED],
        pointSets: new Map([[UNSCORED.key, [
          { id: 1, name: 'Bamburgh Beach', lat: 55.61, lng: -1.71, rid: 'R', r: [4] },
        ]]]),
      });
    });

    expect(drawGeo.mock.calls.at(-1)[5].hatch).toBe(true);
    expect(screen.getByTestId('wf-heat-card')).toHaveAttribute('data-unscored', 'true');
  });

  it('leaves an away window to its own truer word, and does not call it unscored', async () => {
    // It carries no rating either — nothing is evaluated on a travel day — so the bare predicate
    // catches it. "Not forecast" is the stronger claim and the one the payload supports: the
    // weather never ran for it, where an unscored live window has a real verdict and no rating.
    const away = stripCard({
      key: '2026-08-06:SUNSET',
      date: '2026-08-06',
      label: 'Thursday sunset',
      time: '20:21',
      verdict: null,
      verdictLabel: 'Not forecast',
      bestRating: null,
      away: true,
    });
    await renderStrip({ cards: [SCORED, away] });

    const cells = screen.getAllByTestId('wf-heat-card');
    expect(cells[1]).toHaveAttribute('data-away', 'true');
    expect(cells[1]).not.toHaveAttribute('data-unscored');
  });
});

describe('WindowFirstHeatStrip — "in reach" words on an empty window need a tier that acted', () => {
  const emptyWindow = (extra) => stripCard({ pool: [], reachMeasured: true, bestReach: null, ...extra });

  it('says "nothing to show" under Any, though the reader is measured', async () => {
    await renderStrip({ cards: [emptyWindow({ reachLimitMinutes: null, reachTotal: 3 })] });
    expect(screen.getByTestId('wf-heat-best')).toHaveTextContent('nothing to show');
    expect(screen.getByTestId('wf-heat-spread')).toHaveAttribute('title', 'Nothing to show for this one.');
  });

  it('says "nothing to show" when a tier is active but the window held no places to gate', async () => {
    await renderStrip({ cards: [emptyWindow({ reachLimitMinutes: 45, reachTotal: 0 })] });
    expect(screen.getByTestId('wf-heat-best')).toHaveTextContent('nothing to show');
  });

  it('says "nothing in reach" under 45 min when the tier emptied a window that held places', async () => {
    await renderStrip({ cards: [emptyWindow({ reachLimitMinutes: 45, reachTotal: 3 })] });
    expect(screen.getByTestId('wf-heat-best')).toHaveTextContent('nothing in reach');
    expect(screen.getByTestId('wf-heat-spread')).toHaveAttribute('title', 'Nothing within reach for this one.');
  });
});

describe('WindowFirstHeatStrip — the header, footer and beyond line', () => {
  it('states the horizon with NO count of any kind', async () => {
    // §2.6 and §4.3 both say "kicker + rule, no count", and §6 clause 4 bans counts of our own data
    // outright — the mock's "204 rated locations · 51 named" is a fact about the database, and
    // `WindowAttributeRow` and the retired rail were each stripped of exactly
    // this copy. An earlier cut printed "The next 2 days", reasoning that a count of the days DRAWN
    // is not a database count; the plan says no count, twice, unqualified, so the number went. (The
    // design's static "Next four days" is not portable either: six windows span three dates or four
    // depending on whether the day's sunrise has passed.)
    await renderStrip({
      cards: [
        stripCard(),
        stripCard({ key: '2026-08-05:SUNRISE', date: '2026-08-05', label: 'Tomorrow sunrise' }),
        stripCard({ key: '2026-08-05:SUNSET', date: '2026-08-05', label: 'Tomorrow sunset' }),
      ],
    });

    // The strip draws no heading of its own any more (This week's bar is the heading, screen-spec.md D3).
    expect(within(screen.getByTestId('wf-heat-strip')).queryByRole('heading')).toBeNull();
    expect(screen.getByTestId('wf-heat-strip').textContent).not.toMatch(/\d+\s+(rated )?locations/i);
  });

  it('decodes the ramp and admits the haze, in the design\'s own words', async () => {
    await renderStrip();
    const foot = screen.getByTestId('wf-heat-foot');

    expect(foot).toHaveTextContent('poor → worth it');
    expect(foot).toHaveTextContent('later days look hazier — lower confidence');
    // The old right-hand explainer clause is gone for good.
    expect(foot).not.toHaveTextContent('Colour and hatch cover every place in the forecast');
    expect(foot).not.toHaveTextContent('the cards allow for your drive');
  });

  it('names the regions beyond the planning area, and only the measured ones', async () => {
    // `beyondRegions` withholds an unmeasured region on purpose: "beyond your planning area" is a
    // claim about a drive, and naming one nobody computed would be inventing the distance.
    await renderStrip({
      spots: [
        spot(),
        spot({ id: 2, regionName: 'The Highlands', rid: 'The Highlands' }),
        spot({ id: 3, regionName: 'Snowdonia', rid: 'Snowdonia' }),
        spot({ id: 4, regionName: 'Unmeasured', rid: 'Unmeasured' }),
      ],
      reachById: new Map([
        [1, { driveMinutes: 66 }],
        [2, { driveMinutes: GLANCE_MINUTES + 1 }],
        [3, { driveMinutes: GLANCE_MINUTES + 90 }],
      ]),
    });

    const beyond = screen.getByTestId('wf-heat-beyond');
    // "from home", never the design's "and not in the field". The field is NOT area-filtered — only
    // the framing is (plan §3: the lens does not filter the field), and `bbox` pads the frame by
    // 1.7× in longitude — so a beyond region can be, and often is, painted. The line names a drive,
    // which is the one thing `beyondRegions` actually measured.
    // Two regions, nearest first, joined by the arm's own middle dot — with one, the separator is
    // untested and `join(', ')` would pass.
    expect(beyond).toHaveTextContent('Beyond 3h from home: The Highlands · Snowdonia');
    expect(beyond).not.toHaveTextContent('not in the field');
    expect(beyond).not.toHaveTextContent('Unmeasured');
  });

  it('draws no beyond line when everything measured is inside the area', async () => {
    await renderStrip({ reachById: new Map([[1, { driveMinutes: 66 }]]) });
    expect(screen.queryByTestId('wf-heat-beyond')).toBeNull();
  });

  it('draws no beyond line at all for a user with no reach data', async () => {
    // The no-home degrade. With nothing measured every region is in the area (D6: never synthesise
    // a smaller one), so there is nothing to name and the line is absent rather than empty.
    await renderStrip({ spots: [spot(), spot({ id: 2, regionName: 'The Highlands', rid: 'The Highlands' })] });
    expect(screen.queryByTestId('wf-heat-beyond')).toBeNull();
  });

  it('offers no search link when the caller wires none', async () => {
    // The link is a P7 addition and is opt-in: a strip rendered without a handler keeps the P2
    // behaviour exactly, which is what makes it safe to hand to a caller that has no search.
    await renderStrip({
      spots: [spot(), spot({ id: 2, regionName: 'The Highlands', rid: 'The Highlands' })],
      reachById: new Map([[1, { driveMinutes: 66 }], [2, { driveMinutes: GLANCE_MINUTES + 1 }]]),
    });

    expect(within(screen.getByTestId('wf-heat-beyond')).queryByRole('button')).toBeNull();
  });

  it('offers a search link naming the NEAREST beyond region, and hands that name back', async () => {
    // Nearest first, because `beyondRegions` is sorted that way and it is the one a reader is most
    // likely to want. One link rather than one per region: six would make the tail longer than the
    // strip it is a footnote to, and the search box is editable.
    const onSearchRegion = vi.fn();
    await renderStrip({
      spots: [
        spot(),
        spot({ id: 2, regionName: 'The Highlands', rid: 'The Highlands' }),
        spot({ id: 3, regionName: 'Snowdonia', rid: 'Snowdonia' }),
      ],
      reachById: new Map([
        [1, { driveMinutes: 66 }],
        [2, { driveMinutes: GLANCE_MINUTES + 90 }],
        [3, { driveMinutes: GLANCE_MINUTES + 1 }],
      ]),
      onSearchRegion,
    });

    const link = screen.getByTestId('wf-heat-beyond-search');
    expect(link).toHaveTextContent('Plan from Snowdonia');
    fireEvent.click(link);
    expect(onSearchRegion).toHaveBeenCalledWith('Snowdonia');
  });
});

/**
 * The origin's effect on the strip (plan §4.8) — the design's headline state.
 *
 * <p><b>What breaks if these fail.</b> "All six thumbnails re-frame" is the whole visible claim of
 * the origin move. The frame reaches the kernel as {@code opts.fit}, so that argument is the only
 * place the claim can be checked without a canvas — and it is checked on EVERY card, because a
 * re-frame that applied to one thumbnail would be worse than none: six pictures at two scales read
 * as a forecast difference.
 */
describe('WindowFirstHeatStrip — the origin re-frames it', () => {
  const LAKES = spot({ id: 9, name: 'Derwentwater', regionName: 'Lake District', rid: 'Lake District', lat: 54.58, lng: -3.14 });
  const ORIGIN = { name: 'Lake District', baseName: 'Keswick' };
  const TWO_CARDS = [
    stripCard(),
    stripCard({ key: '2026-08-05:SUNRISE', date: '2026-08-05', dow: 'Wed', sunrise: true, label: 'Tomorrow sunrise', time: '05:20' }),
  ];

  it('⚠️ fits EVERY thumbnail to the origin\'s own region, not to the planning area', async () => {
    // Measured thumbs, because jsdom reports 0 for every box and the strip does not paint at zero
    // width — so without this the calls the assertions read never happen.
    await withMeasuredThumbs(160, async () => {
      await renderStrip({ cards: TWO_CARDS, spots: [spot(), LAKES], origin: ORIGIN });
    });

    expect(drawGeo).toHaveBeenCalledTimes(2);
    const fits = drawGeo.mock.calls.map((call) => call[5].fit);
    expect(fits[0]).toEqual(bbox([LAKES]));
    expect(fits[1]).toEqual(fits[0]);
    // And it is a DIFFERENT frame from the home one, or the assertion above would pass on a
    // component that ignored the origin entirely.
    expect(fits[0]).not.toEqual(bbox([spot(), LAKES]));
  });

  it('⚠️ leaves the POINT SET whole — framing must never become the filter §3 forbids', async () => {
    // The footer promises "colour shows the whole forecast". An origin narrows what is
    // in shot; it must not remove a point from the blend, or a spot just outside the frame would
    // stop lighting the edge of it.
    const points = [
      { id: 1, lat: 55.61, lng: -1.71, r: [4] },
      { id: 9, lat: 54.58, lng: -3.14, r: [2] },
    ];
    await withMeasuredThumbs(160, async () => {
      await renderStrip({
        spots: [spot(), LAKES],
        origin: ORIGIN,
        pointSets: new Map([[stripCard().key, points]]),
      });
    });

    expect(drawGeo.mock.calls[0][3]).toBe(points);
  });

  it('withholds the beyond line when away — "beyond 3h from home" is about the home area', async () => {
    await renderStrip({
      spots: [spot(), spot({ id: 2, regionName: 'The Highlands', rid: 'The Highlands' })],
      reachById: new Map([[1, { driveMinutes: 66 }], [2, { driveMinutes: GLANCE_MINUTES + 1 }]]),
      origin: ORIGIN,
      onSearchRegion: vi.fn(),
    });

    expect(screen.queryByTestId('wf-heat-beyond')).toBeNull();
  });

  it('frames on the planning area with no origin', async () => {
    await withMeasuredThumbs(160, async () => {
      await renderStrip({ spots: [spot(), LAKES] });
    });
    expect(drawGeo.mock.calls[0][5].fit).toEqual(bbox([spot(), LAKES]));
  });

  it('⚠️ re-frames on an origin CHANGE, not only on a first render with one set', async () => {
    // The mutation this catches is `origin` dropped from the framing memo's dependency list: the
    // first render is correct either way, and the strip then keeps the previous frame for the rest
    // of the session — a stale-frame defect no render-once test can see.
    await withMeasuredThumbs(160, async () => {
      const props = {
        cards: [stripCard()],
        spots: [spot(), LAKES],
        pointSets: scoredWindows([stripCard()]),
        todayStr: TODAY,
      };
      let rerender;
      await act(async () => {
        ({ rerender } = render(<WindowFirstHeatStrip {...props} />));
      });
      expect(drawGeo.mock.calls[0][5].fit).toEqual(bbox([spot(), LAKES]));

      await act(async () => {
        rerender(<WindowFirstHeatStrip {...props} origin={ORIGIN} />);
      });

      const last = drawGeo.mock.calls[drawGeo.mock.calls.length - 1];
      expect(last[5].fit).toEqual(bbox([LAKES]));
    });
  });
});

describe('WindowFirstHeatStrip — the confidence channel', () => {
  it('hazes a window whose confidence the payload never carried, from the horizon alone', async () => {
    // `resolveConfidence` is fail-soft: with no backend tier it infers from the horizon and CAPS the
    // inference at medium, which CLAUDE.md flags as load-bearing — an absent field means either a
    // legacy payload or a deliberate null, and the client cannot tell them apart. So a null must
    // never resolve to full confidence. `todayStr` is what makes the horizon term real.
    await withMeasuredThumbs(160, async () => {
      await renderStrip({ cards: [stripCard({ confidence: null })], todayStr: TODAY });
    });
    const sameDay = drawGeo.mock.calls[0][5].conf;
    drawGeo.mockClear();

    await withMeasuredThumbs(160, async () => {
      await renderStrip({ cards: [stripCard({ confidence: null })], todayStr: '2026-07-30' });
    });
    const farOut = drawGeo.mock.calls[0][5].conf;

    expect(sameDay).toBeLessThan(1);
    expect(farOut).toBeLessThan(sameDay);
  });

  it('hazes an UNRATED window by the SERVER\'s tier, not the horizon\'s MEDIUM (F5), and marks nothing', async () => {
    // `buildWindowCards` now carries the served tier for UNRATED; the haze reads `card.confidence`
    // through `resolveConfidence`. A null here fell back to the horizon's inferred (capped-medium)
    // tier, drawing a window the server floored LOW at the same strength as a medium one.
    await withMeasuredThumbs(160, async () => {
      await renderStrip({
        cards: [stripCard({ verdict: 'UNRATED', verdictLabel: 'Too few rated', confidence: 'low' })],
        todayStr: TODAY,
      });
    });
    const served = drawGeo.mock.calls[0][5].conf;
    // The badge side, on the card that carried the served 'low': no mark, no tier word.
    expect(screen.queryByTestId('provisional-mark')).toBeNull();
    expect(screen.getByTestId('wf-heat-card').textContent).not.toMatch(/\b(low|medium|high|provisional)\b/i);
    cleanup();
    drawGeo.mockClear();
    await withMeasuredThumbs(160, async () => {
      await renderStrip({
        cards: [stripCard({ verdict: 'UNRATED', verdictLabel: 'Too few rated', confidence: null })],
        todayStr: TODAY,
      });
    });
    const inferred = drawGeo.mock.calls[0][5].conf;
    // Since stood-down-field plan D3 an UNRATED window is capped at the low tier whatever its tier, so the
    // inferred (capped-medium) fallback no longer draws a thin sample stronger than the served 'low'.
    expect(served).toBe(0.5);
    expect(inferred).toBe(served);
  });

  it('renders no confidence MARK anywhere — the haze is the whole of it', async () => {
    // Plan §2.7's "one uniform channel": the window card's verdict badge is the only place
    // confidence becomes a visible mark, and the retired day rail carried a test saying it rendered
    // none. The strip consumes the same tier and must spend it entirely on the canvas — no tier
    // word, no percentage (D3 rejects the design's `◐ 88%` outright), no glyph.
    await renderStrip({ cards: [stripCard({ confidence: 'low' })] });

    // The footer's honest caption ("later days look hazier — lower confidence") is required by
    // D3 and is excluded: it explains the channel rather than marking one window's tier.
    const cardText = screen.getByTestId('wf-heat-card').textContent;
    expect(cardText).not.toMatch(/\b(low|medium|high|provisional)\b|%|◐/i);
  });
});

describe('WindowFirstHeatStrip — the legend', () => {
  // MODE is scoreRamp module state, not a per-test fixture — a test that switches it and forgets
  // to undo it leaks into every case that runs after it, in this file or another.
  afterEach(() => {
    setMode('verdict');
  });

  it('paints the ramp bar from the ramp module, not from a copied gradient', async () => {
    // `scoreRamp.js` exists so the canvas and everything beside it read one set of literals. A
    // hand-written CSS gradient here would be a second copy that drifts with nothing failing, which
    // is the exact case the module's own header argues against — so the bar's stops must BE the
    // ramp's stops. Compared as `rgb()` triples because that is what a browser (and jsdom) stores an
    // inline hex as; comparing the source strings would pass on a stylesheet that never applied.
    //
    // MODE defaults to 'verdict' and this stage is provably zero-visual-change while it does, so
    // this also pins today's rendered output byte-for-byte.
    await renderStrip();

    const painted = screen.getByTestId('wf-heat-legbar').style.background;
    STOPS_VERDICT.forEach((stop) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(stop.hex.slice(i, i + 2), 16));
      expect(painted).toContain(`rgb(${r}, ${g}, ${b})`);
    });
  });

  it('repaints from the temperature stops once setMode(\'temp\') is called — proving the gradient is read live, not frozen at import', async () => {
    // This bar used to be a module-level constant (`RAMP_GRADIENT`) computed once when this test
    // file's first `import` of the component resolved — which already happened, above, before this
    // test runs. Calling setMode here, well after that import, is exactly what a frozen-at-import
    // value could not react to: if the fix regressed back to a constant, this test would still see
    // the verdict ramp because the module loaded before `setMode('temp')` ever ran.
    setMode('temp');
    await renderStrip();

    const painted = screen.getByTestId('wf-heat-legbar').style.background;
    STOPS_TEMP.forEach((stop) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(stop.hex.slice(i, i + 2), 16));
      expect(painted).toContain(`rgb(${r}, ${g}, ${b})`);
    });
    STOPS_VERDICT.forEach((stop) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(stop.hex.slice(i, i + 2), 16));
      expect(painted).not.toContain(`rgb(${r}, ${g}, ${b})`);
    });
  });
});

describe('WindowFirstHeatStrip — the heat bloom (map-tab-v2-plan.md §3 P2)', () => {
  // MODE is scoreRamp module state — see the legend block's own note above.
  afterEach(() => {
    setMode('verdict');
  });

  it('adds this surface\'s exact bloom dials in temperature mode (README "Plan tab thumbnails" row)', async () => {
    setMode('temp');
    await withMeasuredThumbs(160, async () => {
      await renderStrip();
    });
    const opts = drawGeo.mock.calls.at(-1)[5];
    expect(opts.bloom).toBe(1);
    expect(opts.bloomFrom).toBe(3);
    expect(opts.bloomA).toBe(155);
    expect(opts.bloomBlur).toBe(0.9);
  });

  it('carries NO bloom keys at all in verdict mode — absence, not a falsy value', async () => {
    // The verdict ramp has no luminance inversion, so a bloom over it would be a false signal
    // (plan D-1). `bloom: 0` would still be a key `field()` would read; the options object here
    // must be identical to today's pre-P2 shape.
    setMode('verdict');
    await withMeasuredThumbs(160, async () => {
      await renderStrip();
    });
    const opts = drawGeo.mock.calls.at(-1)[5];
    expect('bloom' in opts).toBe(false);
    expect('bloomFrom' in opts).toBe(false);
    expect('bloomA' in opts).toBe(false);
    expect('bloomBlur' in opts).toBe(false);
  });
});

describe('WindowFirstHeatStrip — the canvases', () => {
  it('hides them from the accessibility tree, because the words are the answer', async () => {
    await renderStrip();
    screen.getAllByTestId('wf-heat-canvas')
      .forEach((cv) => expect(cv).toHaveAttribute('aria-hidden', 'true'));
  });

  it('gives every thumbnail one', async () => {
    await renderStrip({
      cards: [stripCard(), stripCard({ key: '2026-08-05:SUNRISE', date: '2026-08-05' })],
    });
    expect(screen.getAllByTestId('wf-heat-canvas')).toHaveLength(2);
  });

  it('carries the class and the column count its phone transpose rule selects', async () => {
    // jsdom evaluates no `@media` rule, so the CLASS and the custom property are the hooks this file
    // can pin (`frontend-test-standards.md`: assert the class, leave the pixels to the browser
    // check). The desktop rule is `repeat(var(--dc), 1fr)` with explicit placement; the ≤639px rule
    // drops to two columns, flows the same markup and spans the day headings — never a horizontal
    // scroller, which is the half of the retired rail worth not repeating.
    await renderStrip();
    const grid = screen.getByTestId('wf-heat-grid');
    expect(grid).toHaveClass('wf-hstrip');
    expect(grid).toHaveStyle({ '--dc': '1' });
  });
});

describe('WindowFirstHeatStrip — the row-rails branch (matrix-axis plan §6, D1/D3/D4)', () => {
  afterEach(() => {
    useIsMobile.mockReturnValue(false);
  });

  it('mounts the rows structure on the desktop default, and the plain single-grid markup on a phone', async () => {
    const { rerender } = await renderStrip();
    const desktopGrid = screen.getByTestId('wf-heat-grid');
    expect(desktopGrid).toHaveClass('wf-hstrip', 'wf-hstrip-rows');
    expect(screen.getByTestId('wf-heat-dhrow')).toBeInTheDocument();
    expect(screen.getAllByTestId('wf-heat-rail')).toHaveLength(2);

    useIsMobile.mockReturnValue(true);
    await rerender();

    // ⚠️ Neither `wf-heat-grid` unmounts nor a second one mounts — it is the SAME container
    // re-rendered without the rows modifier, `.wf-dhrow` or any rail (D3: one structure at a time).
    const phoneGrid = screen.getByTestId('wf-heat-grid');
    expect(phoneGrid).toHaveClass('wf-hstrip');
    expect(phoneGrid).not.toHaveClass('wf-hstrip-rows');
    expect(screen.queryByTestId('wf-heat-dhrow')).toBeNull();
    expect(screen.queryByTestId('wf-heat-rail')).toBeNull();
  });

  it('⚠️ repaints on the branch flip itself, not only on a resize/RO event that happens to follow it', async () => {
    // `useHeatCanvas`'s paint effect re-runs only on its own nonces (a resize/RO observation, or the
    // vendored coastline resolving) — neither of which `isMobile` toggling alone is guaranteed to
    // move. Without an explicit repaint on the flip, the freshly-mounted branch's canvases would
    // stay blank until an UNRELATED later event happened to paint them (a real defect a reviewer
    // found against the first cut of this phase). No resize/RO event is fired here at all — if the
    // repaint depended on one, this test would see a single call for the whole render.
    let rerender;
    await withMeasuredThumbs(160, async () => {
      ({ rerender } = await renderStrip());
    });
    expect(drawGeo).toHaveBeenCalledTimes(1);
    drawGeo.mockClear();

    useIsMobile.mockReturnValue(true);
    await withMeasuredThumbs(160, async () => {
      await rerender();
    });
    expect(drawGeo).toHaveBeenCalledTimes(1);
  });

  /**
   * Four days: today (sunset only, gone this morning), an ordinary paired day, an AWAY day (both
   * windows travel) and a solo sunrise-only day past the end of the forecast — deliberately built
   * to exercise every branch `buildWindowMatrix` can produce in one fixture, per the plan's D1/D5/D9
   * assertion list.
   */
  const ROWS_FIXTURE = [
    stripCard(),
    stripCard({
      key: '2026-08-05:SUNRISE', date: '2026-08-05', targetType: 'SUNRISE', sunrise: true, dow: 'Wed',
      label: 'Tomorrow sunrise', time: '05:20',
    }),
    stripCard({
      key: '2026-08-05:SUNSET', date: '2026-08-05', targetType: 'SUNSET', dow: 'Wed',
      label: 'Tomorrow sunset', time: '21:09',
    }),
    stripCard({
      key: '2026-08-06:SUNRISE', date: '2026-08-06', targetType: 'SUNRISE', sunrise: true, dow: 'Thu',
      label: 'Thursday sunrise', time: '05:22', away: true, verdict: null, verdictLabel: 'Not forecast',
    }),
    stripCard({
      key: '2026-08-06:SUNSET', date: '2026-08-06', targetType: 'SUNSET', dow: 'Thu',
      label: 'Thursday sunset', time: '21:06', away: true, verdict: null, verdictLabel: 'Not forecast',
    }),
    stripCard({
      key: '2026-08-07:SUNRISE', date: '2026-08-07', targetType: 'SUNRISE', sunrise: true, dow: 'Fri',
      label: 'Friday sunrise', time: '05:24',
    }),
  ];

  it('desktop: dhrow precedes both rails, each row\'s cards land in the matching wf-hcards group', async () => {
    await renderStrip({ cards: ROWS_FIXTURE });

    const grid = screen.getByTestId('wf-heat-grid');
    expect(grid).toHaveStyle({ '--dc': '4' });

    const dhrow = screen.getByTestId('wf-heat-dhrow');
    const rails = screen.getAllByTestId('wf-heat-rail');
    expect(rails).toHaveLength(2);
    rails.forEach((rail) => expect(rail).toHaveAttribute('aria-hidden', 'true'));
    expect(rails[0]).toHaveClass('wf-rail', 'am');
    expect(rails[0]).toHaveTextContent('Sunrise');
    expect(rails[1]).toHaveClass('wf-rail', 'pm');
    expect(rails[1]).toHaveTextContent('Sunset');
    // `.wf-dhrow` before EITHER rail in document order — the sticky stack presumes tiles first.
    rails.forEach((rail) => {
      expect(dhrow.compareDocumentPosition(rail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    // The dhrow holds every day header — four days, none dropped.
    expect(within(dhrow).getAllByTestId('wf-heat-day')).toHaveLength(4);

    const cardGroups = screen.getAllByTestId('wf-heat-cards');
    expect(cardGroups).toHaveLength(2);
    const [amGroup, pmGroup] = cardGroups;

    // Sunrise group: tomorrow's sunrise, the away day's sunrise, Friday's solo sunrise — never a
    // sunset. Today's own sunrise is the "gone" hole, not a card.
    const amCards = within(amGroup).getAllByTestId('wf-heat-card');
    expect(amCards).toHaveLength(3);
    expect(within(amGroup).getByText('this morning has gone')).toBeInTheDocument();

    // Sunset group: today, tomorrow, the away day — never a sunrise. Friday's own sunset is past
    // the end of the forecast, so it is the OTHER named hole, in the PM group this time.
    const pmCards = within(pmGroup).getAllByTestId('wf-heat-card');
    expect(pmCards).toHaveLength(3);
    expect(within(pmGroup).getByText('past the end of the forecast')).toBeInTheDocument();

    // An away day contributes a cell to BOTH rows, not just one — identified by its own time,
    // since the away day's label lives inside the card's longer joined accessible-name sentence
    // rather than as its own text node.
    const amAway = amCards.filter((c) => c.getAttribute('data-away') === 'true');
    expect(amAway).toHaveLength(1);
    expect(amAway[0]).toHaveTextContent('05:22');
    const pmAway = pmCards.filter((c) => c.getAttribute('data-away') === 'true');
    expect(pmAway).toHaveLength(1);
    expect(pmAway[0]).toHaveTextContent('21:06');
  });

  it('phone: no rail, no rows modifier, no dhrow — direct children stay in day-major DOM order', async () => {
    useIsMobile.mockReturnValue(true);
    await renderStrip({ cards: ROWS_FIXTURE });

    expect(screen.queryByTestId('wf-heat-rail')).toBeNull();
    expect(screen.queryByTestId('wf-heat-dhrow')).toBeNull();
    const grid = screen.getByTestId('wf-heat-grid');
    expect(grid).not.toHaveClass('wf-hstrip-rows');

    // The exact sequence the phone CSS's DOM-order flow depends on: header, sunrise cell, sunset
    // cell, once per day — this is what protects day-major flow now that the desktop branch above
    // is row-major (§6.4's "day-major protection now lives in the phone-branch test").
    // Each day's lanes and cards sit in its `.wf-day-body` wrapper (`display: contents`, drawn for every day so cards never
    // re-parent when a day's quiet state changes), so the order is read THROUGH the wrapper.
    const kinds = Array.from(grid.children)
      .flatMap((el) => (el.classList.contains('wf-day-body') ? Array.from(el.children) : [el]))
      .map((el) => el.getAttribute('data-testid'));
    expect(kinds).toEqual([
      'wf-heat-day', 'wf-heat-empty', 'wf-heat-card',
      'wf-heat-day', 'wf-heat-card', 'wf-heat-card',
      'wf-heat-day', 'wf-heat-card', 'wf-heat-card',
      'wf-heat-day', 'wf-heat-card', 'wf-heat-empty',
    ]);
  });
});

describe('WindowFirstHeatStrip — the day-tile row\'s measured height (matrix-axis plan D11(b))', () => {
  /** Heights by class — the same pattern `WindowFirstShellSticky.test.jsx` uses for its own RO. */
  const HEIGHTS = { 'wf-dhrow': 45 };

  beforeEach(() => {
    // A RUNNING observer, unlike the suite-wide no-op stub — nothing here needs to fire it (the
    // effect measures synchronously on attach), but a no-op-only class would silently pass even if
    // that synchronous measurement regressed to depending on the observer's first callback.
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb) { this.cb = cb; }

      observe() {}

      unobserve() {}

      disconnect() {}
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
      const height = Object.entries(HEIGHTS)
        .find(([cls]) => this.classList?.contains(cls))?.[1] ?? 0;
      return {
        height, width: 0, top: 0, left: 0, right: 0, bottom: height, x: 0, y: 0, toJSON: () => ({}),
      };
    });
  });

  afterEach(() => {
    useIsMobile.mockReturnValue(false);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('publishes --wf-dh-h at the tile row\'s measured height, and removes it on the cleanup path', async () => {
    const { rerender } = await renderStrip();
    const section = screen.getByTestId('wf-heat-strip');
    // Never merely "a value was written" — that assertion alone passes at `0px`, which is exactly
    // the defect a mock class absent from `HEIGHTS` would produce (every element measures 0 in
    // jsdom unless the stub above says otherwise).
    expect(section.style.getPropertyValue('--wf-dh-h')).toBe('45px');

    // The cleanup path a fresh-mount phone test can never exercise: the property was never written
    // in the first place there, so there is nothing for that test to prove got removed.
    useIsMobile.mockReturnValue(true);
    await rerender();
    expect(section.style.getPropertyValue('--wf-dh-h')).toBe('');
  });
});

describe('WindowFirstHeatStrip — what it hands the kernel', () => {
  /** Two windows, each with its OWN point set — the fixture the assertions below need. */
  const TWO = [
    stripCard(),
    stripCard({
      key: '2026-08-05:SUNRISE', date: '2026-08-05', dow: 'Wed', sunrise: true,
      label: 'Tomorrow sunrise', time: '05:20',
    }),
  ];
  const pointsFor = (name) => [{ id: 1, name, lat: 55.61, lng: -1.71, rid: 'R', r: [4] }];

  it('reads each window\'s points by KEY and at POINT_SCORE_INDEX', async () => {
    // ⚠️ The P1 seam, and the reason the point sets are a Map rather than an array.
    //
    // TWO cards, deliberately: with one, this test cannot fail. `POINT_SCORE_INDEX` is 0 and the
    // only window index is also 0, so a caller that passed the LOOP index — the exact mutation the
    // seam exists to forbid — satisfies `expect(win).toBe(POINT_SCORE_INDEX)`; and with one entry in
    // the Map, `get(card.key)` and "the first value" are indistinguishable. The second card gives
    // both a value that differs: its window index is 1, and its point set is a different array.
    //
    // What the mutation would cost: the kernel reads `r[win]`, every point carries one score at
    // index 0, so `r[1]` is undefined → NaN, and P0's deliberate "a non-finite score resolves to
    // the BOTTOM of the ramp" rule paints a full-strength dark-red field with the coverage clamp
    // untouched. A window that looks confidently terrible rather than blank.
    const first = pointsFor('Bamburgh Beach');
    const second = pointsFor('Whitby Abbey');
    await withMeasuredThumbs(160, async () => {
      await renderStrip({
        cards: TWO,
        pointSets: new Map([[`${TODAY}:SUNSET`, first], ['2026-08-05:SUNRISE', second]]),
      });
    });

    expect(drawGeo).toHaveBeenCalledTimes(2);
    expect(drawGeo.mock.calls.map((c) => c[3])).toEqual([first, second]);
    expect(drawGeo.mock.calls.map((c) => c[4])).toEqual([POINT_SCORE_INDEX, POINT_SCORE_INDEX]);
  });

  it('measures EACH card\'s own well, and scales that card\'s radius to it', async () => {
    // ⚠️ The change M1 makes to the paint, and the assertion has to make the two wells DISAGREE.
    // P2's strip was one row of equal columns, so measuring the first well and spending it on all
    // six was exactly right; in the matrix a day holding one window spans the full row on a phone,
    // which is twice the width of a paired card in the same grid — painting it at a sibling's width
    // draws it at half scale inside its own box.
    //
    // A `withMeasuredThumbs`-style stub on `Element.prototype` gives every well the same number, so
    // reverting to `const cardWidth = width` would survive it. This stubs PER WELL: the first
    // (which the hook's gate measures) answers 160 and the second answers 80.
    await withWellWidths([160, 80], async () => {
      await renderStrip({ cards: TWO });
    });

    const [, w0, h0, , , opts0] = drawGeo.mock.calls[0];
    const [, w1, h1, , , opts1] = drawGeo.mock.calls[1];
    expect(w0).toBe(160);
    expect(w1).toBe(80);
    // ONE aspect for the whole matrix — the frame is the padded box around the framed spots and the
    // cards must stay comparable — applied to each card's own width.
    const aspectNow = thumbAspect(bbox([spot()]));
    expect(h0).toBe(Math.round(160 * aspectNow));
    expect(h1).toBe(Math.round(80 * aspectNow));
    // The blur radius follows the card too, or a narrow card is drawn with a wide card's smear.
    expect(opts0.radius).toBe(Math.max(10, 160 * 0.155));
    expect(opts1.radius).toBe(Math.max(10, 80 * 0.155));
    expect(opts0.fit).toEqual(bbox([spot()]));
  });

  it('falls back to the gate\'s own measurement for a well that measures zero', async () => {
    // The degrade the per-card measurement needs: a card whose well answers 0 must still be painted
    // at SOME size, because a zero-width paint is a silent no-op — a blank canvas with nothing in
    // the console — where a slightly wrong size is a visible picture. The gate has already proved
    // the document is laid out, so its width is the honest fallback.
    //
    await withWellWidths([160, 0], async () => {
      await renderStrip({ cards: TWO });
    });

    expect(drawGeo).toHaveBeenCalledTimes(2);
    expect(drawGeo.mock.calls[1][1]).toBe(160);
    expect(drawGeo.mock.calls[1][2]).toBeGreaterThan(0);
  });

  it('hands a window with nothing scored an empty set rather than another window\'s', async () => {
    // The honest coverage case: a window every location is unscored in contributes no points, and
    // the kernel\'s own clamp then leaves the canvas transparent. The SECOND card is what makes
    // this discriminating — with only an empty Map there is no neighbouring set to fall back to, so
    // the failure the name describes is unreachable and only the `|| []` default is pinned.
    const second = pointsFor('Whitby Abbey');
    await withMeasuredThumbs(160, async () => {
      await renderStrip({
        cards: TWO,
        pointSets: new Map([['2026-08-05:SUNRISE', second]]),
      });
    });

    expect(drawGeo.mock.calls[0][3]).toEqual([]);
    expect(drawGeo.mock.calls[1][3]).toBe(second);
  });

  it('declines a canvas whose 2d context is null, rather than throwing inside an effect', async () => {
    // P0 left this guard to whoever mounts a canvas — `field`/`fit` DEREFERENCE the context — and a
    // real browser returns null under memory pressure. Unguarded, the TypeError escapes an effect
    // and takes the whole Plan pane to the error boundary: six thumbnails costing the reader every
    // window row below them.
    HTMLCanvasElement.prototype.getContext = () => null;
    await withMeasuredThumbs(160, async () => {
      await renderStrip({ cards: TWO });
    });

    expect(drawGeo).not.toHaveBeenCalled();
    expect(screen.queryAllByTestId('wf-heat-canvas')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Open Tonight Sunset on the map, 21:11, Worth it, no locations within 45 min, best, nothing in reach' }))
      .toBeInTheDocument();
  });

  it('declines a cell one pixel under the floor and paints one pixel over it', async () => {
    // `MIN_THUMB_PX` is 26 and guards WIDTH, while `drawGeo` gates on both dimensions at 20 — the
    // extra pixels are the height (`width × frameAspect`, aspect floored at 0.78). Both sides of the
    // boundary, so an off-by-one is not free.
    //
    // ⚠️ The pair MOVED with the v3 aspect clamp: at 0.85 the floor was 25, and 25 × 0.78 = 19.5
    // fails `drawGeo`'s height gate, so the constant had to become 26. If this test is ever seen to
    // fail after an aspect change, the constant is what is wrong, not the test.
    await withMeasuredThumbs(26, async () => { await renderStrip(); });
    expect(drawGeo).not.toHaveBeenCalled();

    // ⚠️ UNMOUNTED before the second render, and this is the whole reason the assertion below can
    // count. The 25px strip did not paint — it left a rAF retry pending, and the retry is right to
    // keep going, because a canvas that was too small and becomes big enough SHOULD paint. Leaving
    // it mounted while the stub answers 26 lets that retry succeed against the same module-level
    // `drawGeo` mock the second strip is being counted through, so the count is 2. It reproduced
    // only under full-suite parallel load, where a frame has time to fire between the two renders —
    // the exact shape this repo has recorded before ("a green isolated run does not exonerate it").
    cleanup();
    drawGeo.mockClear();
    await withMeasuredThumbs(27, async () => { await renderStrip(); });
    expect(drawGeo).toHaveBeenCalledTimes(1);
  });

  it('hazes a low-confidence window more than a high-confidence one', async () => {
    // D3: one scalar for the haze and the badge decay, so the picture cannot look more certain than
    // the word beside it. Asserted as an ORDERING rather than against two literals, so it keeps
    // holding if `CONFIDENCE_TREATMENT`\'s numbers are retuned.
    await withMeasuredThumbs(160, async () => {
      await renderStrip({ cards: [stripCard({ confidence: 'high' })] });
    });
    const high = drawGeo.mock.calls[0][5].conf;
    drawGeo.mockClear();

    await withMeasuredThumbs(160, async () => {
      await renderStrip({ cards: [stripCard({ confidence: 'low' })] });
    });
    const low = drawGeo.mock.calls[0][5].conf;

    expect(high).toBeGreaterThan(low);
    expect(low).toBeGreaterThan(0);
  });

  it('declines to paint a canvas too small to measure, rather than throwing', async () => {
    // §5.6: `drawGeo` declines below 20px because a zero measure throws on `cv.width`, and the
    // arm\'s panes mount `display: none`. jsdom reports 0 for everything, which is exactly that
    // state — so the strip must retry rather than paint, and the words must be on screen either way.
    await renderStrip();

    expect(drawGeo).not.toHaveBeenCalled();
    expect(screen.getByTestId('wf-heat-verdict')).toHaveTextContent('Worth it');
  });
});

describe('WindowFirstHeatStrip — the geometry lifecycle', () => {
  it('waits for the topology rather than spending the measurement budget on it', async () => {
    // P0's note, and the reason `land()` is exported at all: `drawGeo` returns null for THREE
    // different reasons, and "the geometry has not loaded yet" must not be confused with "the box is
    // too small". A retry budget sized for a layout tick can expire before a lazy chunk arrives,
    // leaving blank thumbnails with no further trigger — so the wait is `load()`'s promise, and the
    // paint re-runs when it lands. With `land()` null the first pass must draw nothing, and the
    // resolve must then draw.
    // Twice, because two effects read it before the promise settles: the mount effect (to decide
    // whether the nonce is worth moving) and then the paint effect. Both must see "not loaded".
    land.mockReturnValueOnce(null).mockReturnValueOnce(null);
    await withMeasuredThumbs(160, async () => {
      await renderStrip();
    });

    // Exactly once: nothing painted while the geometry was absent, and the resolve triggered the
    // one paint. Two would mean the first pass drew a coastline it did not have.
    expect(drawGeo).toHaveBeenCalledTimes(1);
  });

  it('does not repaint when the geometry was ALREADY loaded on mount', async () => {
    // The `alreadyLoaded` guard. `load()` resolves immediately in that case, so an unconditional
    // nonce bump would redraw all six canvases a second time on every mount after the first.
    await withMeasuredThumbs(160, async () => {
      await renderStrip();
    });

    expect(drawGeo).toHaveBeenCalledTimes(1);
  });
});

describe('WindowFirstHeatStrip — when the geometry cannot be fetched', () => {
  it('drops the canvases and keeps every word', async () => {
    // `load()` rejects rather than latching failure (P0), and its own docs warn that an unhandled
    // rejection shows as a permanent loading state with no visible cause. Six black boxes would be
    // worse than none: an empty frame claims a map with nothing on it, which is a different and
    // false statement from "the picture is unavailable".
    load.mockRejectedValueOnce(new Error('chunk fetch failed'));
    await renderStrip();

    expect(screen.queryAllByTestId('wf-heat-canvas')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Open Tonight Sunset on the map, 21:11, Worth it, no locations within 45 min, best, nothing in reach' }))
      .toBeInTheDocument();
    expect(screen.getByTestId('wf-heat-foot')).toHaveTextContent('poor → worth it');
    // The thumbnail geography overlay is a child of the well this gate removes wholesale — the
    // FIRST of the two absence mechanisms field-geography plan §2.7 asks for (the second, `drawGeo`
    // declining with the well still mounted, is its own test below).
    expect(screen.queryByTestId('wf-heat-labels')).not.toBeInTheDocument();
  });
});

describe('thumbAspect — the frame clamps, which are this component\'s and not the kernel\'s', () => {
  // `aspect()` has no clamps of its own (§7.1), so these boundaries belong here. The v3 band is
  // 0.78–1.0, tightened from P2's 0.85–1.22: the matrix stacks two rows of cards, so every pixel of
  // thumbnail height is paid for twice down a column, and a card's picture is never taller than it
  // is wide.
  it('passes a frame already inside the band through UNCHANGED', () => {
    // Equality with the kernel's own answer, not membership of the band: `expect(x).toBeGreaterThan
    // (0.78)` passes for `return 1`, for `aspect(f) * 1.05`, and for anything else that happens to
    // land between the clamps — which is the whole interval this function is supposed to be the
    // identity on.
    const inside = bbox([{ lat: 54.0, lng: -2.0 }, { lat: 55.0, lng: -0.2 }]);
    expect(thumbAspect(inside)).toBe(aspect(inside));
    expect(aspect(inside)).toBeGreaterThan(THUMB_ASPECT_MIN);
    expect(aspect(inside)).toBeLessThan(THUMB_ASPECT_MAX);
  });

  it('⚠️ clamps the app\'s CURRENT coverage, which P2\'s wider band passed through', () => {
    // Worth knowing rather than discovering in a browser: the default `BBOX` measures 1.0118, so at
    // production coverage every card's picture is square — the ceiling is not a theoretical edge, it
    // is the shipped state. If a coverage change ever brings this back inside the band the cards get
    // slightly taller, which is the intended behaviour and not a regression.
    expect(aspect(BBOX)).toBeGreaterThan(THUMB_ASPECT_MAX);
    expect(thumbAspect(BBOX)).toBe(THUMB_ASPECT_MAX);
  });

  it('clamps a very wide frame up to the floor', () => {
    const wide = bbox([{ lat: 54.0, lng: -6.0 }, { lat: 54.1, lng: 1.0 }]);
    expect(thumbAspect(wide)).toBe(THUMB_ASPECT_MIN);
  });

  it('clamps a very tall frame down to the ceiling', () => {
    const tall = bbox([{ lat: 50.0, lng: -1.6 }, { lat: 58.0, lng: -1.5 }]);
    expect(thumbAspect(tall)).toBe(THUMB_ASPECT_MAX);
  });
});

/**
 * The thumbnail's home marker and area names (field-geography plan §2).
 *
 * <h2>What this block can and cannot prove</h2>
 *
 * <p>The default {@code drawGeo} mock returns null, which is exactly the "declines" case §2.7
 * asks for and is what every OTHER describe block in this file renders under — none of them gets a
 * home marker or an area label, which is itself evidence the new overlay does not leak into
 * unrelated tests. Every case below that needs geometry sets its own projection with
 * {@code mockImplementation} and reverts it in this block's own {@code afterEach}, because
 * {@code vi.clearAllMocks()} in the file-level {@code afterEach} clears CALLS, not an
 * implementation set by {@code mockImplementation} — a stub left in place would leak into whichever
 * test in this file happens to run next (§2.7's stub-leakage finding).
 *
 * <p>The projection used throughout is the IDENTITY function, not the file's usual ×10 stub: under
 * ×10 a real UK coordinate (lat ~55, lng ~−1.7) projects to (−17, 556), outside any plausible
 * frame, so every anchor would edge-reject. With the identity a fixture's `lng`/`lat` values ARE
 * the anchor's pixel coordinates, which is the synthetic-coordinate route §2.7 calls for.
 */
describe('WindowFirstHeatStrip — thumbnail geography (field-geography plan §2)', () => {
  const HOME = { lat: 100, lon: 50 };
  const IDENTITY_PROJ = ([lng, lat]) => [lng, lat];

  afterEach(() => {
    drawGeo.mockImplementation(() => null);
  });

  /** One catalogue spot at a chosen PIXEL anchor (under the identity projection above). */
  function geoSpot(regionName, x, y) {
    return {
      id: regionName, name: regionName, lat: y, lng: x, regionName, rid: regionName,
      skySubject: true, bortleClass: 3, scores: [4],
    };
  }

  /** A uniform measured size for every label candidate in the test. */
  async function withLabelBox(width, height, run) {
    const w = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    const h = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => width });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => height });
    try {
      return await run();
    } finally {
      if (w) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', w);
      else delete HTMLElement.prototype.offsetWidth;
      if (h) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', h);
      else delete HTMLElement.prototype.offsetHeight;
    }
  }

  it('renders the home marker at the projected point when origin is home and homeCoords is set', async () => {
    await withMeasuredThumbs(300, () => withLabelBox(40, 20, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ homeCoords: HOME, spots: [geoSpot('Solo Region', 250, 50)] });
    }));

    // anchor (50, 100), box (40, 20): x = 50 - 20 = 30, y = 100 - 10 + 0 = 90.
    expect(screen.getByTestId('wf-heat-home')).toHaveStyle({ left: '30px', top: '90px' });
  });

  it('draws no home marker under an away origin, even with homeCoords set', async () => {
    await withMeasuredThumbs(300, () => withLabelBox(40, 20, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({
        homeCoords: HOME,
        origin: { name: 'Solo Region', baseName: 'Keswick' },
        spots: [geoSpot('Solo Region', 250, 50)],
      });
    }));

    expect(screen.queryByTestId('wf-heat-home')).not.toBeInTheDocument();
  });

  it('draws no home marker with no saved postcode', async () => {
    await withMeasuredThumbs(300, () => withLabelBox(40, 20, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ homeCoords: null, spots: [geoSpot('Solo Region', 250, 50)] });
    }));

    expect(screen.queryByTestId('wf-heat-home')).not.toBeInTheDocument();
  });

  it('⚠️ home wins its space: a coincident region label is nudged clear rather than home yielding', async () => {
    // Both boxes the same size at the SAME anchor, so the first rung that clears them pins the
    // placement ORDER (§2.5: home first). Home takes dy=0 outright; the region is rejected at
    // dy=0/-13/13 (all overlap home's box) and clears at dy=-24.
    await withMeasuredThumbs(300, () => withLabelBox(40, 20, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({
        homeCoords: HOME,
        spots: [geoSpot('Coincident Region', HOME.lon, HOME.lat)],
      });
    }));

    expect(screen.getByTestId('wf-heat-home')).toHaveStyle({ left: '30px', top: '90px' });
    expect(screen.getByTestId('wf-heat-area')).toHaveStyle({ left: '30px', top: '66px' });
  });

  it.each([
    [214, 'LAKES'],
    [215, 'LAKE DISTRICT'],
  ])('picks the tiny table under 215px and the full table AT 215px (drawn width %ipx)', async (width, expected) => {
    await withMeasuredThumbs(width, () => withLabelBox(50, 12, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ spots: [geoSpot('Lake District', 100, 100)] });
    }));

    const label = screen.getByTestId('wf-heat-area');
    expect(label).toHaveTextContent(expected);
    expect(label).toHaveAttribute('data-region', 'Lake District');
  });

  it('falls back to the uppercased name for an unmapped region on the FULL table', async () => {
    await withMeasuredThumbs(300, () => withLabelBox(80, 12, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ spots: [geoSpot('South Downs', 100, 100)] });
    }));

    expect(screen.getByTestId('wf-heat-area')).toHaveTextContent('SOUTH DOWNS');
  });

  it('derives a short abbreviation for an unmapped region on the TINY table — never the full-name fallback', async () => {
    // §2.4: a full-name-uppercase fallback at under 215px would fail placement outright and the
    // region would silently lose its label, so the tiny fallback drops the leading directional and
    // keeps the next word instead.
    await withMeasuredThumbs(150, () => withLabelBox(40, 12, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ spots: [geoSpot('South Downs', 100, 100)] });
    }));

    expect(screen.getByTestId('wf-heat-area')).toHaveTextContent('DOWNS');
  });

  /**
   * The region names production actually serves, with the curated label each one is supposed to
   * reach. ⚠️ Every one of them missed BOTH tables — which were authored without the articles and
   * conjuncts — and the tiny fallback's "keep the first word" rule then rendered `The Lake
   * District` and `The Yorkshire Dales` as the single word `THE` on every phone-width card, and
   * `North York Moors & Coast` as `YORK`.
   *
   * <p>ONE list drives both the tiny and the full case below, so the two can never end up
   * describing different rosters. It is deliberately the served spelling and not the table's own
   * keys: a fixture written in the key form is what let this ship, since `Lake District` hits the
   * table on any implementation and proves only that object lookup works.
   */
  const SERVED_REGIONS = [
    ['The Lake District', 'LAKES'],
    ['The Yorkshire Dales', 'DALES'],
    ['North York Moors & Coast', 'N Y MOORS'],
    ['Northumberland & Tyneside', 'NORTHUMB.'],
  ];

  it.each(SERVED_REGIONS)('⚠️ reaches the curated TINY name for %s as served', async (served, tiny) => {
    await withMeasuredThumbs(150, () => withLabelBox(40, 12, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ spots: [geoSpot(served, 100, 100)] });
    }));

    const label = screen.getByTestId('wf-heat-area');
    // The WHOLE text, not `toHaveTextContent`'s substring: the curation is the point, and a
    // substring assertion for `DALES` passes just as happily on the uncurated `YORKSHIRE DALES`.
    expect(label.textContent).toBe(tiny);
    expect(label).toHaveAttribute('data-region', served);
  });

  it.each(SERVED_REGIONS)('⚠️ leaves %s WHOLE at full width, agreeing with the Map tab', async (served) => {
    // The reduction is a TINY-table key only. Every AREA_FULL value is its own key uppercased, so
    // routing the plain form through the full table could only ever TRUNCATE — the first cut of
    // this fix did exactly that, retitling `Northumberland & Tyneside` as `NORTHUMBERLAND` on
    // full-width cards: half the name gone where there was room, and a fresh disagreement with
    // `MapLabels.jsx`, which renders `rid` verbatim. Asserted for all four served names because
    // the two article-led ones pass on any implementation and would hide the conjunct regression.
    await withMeasuredThumbs(300, () => withLabelBox(80, 12, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ spots: [geoSpot(served, 100, 100)] });
    }));

    expect(screen.getByTestId('wf-heat-area').textContent).toBe(served.toUpperCase());
  });

  it('⚠️ loops the directional drop instead of stepping once — North West Highlands keeps HIGHLANDS', async () => {
    // The rule dropped exactly one leading word, so a second directional survived as the label:
    // this read `WEST`, which names no region at all.
    await withMeasuredThumbs(150, () => withLabelBox(40, 12, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ spots: [geoSpot('North West Highlands', 100, 100)] });
    }));

    expect(screen.getByTestId('wf-heat-area').textContent).toBe('HIGHLANDS');
  });

  it('drops a leading article from an UNMAPPED tiny name too, rather than rendering the article', async () => {
    // The table is non-authoritative by design, so the fallback has to survive the same shape of
    // name the lookup now normalises — otherwise the next region added reintroduces `THE`.
    await withMeasuredThumbs(150, () => withLabelBox(40, 12, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ spots: [geoSpot('The Cheviots', 100, 100)] });
    }));

    expect(screen.getByTestId('wf-heat-area').textContent).toBe('CHEVIOTS');
  });

  it('leaves the FULL fallback uppercasing the served name unchanged, article and all', async () => {
    // The asymmetry is deliberate (§2.4): at full width a long name is legible, so nothing is
    // dropped, and only the tiny set abbreviates. Pinned so a later tidy-up cannot quietly align
    // the two and start editing names on the surface that has room for them.
    await withMeasuredThumbs(300, () => withLabelBox(80, 12, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ spots: [geoSpot('The Cheviots', 100, 100)] });
    }));

    expect(screen.getByTestId('wf-heat-area').textContent).toBe('THE CHEVIOTS');
  });

  it('never derives an EMPTY tiny label — ` & Coast` degrades to `&`, not to nothing', async () => {
    // ` & Coast` — a leading-whitespace conjunct — matched CONJUNCT from index 0 while the trim
    // came after the replace, reducing the whole name to ''. An empty label is not a short one:
    // the placement pass skips a zero-measured candidate, so the region would lose its name
    // entirely — the §2.4 outcome the tiny fallback exists to prevent, arriving through the
    // fallback itself.
    //
    // ⚠️ Asserts the VALUE, not `not.toBe('')`. A bare `&` is no more a label than the empty
    // string is, so the weaker form passed while the stated purpose failed; pinning `&` as the
    // accepted degenerate result means the next `plainName` edit cannot move it silently. (What
    // this test does NOT prove is the placer's own drop: `withLabelBox` stubs a constant
    // offsetWidth/Height on the prototype, so the `w > 0 && h > 0` gate never sees a zero
    // whatever the text says. The string is the whole claim here.)
    await withMeasuredThumbs(150, () => withLabelBox(40, 12, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ spots: [geoSpot(' & Coast', 100, 100)] });
    }));

    expect(screen.getByTestId('wf-heat-area').textContent).toBe('&');
  });

  it.each([['North'], ['The']])('keeps its single word for a region named only of droppable noise (%s)', async (name) => {
    // Both drops carry the same `words.length > 1` floor, and both need it: without one, a region
    // named for nothing but its own droppable word labels itself with the empty string, which
    // places a zero-width box and reads as a missing label. Only the directional floor was pinned
    // — removing the ARTICLE floor left the whole suite green.
    await withMeasuredThumbs(150, () => withLabelBox(40, 12, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ spots: [geoSpot(name, 100, 100)] });
    }));

    expect(screen.getByTestId('wf-heat-area').textContent).toBe(name.toUpperCase());
  });

  it('takes the fallback for a region whose name collides with Object.prototype', async () => {
    // Region names are admin-authored free text. An unguarded `table[name]` returns the `Object`
    // CONSTRUCTOR here — a function, which React refuses as a child, so the whole matrix drops
    // into PlanErrorBoundary. `__proto__` reaches the same crash by the same route. The
    // Object.hasOwn guard shipped with no test at all: removing it left the suite green.
    await withMeasuredThumbs(300, () => withLabelBox(80, 12, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ spots: [geoSpot('constructor', 100, 100)] });
    }));

    expect(screen.getByTestId('wf-heat-area').textContent).toBe('CONSTRUCTOR');
  });

  it('⚠️ warns for an unmapped region and is SILENT for every name production serves', async () => {
    // The negative is the entire point of the lookup change, and nothing pinned it: the warn block
    // could be deleted outright with the suite still green. Its message and its reach were both
    // rewritten in the same change, so the claim "it no longer fires for production" needs an
    // assertion rather than prose.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      for (const [served] of SERVED_REGIONS) {
        await withMeasuredThumbs(150, () => withLabelBox(40, 12, async () => {
          drawGeo.mockImplementation(() => IDENTITY_PROJ);
          await renderStrip({ spots: [geoSpot(served, 100, 100)] });
        }));
      }
      expect(warn).not.toHaveBeenCalled();

      await withMeasuredThumbs(150, () => withLabelBox(40, 12, async () => {
        drawGeo.mockImplementation(() => IDENTITY_PROJ);
        await renderStrip({ spots: [geoSpot('South Downs', 100, 100)] });
      }));
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  /**
   * Degrades the fix knowingly does not reach (§5 decision 12). Each is pinned so a later
   * refactor cannot move it silently, and so an accepted residual stays distinguishable from an
   * unnoticed one.
   */
  it.each([
    ['The Scottish Borders', 'SCOTTISH', 'the seeded region the reduction does not reach: `Scottish Borders` is not the `Borders` key'],
    ['N. York Moors & Coast', 'N.', 'no minimum-length floor: an abbreviated head survives as two characters'],
    ['the lake district', 'LAKE', 'the table match is byte-exact, so a lower-cased name misses the LAKES curation'],
  ])('records an accepted degrade — %s stays %s', async (served, expected) => {
    await withMeasuredThumbs(150, () => withLabelBox(40, 12, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ spots: [geoSpot(served, 100, 100)] });
    }));

    expect(screen.getByTestId('wf-heat-area').textContent).toBe(expected);
  });

  it('marks data-hot="true" on exactly the card\'s hotRegionName label', async () => {
    await withMeasuredThumbs(300, () => withLabelBox(30, 12, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({
        cards: [stripCard({ hotRegionName: 'Region A' })],
        spots: [geoSpot('Region A', 60, 60), geoSpot('Region B', 220, 200)],
      });
    }));

    const labels = screen.getAllByTestId('wf-heat-area');
    expect(labels.find((n) => n.dataset.region === 'Region A')).toHaveAttribute('data-hot', 'true');
    expect(labels.find((n) => n.dataset.region === 'Region B')).not.toHaveAttribute('data-hot');
  });

  it('marks nothing hot when hotRegionName is null', async () => {
    await withMeasuredThumbs(300, () => withLabelBox(30, 12, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({
        cards: [stripCard({ hotRegionName: null })],
        spots: [geoSpot('Region A', 60, 60), geoSpot('Region B', 220, 200)],
      });
    }));

    for (const label of screen.getAllByTestId('wf-heat-area')) {
      expect(label).not.toHaveAttribute('data-hot');
    }
  });

  it('drops the second of two coincident region labels at a stubbed height of 35px', async () => {
    // The arithmetic: two boxes at one anchor overlap on every rung in [0,±13,±24,±36] whenever the
    // stubbed height + the 2px vertical pad exceeds the largest rung (36) — true at 35 (37 > 36),
    // false at 14 (16 < 24, the nudge test below). Both are correct outcomes at different
    // geometries; this pins the drop.
    await withMeasuredThumbs(300, () => withLabelBox(40, 35, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ spots: [geoSpot('Region A', 150, 150), geoSpot('Region B', 150, 150)] });
    }));

    const labels = screen.getAllByTestId('wf-heat-area');
    expect(labels).toHaveLength(1);
    expect(labels[0]).toHaveAttribute('data-region', 'Region A');
  });

  it('nudges rather than drops the second of two coincident labels at a stubbed height of 14px', async () => {
    await withMeasuredThumbs(300, () => withLabelBox(40, 14, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ spots: [geoSpot('Region A', 150, 150), geoSpot('Region B', 150, 150)] });
    }));

    const labels = screen.getAllByTestId('wf-heat-area');
    expect(labels).toHaveLength(2);
    // anchor y=150, h=14 → h/2=7; first clear rung is -24: 150 - 7 - 24 = 119.
    expect(labels.find((n) => n.dataset.region === 'Region B')).toHaveStyle({ top: '119px' });
  });

  it('drawGeo declining leaves the well mounted with an empty overlay (mechanism 2 of 2 — mechanism 1, `load()` rejecting, is pinned above in "when the geometry cannot be fetched")', async () => {
    // The default mock (`drawGeo: vi.fn(() => null)`) applies unless a test sets its own, so this
    // needs no `mockImplementation` of its own.
    await withMeasuredThumbs(300, async () => {
      await renderStrip({ homeCoords: HOME, spots: [geoSpot('Solo Region', 250, 50)] });
    });

    expect(screen.getByTestId('wf-heat-well')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-heat-home')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wf-heat-area')).not.toBeInTheDocument();
  });

  it('re-places on change: an origin flip clears the home marker the next paint draws', async () => {
    let rerender;
    await withMeasuredThumbs(300, () => withLabelBox(40, 20, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      const cards = [stripCard()];
      const points = scoredWindows(cards);
      await act(async () => {
        ({ rerender } = render(
          <WindowFirstHeatStrip
            spots={[geoSpot('Solo Region', 250, 50)]}
            todayStr={TODAY}
            onOpenWindow={vi.fn()}
            cards={cards}
            pointSets={points}
            homeCoords={HOME}
          />,
        ));
      });
      expect(screen.getByTestId('wf-heat-home')).toBeInTheDocument();

      await act(async () => {
        rerender(
          <WindowFirstHeatStrip
            spots={[geoSpot('Solo Region', 250, 50)]}
            todayStr={TODAY}
            onOpenWindow={vi.fn()}
            cards={cards}
            pointSets={points}
            homeCoords={HOME}
            origin={{ name: 'Solo Region', baseName: 'Keswick' }}
          />,
        );
      });
    }));

    expect(screen.queryByTestId('wf-heat-home')).not.toBeInTheDocument();
  });

  it('the overlay is aria-hidden', async () => {
    await withMeasuredThumbs(300, () => withLabelBox(40, 20, async () => {
      drawGeo.mockImplementation(() => IDENTITY_PROJ);
      await renderStrip({ homeCoords: HOME, spots: [geoSpot('Solo Region', 250, 50)] });
    }));

    expect(screen.getByTestId('wf-heat-labels')).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('the stylesheet half, which jsdom cannot evaluate (matrix-axis plan §5.4)', () => {
  /**
   * Read as text — same house pattern as `WindowFirstShellSticky.test.jsx`'s stylesheet half.
   * Every claim here is scoped to the BLOCK it belongs to rather than grepped across the whole
   * file, because the member/non-member trap is real: a token declared in the plain `@theme`
   * block (which Tailwind prunes when nothing references it — plan D14) would still satisfy a
   * whole-file `toContain`, and a `letter-spacing`/`padding` pair correct on desktop but pasted
   * outside the 639px media block would break every card at that width while still passing a
   * grep. Brace-depth matching — the technique `mapChipFlipCascade.test.jsx` uses — is what makes
   * "scoped to the block" true rather than aspirational.
   */
  const readCss = () => readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

  /** Index of the `}` that closes the block whose `{` is at `openBrace`. */
  function matchingClose(css, openBrace) {
    let depth = 0;
    for (let i = openBrace; i < css.length; i += 1) {
      if (css[i] === '{') depth += 1;
      else if (css[i] === '}') {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
    return -1;
  }

  /** The full text (opener through matching closer) of the block whose header is `header`. */
  function blockNamed(header) {
    const css = readCss();
    const at = css.indexOf(header);
    expect(at, `${header} must exist`).toBeGreaterThan(-1);
    const openBrace = css.indexOf('{', at);
    const close = matchingClose(css, openBrace);
    expect(close, `${header} block must close`).toBeGreaterThan(-1);
    return css.slice(at, close + 1);
  }

  /** A flat (no nested `{`) rule block — the `WindowFirstShellSticky.test.jsx` `block()` shape. */
  function flatRule(selector) {
    const css = readCss();
    const at = css.indexOf(`\n${selector} {`);
    expect(at, `${selector} must exist`).toBeGreaterThan(-1);
    return css.slice(at, css.indexOf('\n}', at));
  }

  /**
   * The specific 639px media block that holds the phone transpose — there are several
   * `@media (max-width: 639px)` blocks in the file, so the header text alone does not pick one
   * out; anchoring on the block's own comment (unique in the file) and walking backward to its
   * enclosing `@media` keeps this pinned to the right block even if another 639px block is added
   * above it later.
   */
  function phoneTransposeBlock() {
    const css = readCss();
    const marker = css.indexOf('The phone transpose (plan-matrix §6 M1 task 5)');
    expect(marker, 'the phone transpose block must exist').toBeGreaterThan(-1);
    const at = css.lastIndexOf('@media (max-width: 639px)', marker);
    expect(at, 'its enclosing @media (max-width: 639px) must exist').toBeGreaterThan(-1);
    const openBrace = css.indexOf('{', at);
    const close = matchingClose(css, openBrace);
    return css.slice(at, close + 1);
  }

  it('declares the two matrix-axis tokens inside @theme static, not the pruned plain block', () => {
    const themeStatic = blockNamed('@theme static');
    expect(themeStatic).toContain('--color-plex-dawn: #8FA8C4;');
    expect(themeStatic).toContain('--color-plex-coral-bright: #EE8064;');
    // The failure this guards: passing on a whole-file grep while the declaration actually sits in
    // the plain @theme block above, where Tailwind prunes an unreferenced token to nothing.
    const plainTheme = readCss().slice(readCss().indexOf('@theme {'), readCss().indexOf('@theme static'));
    expect(plainTheme).not.toContain('--color-plex-dawn');
    expect(plainTheme).not.toContain('--color-plex-coral-bright');
  });

  it('gives the chip its padding and rounded corners', () => {
    const base = flatRule('.wf-hc-sun');
    expect(base).toContain('padding: 3px 6px');
    expect(base).toContain('border-radius: 4px');
  });

  it('keeps the region mean on ONE line and never lets it shrink: the verdict word gives way instead (H1)', () => {
    // The value column is ~88px at 320px; "Worth it" + "3.5★" fit with 7px to spare. If the figure
    // could wrap or shrink, a long future verdict word would break every row beneath it out of
    // alignment across the card grid — so the word (`.wf-hc-vd`, which ellipsises) takes the loss.
    const rule = flatRule('.wf-hc-mean');
    expect(rule).toContain('white-space: nowrap;');
    expect(rule).toContain('flex: none;');
  });

  it('has NO rule that lets the verdict row wrap — for any verdict — so Spread and Best never move (U2, review F2)', () => {
    // The first cut wrapped the mean under the full word and the review measured +11.5px on the row:
    // that card's Spread and Best rows then sat lower than its neighbours'. The fix is the short
    // form, and the guard is the ABSENCE of a wrap rule (jsdom measures nothing, so the geometry is
    // pinned the only way it can be: the base row is `nowrap` and no selector on `.wf-hc-pv` says
    // otherwise).
    const css = readCss().replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/\.wf-hc-pv\[data-verdict/);
    const wrappingPvRules = [...css.matchAll(/\n(\.wf-hc-pv[^{]*)\{([^}]*)\}/g)]
      .filter(([, , body]) => /flex-wrap:\s*wrap/.test(body))
      .map(([, selector]) => selector.trim());
    expect(wrappingPvRules).toEqual([]);
    expect(flatRule('.wf-hc-pv')).toContain('flex-wrap: nowrap;');
    // The mean stays flex: none / nowrap, so it never wraps or shrinks; the WORD ellipsises instead.
    expect(flatRule('.wf-hc-mean')).toContain('white-space: nowrap;');
    expect(flatRule('.wf-hc-mean')).toContain('flex: none;');
    expect(flatRule('.wf-hc-vd')).toContain('text-overflow: ellipsis;');
  });

  it('gives the verdict word an explicit neutral UNRATED arm, never a verdict hue', () => {
    const css = readCss();
    expect(css).toMatch(/\.wf-hc-vd\[data-verdict="UNRATED"\] \{ color: var\(--color-plex-text-secondary\); \}/);
    // Its own selector, not a shared list with AWAITING or the base.
    expect(css).not.toMatch(/\.wf-hc-vd\[data-verdict="UNRATED"\],/);
    expect(css).not.toMatch(/,\s*\.wf-hc-vd\[data-verdict="UNRATED"\]/);
    expect(css).toMatch(/\.wf-win-panel-verdict\[data-tier="UNRATED"\] \{ color: rgba\(242, 231, 211, 0\.52\); \}/);
    expect(css).toMatch(/\.wf-win-panel-word\[data-tier="UNRATED"\] \{ color: rgba\(242, 231, 211, 0\.52\); \}/);
    // And it never took go/maybe/poor ink.
    expect(css).not.toMatch(/\[data-(?:verdict|tier)="UNRATED"\][^{]*\{[^}]*(?:badge-go|badge-maybe|badge-poor)/);
  });

  describe('the spread histogram\'s minimum-sample CSS (A27, amended after adversarial review)', () => {
    it('hatches the unrated bar at -45deg — matching the map\'s canvas hatch, NOT the mirrored 45deg', () => {
      // Confirmed 2026-09-29 by rendering both directly: the map's own hatch (heatField.js's
      // `moveTo(x, h)` → `lineTo(x + h, 0)`, canvas y=0 at the top) draws bottom-left to top-right
      // ("/"), and CSS `repeating-linear-gradient(45deg, …)` draws the MIRROR image, top-left to
      // bottom-right ("\"). `-45deg` is the form that matches.
      const rule = flatRule('.wf-hc-hist .wf-hc-hist-unrated');
      expect(rule).toContain('repeating-linear-gradient(');
      expect(rule).toContain('-45deg');
      expect(rule).not.toMatch(/[^-]45deg/);
    });

    it('gives every bar the spec\'s 7px, and the unrated COLUMN — not its bar — the wider gap than the 2px between bands', () => {
      // S2 put each bar in a fixed-width column. The 4px margin used to sit on the hatched `<i>`;
      // inside `width: var(--cw)` it would be spent in the column and the next column would stay the
      // ordinary 2px away, losing the one spacing cue that marks the remainder as a different KIND
      // of bar (A27 Part 2). So the bar's width is the SHARED rule's, the hatch rule sets neither
      // width nor margin, and the column carries the margin.
      expect(flatRule('.wf-hc-hist i')).toContain('width: 7px;');
      const hatch = flatRule('.wf-hc-hist .wf-hc-hist-unrated');
      expect(hatch).not.toMatch(/(^|[\s;{])width:/);
      expect(hatch).not.toMatch(/\bmargin/);
      expect(flatRule('.wf-hc-hist .wf-hc-hb-unrated')).toContain('margin-right: 4px;');
    });

    it('never gives the unrated bar a ramp colour — the hatch ink only', () => {
      const rule = flatRule('.wf-hc-hist .wf-hc-hist-unrated');
      expect(rule).toContain('rgba(242, 231, 211,');
      expect(rule).not.toMatch(/var\(--color-heat-\d\)/);
    });

    it('never wraps the insufficient-sample note, and sets it a size down from the card\'s other value text', () => {
      // A4: the row reserves one line; `.wf-hc-best`'s own `text-wrap: pretty` is a DIFFERENT slot
      // (`.wf-hc-pv2`) built to absorb a second line, and does not transfer here.
      const rule = flatRule('.wf-hc-hist-note');
      expect(rule).toContain('white-space: nowrap;');
      expect(rule).toContain('font-size: 10px;');
      expect(rule).not.toContain('text-wrap');
    });
  });

  it('tints the sunrise chip — wash, ring and ink, not just the token name', () => {
    const am = flatRule('.wf-hc-sun.am');
    expect(am).toContain('color: var(--color-plex-dawn);');
    // Mixed against the panel TOKEN, never `transparent` — a forced deviation from the plan's
    // literal D13 value (see the CSS's own comment): a translucent wash let a hovered card's
    // verdict tint bleed through and dropped contrast below 4.5:1. The full string is asserted,
    // not just the `15%` prefix, so a regression back to `transparent` — which would silently
    // reintroduce that failure — actually fails this test instead of passing on the shared prefix.
    expect(am).toContain('background: color-mix(in srgb, var(--color-plex-dawn) 15%, var(--color-plex-panel));');
    expect(am).toContain('box-shadow: inset 0 0 0 1px');
  });

  it('tints the sunset chip — wash, ring and ink, not just the token name', () => {
    const pm = flatRule('.wf-hc-sun.pm');
    expect(pm).toContain('color: var(--color-plex-coral-bright);');
    expect(pm).toContain('background: color-mix(in srgb, var(--color-plex-coral) 15%, var(--color-plex-panel));');
    expect(pm).toContain('box-shadow: inset 0 0 0 1px');
  });

  it('dims the away cell enough for the new chip to still clear 4.5:1 (matrix-axis plan D16)', () => {
    // Raised from the pre-existing 0.78 to 0.87: measured (getComputedStyle + manual ratio) at
    // 0.78 the chip's ink-on-wash backdrop cleared only 4.03:1 (am) / 3.95:1 (pm), below the
    // floor, even though the plain secondary text this rule was written for was comfortably
    // above it (4.68:1) — a full-cell `opacity` dims every string inside equally, so the weakest
    // one sets the floor for all of them. At 0.87: chip am 4.64:1, chip pm 4.57:1, secondary
    // text 5.50:1 — all clear.
    expect(flatRule('.wf-hc-away')).toContain('opacity: 0.87;');
  });

  it('compacts the chip inside the phone media block, and only there', () => {
    const phone = phoneTransposeBlock();
    expect(phone).toContain('.wf-hstrip .wf-hc-sun { letter-spacing: 0.04em; padding: 2px 4px; }');
    // Outside the media block the compaction would apply at every width and break the desktop
    // rail's spacing — the member/non-member trap this test exists to catch.
    const outsidePhoneBlock = readCss().replace(phone, '');
    expect(outsidePhoneBlock).not.toContain('letter-spacing: 0.04em; padding: 2px 4px;');
  });

  it('deletes the on-state caption recolor (matrix-axis plan D15)', () => {
    // Comments stripped first — D15's own tombstone comment names the deleted selector on purpose,
    // and a literal-text search would trip over its own explanation.
    const withoutComments = readCss().replace(/\/\*[\s\S]*?\*\//g, '');
    expect(withoutComments).not.toContain('.wf-hc.on .wf-hc-sun');
  });

  /** The tide chip and glyph's own rules (tide-plan-card-plan.md §3 C2 task 3). */
  describe('the tide chip and glyph', () => {
    it('gives the chip its own ink and a flex layout for the glyph and the two text runs', () => {
      const rule = flatRule('.wf-hc-tide');
      expect(rule).toContain('color: var(--color-badge-tide);');
      expect(rule).toContain('display: inline-flex;');
      expect(rule).toContain('align-items: center;');
      expect(rule).toContain('gap: 6px;');
    });

    it('emphasises the run\'s best chip with weight and a hairline pill on the SAME tide hue', () => {
      const rule = flatRule('.wf-hc-tide[data-best]');
      expect(rule).toContain('font-weight: 700;');
      expect(rule).toContain('border-radius: 999px;');
      expect(rule).toContain('background: rgba(111, 168, 176, 0.15);');
      expect(rule).toContain('box-shadow: inset 0 0 0 1px rgba(111, 168, 176, 0.42);');
    });

    it('⚠️ never adds a third tide tint — the spec\'s own emphasised-chip #B4DDE2 (§4 #4)', () => {
      // Emphasis is weight and a hairline pill on the existing --color-badge-tide, the arm's
      // established pattern — never a brighter hue of its own (§1 #5).
      expect(readCss().toLowerCase()).not.toContain('#b4dde2');
    });

    it('sets the "best of N" divider on the same tide rgba, normal-styled against <em>\'s italic default', () => {
      const rule = flatRule('.wf-hc-tide-best');
      expect(rule).toContain('font-style: normal;');
      expect(rule).toContain('font-weight: 600;');
      expect(rule).toContain('border-left: 1px solid rgba(111, 168, 176, 0.45);');
    });

    it('sizes the best-reach glyph smaller than its own viewBox, on the badge ink', () => {
      const rule = flatRule('.wf-hc-best-tw');
      expect(rule).toContain('width: 13px;');
      expect(rule).toContain('height: 7px;');
      expect(rule).toContain('margin-right: 5px;');
      expect(rule).toContain('vertical-align: 1px;');
      expect(rule).toContain('color: var(--color-badge-tide);');
    });

    it('⚠️ keeps the glyph inline, against Tailwind\'s own svg-is-block preflight (found by adversarial review)', () => {
      // `.wf-hc-best` is a plain `display: block` span, not a flex row (unlike `.wf-maplab-chip`,
      // which is what lets `.wf-maplab-chip-tw` skip this) — without an explicit inline display the
      // SVG drops onto its own line above the name and `vertical-align` becomes a no-op.
      expect(flatRule('.wf-hc-best-tw')).toContain('display: inline-block;');
    });
  });
});

describe('WindowFirstHeatStrip — the region mean behind the verdict word (verdict-honesty H1)', () => {
  // A region at 3.53 and one at 4.6 both wear "Worth it", the same tint and the same bloom; the
  // figure is what tells them apart. Everything here is the SERVED `BriefingRegion.meanRating`
  // arriving as `card.verdictMean` (the top region's mean, folded only when that region is verdict-
  // eligible) — nothing on the strip computes it.
  const mean = () => screen.queryByTestId('wf-heat-mean');

  it('shows the mean beside the verdict word, as a sibling inside the same value cell', async () => {
    await renderStrip({ cards: [stripCard({ verdictMean: 3.5 })] });

    expect(mean()).toHaveTextContent('3.5★');
    const verdict = screen.getByTestId('wf-heat-verdict');
    // A SIBLING, not nested: the word's own text content stays exactly the word (every other test
    // in this file reads it), and the mean is in the same `.wf-hc-pv` cell so it shares the row.
    expect(verdict).toHaveTextContent(/^Worth it$/);
    expect(mean().parentElement).toBe(verdict.parentElement);
    expect(mean()).toHaveClass('wf-hc-mean');
    expect(screen.getByTestId('wf-heat-value-grid')).toContainElement(mean());
  });

  it('always prints ONE decimal: 3.53 → "3.5★" and a whole 4 → "4.0★", never "4★"', async () => {
    // "4★" is the integer best-spot chip on the same card; the average must never be mistakable for
    // it, so the decimal is kept even when it is zero.
    await renderStrip({ cards: [stripCard({ verdictMean: 3.53 })] });
    expect(mean()).toHaveTextContent(/^3\.5★$/);

    cleanup();
    await renderStrip({ cards: [stripCard({ verdictMean: 4 })] });
    expect(mean()).toHaveTextContent(/^4\.0★$/);
  });

  it.each([null, undefined, Number.NaN])('renders NOTHING for a mean of %s — no dash, no placeholder', async (value) => {
    await renderStrip({ cards: [stripCard({ verdictMean: value })] });

    expect(mean()).toBeNull();
    // The verdict word and its cell are untouched, and nothing stand-in text crept into the cell.
    const cell = screen.getByTestId('wf-heat-verdict').parentElement;
    expect(cell).toHaveTextContent(/^Worth it$/);
    expect(screen.getByTestId('wf-heat-value-grid').textContent).not.toMatch(/★\s*$|—|–|n\/a/i);
  });

  it('renders no mean on an away cell, which has no region behind it', async () => {
    await renderStrip({
      cards: [stripCard({ away: true, verdict: null, verdictLabel: 'Not forecast', verdictMean: 3.5 })],
    });
    expect(mean()).toBeNull();
  });

  it('voices the mean in words straight after the verdict, and says nothing when there is none', async () => {
    // The value grid is aria-hidden, so the sentence is the ONLY route to the figure. "3.5 star
    // average" is words, not "3.5★" (a glyph some readers skip) and not a bare "3.5" (a time or a
    // date to a screen reader).
    await renderStrip({ cards: [stripCard({ verdictMean: 3.53 })] });
    expect(screen.getByRole('button', {
      name: 'Open Tonight Sunset on the map, 21:11, Worth it, 3.5 star average, no locations within 45 min, best, nothing in reach',
    })).toBeInTheDocument();
    expect(screen.getByTestId('wf-heat-value-grid')).toHaveAttribute('aria-hidden', 'true');

    cleanup();
    await renderStrip({ cards: [stripCard({ verdictMean: null })] });
    expect(screen.getByRole('button', { name: 'Open Tonight Sunset on the map, 21:11, Worth it, no locations within 45 min, best, nothing in reach' }))
      .toBeInTheDocument();
    expect(screen.getByTestId('wf-heat-card-button').getAttribute('aria-labelledby')).toBeTruthy();
    const nameId = screen.getByTestId('wf-heat-card-button').getAttribute('aria-labelledby');
    expect(document.getElementById(nameId).textContent).not.toMatch(/star average/);
  });
});

describe('WindowFirstHeatStrip — a blanked stand-down says the weather called it (verdict-honesty H4)', () => {
  const POOR = { verdict: 'STAND_DOWN', verdictLabel: 'Poor', verdictMean: null };
  const note = () => screen.queryByTestId('wf-heat-blanked');

  it('prints `unsettled` beside "Poor", in the mean\'s own cell, and voices it in the name', async () => {
    await renderStrip({ cards: [stripCard({ ...POOR, blankedReason: 'STOOD_DOWN' })] });

    expect(note()).toHaveTextContent(/^unsettled$/);
    expect(note()).toHaveAttribute('title', 'Too unsettled to forecast');
    const verdict = screen.getByTestId('wf-heat-verdict');
    expect(verdict).toHaveTextContent(/^Poor$/);
    expect(note().parentElement).toBe(verdict.parentElement);
    expect(note()).toHaveClass('wf-hc-mean');
    expect(screen.getByRole('button', { name: /Poor, Too unsettled to forecast/ })).toBeInTheDocument();
    expect(screen.getByTestId('wf-heat-value-grid')).toHaveAttribute('aria-hidden', 'true');
  });

  it('prints neither the note nor the clause for a stood-down card WITH slots', async () => {
    await renderStrip({ cards: [stripCard({ ...POOR, blankedReason: null })] });

    expect(note()).toBeNull();
    expect(screen.queryByTestId('wf-heat-mean')).toBeNull();
    expect(screen.getByRole('button', { name: /Poor/ }).getAttribute('aria-labelledby')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Poor/ }).textContent).not.toMatch(/[Tt]oo unsettled/);
  });

  it('prints nothing for a card that never set the field', async () => {
    await renderStrip({ cards: [stripCard({ ...POOR })] });
    expect(note()).toBeNull();
  });
});

describe('WindowFirstHeatStrip — the card says why a window was not scored (unscored-reason-card C2)', () => {
  const UNSCORED = {
    verdict: 'AWAITING', verdictLabel: 'Not scored', verdictMean: null, bestRating: null,
  };
  const note = () => screen.queryByTestId('wf-heat-blanked');
  const sentence = () => document.getElementById(
    screen.getByTestId('wf-heat-card-button').getAttribute('aria-labelledby'),
  ).textContent;

  it.each([
    ['STOOD_DOWN', 'unsettled', 'Too unsettled to forecast'],
    ['FOG', 'fog', 'Fog forecast'],
    ['NOT_ATTEMPTED', 'too far out', 'Not scored at this range'],
    ['FAILED', 'run failed', 'Forecast unavailable'],
  ])('%s: prints %s, titles and speaks the served label once, with no duplicate "not scored"', async (
    reason, visible, spoken,
  ) => {
    await renderStrip({ cards: [stripCard({ ...UNSCORED, blankedReason: reason })] });

    expect(note()).toHaveTextContent(new RegExp(`^${visible}$`));
    expect(note()).toHaveAttribute('data-reason', reason);
    expect(note()).toHaveAttribute('title', spoken);
    expect(note()).toHaveClass('wf-hc-mean');
    expect(sentence()).toContain(spoken);
    expect(sentence().split(spoken)).toHaveLength(2);
    // The verdict word "Not scored" is the face's own; the lower-case fallback clause is the duplicate being dropped.
    expect(sentence()).not.toContain('not scored');
  });

  it.each(['STOOD_DOWN', 'FOG', 'NOT_ATTEMPTED', 'FAILED'])(
    'WCAG 2.5.3: the visible word of %s is inside the sentence', async (reason) => {
      await renderStrip({ cards: [stripCard({ ...UNSCORED, blankedReason: reason })] });
      expect(sentence().toLowerCase()).toContain(note().textContent);
    },
  );

  it.each([['AWAY'], ['UNKNOWN'], [null], [undefined]])('is silent for a %s reason, as before', async (reason) => {
    await renderStrip({ cards: [stripCard({ ...UNSCORED, blankedReason: reason })] });

    expect(note()).toBeNull();
    expect(sentence()).toMatch(/not scored/i);
  });

  it('prints no note on an away cell', async () => {
    await renderStrip({ cards: [stripCard({ ...UNSCORED, away: true, blankedReason: 'NOT_ATTEMPTED' })] });
    expect(note()).toBeNull();
  });

  it('a printed mean suppresses the note', async () => {
    await renderStrip({
      cards: [stripCard({
        verdict: 'MAYBE', verdictLabel: 'Maybe', verdictMean: 3.1, blankedReason: 'NOT_ATTEMPTED',
      })],
    });
    expect(note()).toBeNull();
    expect(screen.getByTestId('wf-heat-mean')).toBeInTheDocument();
  });

  it('keeps the stood-places words beside a NOT_ATTEMPTED note: each said once, neither contradicting', async () => {
    const stood = [{ lat: 55.4, lng: -1.6, reason: 'HIGH_CLOUD', rid: 'Northumberland & Tyneside', key: '#9' }];
    const card = stripCard({ ...UNSCORED, blankedReason: 'NOT_ATTEMPTED' });
    await withMeasuredThumbs(160, async () => {
      await renderStrip({ cards: [card], stoodSets: new Map([[card.key, stood]]) });
    });

    expect(note()).toHaveTextContent('too far out');
    expect(sentence().split('Not scored at this range')).toHaveLength(2);
    // The places' own words stay (the hatch describes places, the note describes the window); the bare fallback
    // clause does not come back beside them.
    expect(sentence()).toContain('stood down by the weather');
    expect(sentence()).not.toContain('not scored');
  });
});

describe('WindowFirstHeatStrip — a word with no rating behind it prints no mean and claims no region (review F1)', () => {
  // `topMeanRating` is the Order control's key and still non-null for a region the sample gate
  // withheld the verdict from; the card only PRINTS `verdictMean`, which `buildWindowCards` nulls for
  // that region. The strip must therefore read `verdictMean` everywhere it claims a rating exists.
  const REGION = 'Northumberland & Tyneside';

  it('prints no mean and voices no "star average" when only topMeanRating is set', async () => {
    await renderStrip({ cards: [stripCard({ topMeanRating: 2.0, verdictMean: null })] });

    expect(screen.queryByTestId('wf-heat-mean')).toBeNull();
    const nameId = screen.getByTestId('wf-heat-card-button').getAttribute('aria-labelledby');
    expect(document.getElementById(nameId).textContent).not.toMatch(/star average/);
  });

  it('says no "beyond the tier" line either, even over an empty-rated pool under a measured tier', async () => {
    await renderStrip({ cards: [stripCard({
      pool: [poolSpot({ rating: null, driveMinutes: 20 })],
      bestReach: null,
      topMeanRating: 3.53,
      verdictMean: null,
      hotRegionName: REGION,
      reachLimitMinutes: 45,
      reachMeasured: true,
    })] });

    // The H2 line claims the WORD rests on rated places further away; a triage-fallback word
    // rests on none, so the old "not scored yet" stands.
    const best = screen.getByTestId('wf-heat-best');
    expect(best).toHaveTextContent('not scored yet');
    expect(best).not.toHaveTextContent('beyond');
  });
});

describe('WindowFirstHeatStrip — whose verdict it is when nothing in reach is rated (verdict-honesty H2)', () => {
  // The production state of 2026-10-13: "Worth it" (Northumberland & Tyneside, mean 3.53) over a
  // Spread of "none rated yet" and a Best of "not scored yet", because from the 45-minute tier every
  // rated spot of that region was beyond the ring. The pool holds one place the tier kept — unrated.
  const REGION = 'Northumberland & Tyneside';
  const beyondCard = (overrides = {}) => stripCard({
    pool: [poolSpot({ rating: null, driveMinutes: 20 })],
    bestReach: null,
    verdictMean: 3.53,
    hotRegionName: REGION,
    reachLimitMinutes: 45,
    reachMeasured: true,
    ...overrides,
  });
  const best = () => screen.getByTestId('wf-heat-best');

  it('names the verdict\'s region and the tier in place of "not scored yet", beside the Spread note', async () => {
    await renderStrip({ cards: [beyondCard()] });

    expect(best()).toHaveTextContent(`${REGION} · beyond 45 min`);
    expect(best()).not.toHaveTextContent(/not scored yet|nothing in reach/);
    // The Spread row still says what it said — the two together are the production state.
    expect(screen.getByTestId('wf-heat-spread-note')).toHaveTextContent('none rated yet');
    // The label is "Region", not "Best": the line no longer names a best place.
    expect(screen.getByTestId('wf-heat-value-grid').textContent).toMatch(/Region/);
    expect(screen.getByTestId('wf-heat-value-grid').textContent).not.toMatch(/Best/);
    expect(screen.queryByTestId('wf-heat-best-rating')).toBeNull();
  });

  it('is a statement, not an absence: primary ink (no `none`), its own class, and a tooltip', async () => {
    await renderStrip({ cards: [beyondCard()] });

    expect(best()).toHaveClass('wf-hc-best', 'beyond');
    expect(best()).not.toHaveClass('none');
    expect(best()).toHaveAttribute(
      'title', `The verdict is ${REGION}'s, and its rated places are all further than 45 min away`,
    );
  });

  it('voices the same clause in the sentence, in place of the suppressed "best, not scored yet"', async () => {
    await renderStrip({ cards: [beyondCard()] });

    expect(screen.getByRole('button', {
      name: `Open Tonight Sunset on the map, 21:11, Worth it, 3.5 star average, 1 location within 45 min, none rated yet, region ${REGION}, beyond 45 min`,
    })).toBeInTheDocument();
    const nameId = screen.getByTestId('wf-heat-card-button').getAttribute('aria-labelledby');
    expect(document.getElementById(nameId).textContent).not.toMatch(/not scored yet/);
  });

  it('prints the tier as the lens bar does: 1h 30min, 2h 30min', async () => {
    await renderStrip({ cards: [beyondCard({ reachLimitMinutes: 90 })] });
    expect(best()).toHaveTextContent(`${REGION} · beyond 1h 30min`);

    cleanup();
    await renderStrip({ cards: [beyondCard({ reachLimitMinutes: 150 })] });
    expect(best()).toHaveTextContent(`${REGION} · beyond 2h 30min`);
  });

  it('leaves an ordinary rated pool alone: the best place, its chip, no region line', async () => {
    // Same card, but the tier kept a rated spot — the verdict is then reachable and Best is Best.
    await renderStrip({ cards: [ratedCard({
      verdictMean: 3.53, hotRegionName: REGION, reachLimitMinutes: 45, reachMeasured: true,
    })] });

    expect(best()).toHaveTextContent('Bamburgh Beach');
    expect(best()).not.toHaveTextContent('beyond');
    expect(best()).not.toHaveClass('beyond');
    expect(screen.getByTestId('wf-heat-best-rating')).toHaveTextContent('4★');
  });

  it('keeps "not scored yet" exactly when the window carries no mean', async () => {
    await renderStrip({ cards: [beyondCard({ verdictMean: null })] });

    expect(best()).toHaveTextContent('not scored yet');
    expect(best()).toHaveClass('none');
    expect(best()).not.toHaveClass('beyond');
  });

  it('keeps "not scored yet" when no region is named, rather than print a clause with a hole', async () => {
    await renderStrip({ cards: [beyondCard({ hotRegionName: null })] });
    expect(best()).toHaveTextContent('not scored yet');
  });

  it.each([
    ['no drive time is measured (an unknown drive passes every tier)', { reachMeasured: false }],
    ['the tier is Any', { reachLimitMinutes: null }],
  ])('never renders when %s — "beyond" would claim a gate that did not act', async (_, overrides) => {
    await renderStrip({ cards: [beyondCard(overrides)] });

    expect(best()).toHaveTextContent('not scored yet');
    expect(best()).not.toHaveTextContent('beyond');
  });

  it('never renders on an empty pool, which keeps its own "nothing in reach"', async () => {
    await renderStrip({ cards: [beyondCard({ pool: [] })] });
    expect(best()).toHaveTextContent('nothing in reach');
  });

  it('draws no best line at all on an away cell, mean or not', async () => {
    await renderStrip({ cards: [beyondCard({ away: true, verdict: null, verdictLabel: 'Not forecast' })] });
    expect(screen.queryByTestId('wf-heat-best')).toBeNull();
  });
});

describe('WindowFirstHeatStrip — "Too few rated" (unrated-verdict-plan.md U2)', () => {
  // The production state of 2026-10-13: Northumberland & Tyneside, 38 rated, mean 3.6, the sample
  // gate failed. The server now says UNRATED instead of borrowing the weather's "Worth it".
  const unratedCard = (overrides = {}) => stripCard({
    verdict: 'UNRATED', verdictLabel: 'Too few rated', verdictMean: 3.6, confidence: null,
    hotRegionName: 'Northumberland & Tyneside', ...overrides,
  });

  it('prints the SHORT word "Too few" and the mean 3.6★ as siblings in one value row, with no hook on the row (F2)', async () => {
    await renderStrip({ cards: [unratedCard()] });

    const word = screen.getByTestId('wf-heat-verdict');
    // The card prints the short form at every width (its value column is 70–89px at 320, 640 and a
    // docked 1024, "Too few rated 3.6★" is 114px); the FULL word is in the spoken sentence below.
    expect(word).toHaveTextContent(/^Too few$/);
    expect(word).toHaveAttribute('data-verdict', 'UNRATED');
    expect(screen.getByTestId('wf-heat-mean')).toHaveTextContent(/^3\.6★$/);
    expect(word.parentElement).toHaveClass('wf-hc-pv');
    // No `data-verdict` on the row: the wrap rule it existed for is gone (see the stylesheet pin).
    expect(word.parentElement).not.toHaveAttribute('data-verdict');
  });

  it('keeps an UNRATED card\'s value rows in the same shape as a WORTH_IT card\'s, so Spread and Best sit at the same offsets (F2)', async () => {
    // jsdom has no layout, so the DOM SHAPE is what can be pinned: the same children in the same
    // order, every row a single non-wrapping `.wf-hc-pv`, nothing on the UNRATED row that a wrap
    // rule could select. (Chromium measured Spread at y=56 and Best at y=80 on both, 20px rows.)
    const shape = async (card) => {
      await renderStrip({ cards: [card] });
      const grid = screen.getByTestId('wf-heat-value-grid');
      const out = [...grid.children].map((el) => `${el.tagName}.${el.className}`);
      const verdictRow = screen.getByTestId('wf-heat-verdict').parentElement;
      const rowKids = [...verdictRow.children].map((el) => el.dataset.testid);
      cleanup();
      return { out, rowKids, rowClass: verdictRow.className, rowAttrs: verdictRow.getAttributeNames() };
    };
    const rated = await shape(stripCard({ verdictMean: 3.6 }));
    const unrated = await shape(stripCard({
      verdict: 'UNRATED', verdictLabel: 'Too few rated', verdictMean: 3.6, confidence: null,
    }));
    expect(unrated).toEqual(rated);
    expect(unrated.rowKids).toEqual(['wf-heat-verdict', 'wf-heat-mean']);
    expect(unrated.rowAttrs).toEqual(['class']);
  });

  it('voices word and average in the sentence', async () => {
    await renderStrip({ cards: [unratedCard()] });
    expect(screen.getByRole('button', {
      name: 'Open Tonight Sunset on the map, 21:11, Too few rated, 3.6 star average, no locations within 45 min, best, nothing in reach',
    })).toBeInTheDocument();
  });

  it('wears no verdict tint at all — neither the green of Worth it nor the amber of Maybe', async () => {
    await renderStrip({ cards: [unratedCard()] });
    const card = screen.getByTestId('wf-heat-card');
    expect(card.className).not.toMatch(/\bv[gmp]\b/);
    expect(card.querySelector('[class~="vg"], [class~="vm"], [class~="vp"]')).toBeNull();
  });

  it('keeps H2\'s Region line working under the new word: the mean stands behind it, so "beyond 45 min" fires', async () => {
    // verdictBeyondReach keys on verdictMean, which is now non-null for UNRATED — the word describes
    // a region whose rated places are all beyond the tier, exactly as "Worth it" did.
    await renderStrip({ cards: [unratedCard({
      pool: [poolSpot({ rating: null, driveMinutes: 20 })],
      bestReach: null, reachLimitMinutes: 45, reachMeasured: true,
    })] });

    expect(screen.getByTestId('wf-heat-best'))
      .toHaveTextContent('Northumberland & Tyneside · beyond 45 min');
    expect(screen.getByTestId('wf-heat-card-button').getAttribute('aria-labelledby')).toBeTruthy();
    const nameId = screen.getByTestId('wf-heat-card-button').getAttribute('aria-labelledby');
    expect(document.getElementById(nameId).textContent)
      .toMatch(/Too few rated, 3\.6 star average.*region Northumberland & Tyneside, beyond 45 min/);
  });

  it('draws no Region line for an UNRATED card whose mean is null (a "Too few rated" with no ratings at all)', async () => {
    await renderStrip({ cards: [unratedCard({
      verdictMean: null, pool: [poolSpot({ rating: null, driveMinutes: 20 })],
      bestReach: null, reachLimitMinutes: 45, reachMeasured: true,
    })] });
    expect(screen.getByTestId('wf-heat-best')).toHaveTextContent('not scored yet');
  });

  it('leaves a WORTH_IT card exactly as H1 shipped it: the same row, its full word, its mean, and no row hook', async () => {
    await renderStrip({ cards: [stripCard({ verdictMean: 3.5 })] });

    const word = screen.getByTestId('wf-heat-verdict');
    expect(word).toHaveTextContent(/^Worth it$/);
    expect(word.parentElement).not.toHaveAttribute('data-verdict');
    expect(screen.getByTestId('wf-heat-mean')).toHaveTextContent(/^3\.5★$/);
    // Same DOM order as before: word, then mean, in one `.wf-hc-pv`.
    expect([...word.parentElement.children].map((el) => el.dataset.testid))
      .toEqual(['wf-heat-verdict', 'wf-heat-mean']);
  });

  it('words the beyond-reach Region line\'s tooltip for UNRATED without asserting a verdict the gate declined (F8)', async () => {
    await renderStrip({ cards: [unratedCard({
      pool: [poolSpot({ rating: null, driveMinutes: 20 })],
      bestReach: null, reachLimitMinutes: 45, reachMeasured: true,
    })] });
    expect(screen.getByTestId('wf-heat-best')).toHaveAttribute(
      'title', 'Too few rated in Northumberland & Tyneside to call it, and its rated places are all further than 45 min away',
    );
    expect(screen.getByTestId('wf-heat-best').getAttribute('title')).not.toMatch(/The verdict is/);
  });

  describe('verdictTint — every verdict word has an explicit arm', () => {
    it('has one entry per VERDICT_LABEL word, so a new verdict cannot become "no tint" by lookup miss', () => {
      expect(Object.keys(VERDICT_TINT).sort()).toEqual(Object.keys(VERDICT_LABEL).sort());
    });

    it('tints the three judgements and leaves UNRATED, AWAITING and an unknown word untinted', () => {
      expect(verdictTint('WORTH_IT')).toBe('vg');
      expect(verdictTint('MAYBE')).toBe('vm');
      expect(verdictTint('STAND_DOWN')).toBe('vp');
      expect(verdictTint('UNRATED')).toBeNull();
      expect(verdictTint('AWAITING')).toBeNull();
      expect(verdictTint('SPLENDID')).toBeNull();
    });
  });
});

describe('WindowFirstHeatStrip — the verdict line count (thin-sample F3)', () => {
  const count = () => screen.queryByTestId('wf-heat-thin');
  const pool = (...ratings) => ratings.map((rating, index) => poolSpot({
    key: String(index + 1), locationId: index + 1, locationName: `Spot ${index + 1}`, rating,
  }));
  const thinPool = () => pool(4, null, null, null, null, null, null, null, null, null, null);
  const nameOf = () => document.getElementById(
    screen.getByTestId('wf-heat-card-button').getAttribute('aria-labelledby'),
  ).textContent;

  it('prints `· N rated` after the word and mean on a rated verdict over a thin pool', async () => {
    await renderStrip({ cards: [ratedCard({ verdictMean: 4, pool: thinPool() })] });

    expect(count()).toHaveTextContent('· 1 rated');
    expect(count().parentElement).toBe(screen.getByTestId('wf-heat-verdict').parentElement);
    expect(count()).toHaveClass('wf-hc-thin');
    // The same figure the Spread row prints.
    expect(screen.getByTestId('wf-heat-spread-note').textContent).toBe('1/11 rated');
  });

  it('is spoken once, by the spread clause: "N of M rated", never a separate "place rated"', async () => {
    await renderStrip({ cards: [ratedCard({ verdictMean: 4, pool: thinPool() })] });
    const name = nameOf();
    expect(name.match(/1 of 11 rated/g)).toHaveLength(1);
    expect(name).not.toMatch(/places? rated/);
    expect(screen.getByTestId('wf-heat-value-grid')).toHaveAttribute('aria-hidden', 'true');
  });

  it('is absent once the spread draws bars (a well-rated card)', async () => {
    await renderStrip({ cards: [ratedCard({ pool: pool(5, 5, 5, 5, 5, null, null) })] });
    expect(count()).toBeNull();
  });

  it.each([
    ['UNRATED', 'Too few rated'],
    ['STAND_DOWN', 'Poor'],
    ['AWAITING', 'Not scored'],
  ])('is absent on a %s verdict', async (verdict, verdictLabel) => {
    await renderStrip({ cards: [ratedCard({ verdict, verdictLabel, pool: thinPool() })] });
    expect(count()).toBeNull();
  });

  it('is absent on an away cell and on an unscored window', async () => {
    await renderStrip({
      cards: [stripCard({ away: true, verdict: null, verdictLabel: 'Not forecast', pool: thinPool() })],
    });
    expect(count()).toBeNull();

    cleanup();
    await renderStrip({ cards: [ratedCard({ bestRating: null, pool: pool(null, null, null) })] });
    expect(count()).toBeNull();
  });

  it('is absent with nothing rated in the pool', async () => {
    await renderStrip({ cards: [ratedCard({ pool: pool(null, null, null, null, null, null) })] });
    expect(count()).toBeNull();
  });

  it('⚠️ never wraps: the figure is nowrap, and only drawn where the card is wide enough', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    const rule = css.match(/\.wf-hc-thin \{[^}]*\}/)[0];
    expect(rule).toContain('white-space: nowrap;');
    expect(rule).toContain('display: none;');
    expect(css).toMatch(/@container wf-card \(min-width: 190px\) \{\s*\.wf-hc-thin \{ display: inline; \}/);
    const sep = css.match(/\.wf-hc-thin-sep \{[^}]*\}/)[0];
    expect(sep).toContain('color: #857c70;');
    expect(sep).toContain('font-weight: 400;');
  });
});

describe('WindowFirstHeatStrip — the days-ahead lanes (days-ahead-lanes-plan.md)', () => {
  const D4 = '2026-08-04';
  const D5 = '2026-08-05';
  const D6 = '2026-08-06';
  const D7 = '2026-08-07';
  const COLUMNS = [
    stripCard(),
    stripCard({ key: `${D5}:SUNRISE`, date: D5, targetType: 'SUNRISE', sunrise: true, dow: 'Wed', time: '05:20' }),
    stripCard({ key: `${D5}:SUNSET`, date: D5, targetType: 'SUNSET', dow: 'Wed', time: '21:09' }),
    stripCard({ key: `${D6}:SUNRISE`, date: D6, targetType: 'SUNRISE', sunrise: true, dow: 'Thu', time: '05:22' }),
    stripCard({ key: `${D7}:SUNRISE`, date: D7, targetType: 'SUNRISE', sunrise: true, dow: 'Fri', time: '05:24' }),
  ];
  /** Day {@code n} of a {@code count}-day run, the way the server serves it. */
  const tide = (date, n = 1, count = 4) => ({
    type: 'SPRING_TIDE',
    label: 'Spring tide',
    date,
    eventType: null,
    regions: [],
    tideRun: { runLabel: 'SPRING RUN', dayNumber: n, dayCount: count },
    glance: { weather: false, value: '4.8 m · run starts', badge: 'PEAK' },
  });
  const inversion = (date) => ({
    type: 'INVERSION',
    label: 'Cloud inversion',
    date,
    eventType: 'SUNRISE',
    regions: [],
    glance: { weather: true, value: 'dawn · 9/10' },
  });
  const away = (key, date, targetType, dow) => stripCard({
    key, date, targetType, sunrise: targetType === 'SUNRISE', dow, away: true, verdict: null,
    verdictLabel: 'Not forecast',
  });

  afterEach(() => {
    useIsMobile.mockReturnValue(false);
  });

  it('desktop: the lanes grid sits between the sticky day row and the first card row, outside .wf-dhrow', async () => {
    await renderStrip({ cards: COLUMNS, hotTopics: [tide(D4)] });
    const kids = Array.from(screen.getByTestId('wf-heat-grid').children);
    const dhrow = screen.getByTestId('wf-heat-dhrow');
    const lanes = screen.getByTestId('wf-glance-lanes');
    expect(kids.indexOf(lanes)).toBe(kids.indexOf(dhrow) + 1);
    expect(kids[kids.indexOf(lanes) + 1]).toHaveClass('wf-hrow');
    expect(dhrow).not.toContainElement(lanes);
    expect(lanes).toHaveClass('wf-lanes');
    expect(lanes).not.toHaveClass('wf-dhrow');
    // The pills are gone: no per-day row, no per-day cells.
    expect(screen.queryByTestId('wf-heat-dtrow')).toBeNull();
    expect(screen.queryByTestId('wf-glance-topics')).toBeNull();
  });

  it('places each lane on its own columns and row, inline, never through --c (which is the colour there)', async () => {
    await renderStrip({
      cards: COLUMNS, hotTopics: [tide(D4, 1, 3), tide(D5, 2, 3), tide(D6, 3, 3), inversion(D5)],
    });
    const items = within(screen.getByTestId('wf-glance-lanes')).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveStyle({ '--ls': '1', '--le': '4', '--lr': '1' });
    expect(items[1]).toHaveStyle({ '--ls': '2', '--le': '3', '--lr': '2' });
    const lane = within(items[0]).getByTestId('wf-glance-lane');
    expect(lane.style.getPropertyValue('--c')).toBe('#6FA8B0');
    expect(items[0].style.getPropertyValue('--c')).toBe('');
  });

  it('draws one lane for a multi-day run, with the dotted/faded edges only where the served dates say so', async () => {
    await renderStrip({ cards: COLUMNS, hotTopics: [tide(D4, 1, 4), tide(D5, 2, 4)] });
    const lanes = screen.getAllByTestId('wf-glance-lane');
    expect(lanes).toHaveLength(1);
    expect(lanes[0]).toHaveAttribute('data-span', 'multi');
    expect(lanes[0]).not.toHaveAttribute('data-starts-before');
    expect(lanes[0]).not.toHaveAttribute('data-ends-after');
  });

  it('draws no lanes grid, no door and no key when the four days carry no topic', async () => {
    await renderStrip({ cards: COLUMNS, hotTopics: [] });
    expect(screen.queryByTestId('wf-glance-lanes')).toBeNull();
    expect(screen.queryByTestId('wf-glance-topics-door')).toBeNull();
    expect(screen.queryByTestId('wf-glance-topic-key')).toBeNull();
  });

  it('has no starts/continues key and no "Dated events in Coming up" door', async () => {
    await renderStrip({ cards: COLUMNS, hotTopics: [tide(D4)] });
    expect(within(screen.getByTestId('wf-heat-strip')).queryByTestId('guide-link')).toBeNull();
    expect(screen.queryByTestId('wf-glance-topic-key')).toBeNull();
    expect(screen.queryByText(/Dated events in Coming up/)).toBeNull();
    expect(screen.queryByTestId('wf-glance-topics-door-row')).toBeNull();
  });

  it('prints no WX box on a weather lane', async () => {
    await renderStrip({ cards: COLUMNS, hotTopics: [inversion(D5)] });
    expect(screen.getByTestId('wf-glance-lane')).not.toHaveTextContent('WX');
  });

  it('writes the legend\'s stood-down entry in lower case and has no "hatched bar" note', async () => {
    await renderStrip({ cards: COLUMNS, hotTopics: [] });
    expect(screen.getByTestId('wf-heat-foot')).not.toHaveTextContent('hatched bar');
    expect(screen.getByTestId('wf-heat-foot')).not.toHaveTextContent('Stood down');
  });

  it('says a run began earlier when the matrix starts tomorrow and today\'s run day is served', async () => {
    await renderStrip({ cards: COLUMNS.slice(1), hotTopics: [tide(D4, 1), tide(D5, 2)] });
    const lanes = screen.getAllByTestId('wf-glance-lane');
    expect(lanes).toHaveLength(1);
    expect(lanes[0]).toHaveAttribute('data-starts-before', 'true');
    // A tide lane with no card to open has no route, so it is plain text: its words are its text, not a button's name.
    expect(lanes[0].textContent).toMatch(/began earlier/);
  });

  it('keeps every grid track: a matrix day outside the four dates draws no lane but keeps its column', async () => {
    await renderStrip({
      cards: [...COLUMNS, stripCard({
        key: '2026-08-09:SUNRISE', date: '2026-08-09', targetType: 'SUNRISE', sunrise: true, dow: 'Sun', time: '05:30',
      })],
      hotTopics: [tide('2026-08-09'), tide(D4)],
    });
    expect(screen.getAllByTestId('wf-glance-lane')).toHaveLength(1);
    expect(screen.getByTestId('wf-heat-grid')).toHaveStyle({ '--dc': '5' });
  });

  it('draws no lane for a travel-day column, and an away column shifts nothing: columns are matrix index + 1', async () => {
    await renderStrip({
      cards: [
        stripCard(),
        away(`${D5}:SUNRISE`, D5, 'SUNRISE', 'Wed'),
        away(`${D5}:SUNSET`, D5, 'SUNSET', 'Wed'),
        stripCard({ key: `${D6}:SUNRISE`, date: D6, targetType: 'SUNRISE', sunrise: true, dow: 'Thu' }),
      ],
      hotTopics: [tide(D5, 1, 2), tide(D6, 2, 2)],
    });
    const lanes = screen.getAllByTestId('wf-glance-lane');
    expect(lanes).toHaveLength(1);
    expect(lanes[0].closest('li')).toHaveStyle({ '--ls': '3', '--le': '4' });
    // Wednesday's day of the run is served but not drawn, so the Thursday lane says it began earlier.
    expect(lanes[0]).toHaveAttribute('data-starts-before', 'true');
  });

  const SPRING_RUN = {
    id: 'spring-tide:run', type: 'spring-tide', startDate: D4, endDate: D6, coincidence: [], dayRanges: [],
  };

  it('routes a press: a lane carrying a jump opens its window, never Coming up (the entry is drawn as the lane)', async () => {
    const onOpenLaneOnMap = vi.fn();
    await renderStrip({
      cards: COLUMNS,
      hotTopics: [tide(D4)],
      comingUpEntries: [SPRING_RUN],
      renderedEntryIds: new Set([SPRING_RUN.id]),
      onOpenLaneOnMap,
      openableKeys: new Set([`${D4}:SUNRISE`, `${D4}:SUNSET`]),
    });
    const lane = screen.getByTestId('wf-glance-lane');
    expect(lane.tagName).toBe('BUTTON');
    expect(lane).toHaveAccessibleName(/opens that window on the map/);
    fireEvent.click(lane);
    expect(onOpenLaneOnMap).toHaveBeenCalledTimes(1);
    expect(onOpenLaneOnMap).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^${D4}:`)), 'SPRING_TIDE');
  });

  it('draws a lane with a jump but no window or map door as text, never a button that opens nothing', async () => {
    await renderStrip({
      cards: COLUMNS,
      hotTopics: [tide(D4)],
      comingUpEntries: [SPRING_RUN],
      renderedEntryIds: new Set([SPRING_RUN.id]),
    });
    const lane = screen.getByTestId('wf-glance-lane');
    expect(lane.tagName).toBe('DIV');
    expect(lane.textContent).not.toMatch(/Coming up/);
  });

  describe('reporting the entries the lanes carry, for Further ahead to leave out (D5)', () => {
    it('reports the set of jump entries once the lanes are drawn', async () => {
      const onLaneEntryIds = vi.fn();
      await renderStrip({
        cards: COLUMNS,
        hotTopics: [tide(D4)],
        comingUpEntries: [SPRING_RUN],
        renderedEntryIds: new Set([SPRING_RUN.id]),
        onLaneEntryIds,
      });
      expect(onLaneEntryIds).toHaveBeenLastCalledWith(new Set([SPRING_RUN.id]));
    });

    it('reports an empty set when no lane carries an entry (an entry with no lane stays listed)', async () => {
      const onLaneEntryIds = vi.fn();
      await renderStrip({
        cards: COLUMNS,
        hotTopics: [tide(D4)],
        comingUpEntries: [],
        renderedEntryIds: new Set(),
        onLaneEntryIds,
      });
      expect(onLaneEntryIds).toHaveBeenLastCalledWith(new Set());
    });

    it('reports an entry once however many lanes or days carry it, and not again when nothing changed', async () => {
      const onLaneEntryIds = vi.fn();
      const props = {
        cards: COLUMNS,
        hotTopics: [tide(D4, 1, 2), tide(D5, 2, 2), inversion(D6)],
        comingUpEntries: [{ ...SPRING_RUN, endDate: D5 }],
        renderedEntryIds: new Set([SPRING_RUN.id]),
        onLaneEntryIds,
      };
      const view = await renderStrip(props);
      expect(onLaneEntryIds).toHaveBeenLastCalledWith(new Set([SPRING_RUN.id]));
      const calls = onLaneEntryIds.mock.calls.length;
      await view.rerender();
      expect(onLaneEntryIds.mock.calls.length).toBe(calls);
    });

    it('reports no entries when the strip withdraws (no spots), so the entry is not left out of both places', async () => {
      const onLaneEntryIds = vi.fn();
      await renderStrip({
        cards: COLUMNS,
        spots: [],
        hotTopics: [tide(D4)],
        comingUpEntries: [SPRING_RUN],
        renderedEntryIds: new Set([SPRING_RUN.id]),
        onLaneEntryIds,
      });
      expect(screen.queryByTestId('wf-glance-lane')).toBeNull();
      expect(onLaneEntryIds).toHaveBeenLastCalledWith(new Set());
      expect(onLaneEntryIds).not.toHaveBeenCalledWith(new Set([SPRING_RUN.id]));
    });

    it('takes its entries back when it unmounts', async () => {
      const onLaneEntryIds = vi.fn();
      const view = await renderStrip({
        cards: COLUMNS,
        hotTopics: [tide(D4)],
        comingUpEntries: [SPRING_RUN],
        renderedEntryIds: new Set([SPRING_RUN.id]),
        onLaneEntryIds,
      });
      expect(onLaneEntryIds).toHaveBeenLastCalledWith(new Set([SPRING_RUN.id]));
      await view.unmount();
      expect(onLaneEntryIds).toHaveBeenLastCalledWith(new Set());
    });

    it('is not an entry the feed has not rendered: a jump needs a listed entry to point at', async () => {
      const onLaneEntryIds = vi.fn();
      await renderStrip({
        cards: COLUMNS,
        hotTopics: [tide(D4)],
        comingUpEntries: [SPRING_RUN],
        renderedEntryIds: new Set(),
        onLaneEntryIds,
      });
      expect(onLaneEntryIds).toHaveBeenLastCalledWith(new Set());
    });
  });

  it('routes a press: a weather topic with a forecast opens the Map door, as the old block did', async () => {
    const onShowOnMap = vi.fn();
    await renderStrip({
      cards: COLUMNS, hotTopics: [inversion(D5)], onShowOnMap, forecastDates: [D5],
    });
    fireEvent.click(screen.getByTestId('wf-glance-lane'));
    expect(onShowOnMap).toHaveBeenCalledWith({
      kind: 'event', date: D5, eventType: 'SUNRISE', topicType: 'INVERSION',
    });
  });

  it('routes a press: a topic with a window card opens that window with the topic emphasised', async () => {
    const onOpenLaneOnMap = vi.fn();
    await renderStrip({
      cards: COLUMNS,
      hotTopics: [inversion(D5)],
      onOpenLaneOnMap,
      openableKeys: new Set([`${D5}:SUNRISE`]),
      forecastDates: [],
      onShowOnMap: vi.fn(),
    });
    fireEvent.click(screen.getByTestId('wf-glance-lane'));
    expect(onOpenLaneOnMap).toHaveBeenCalledWith(`${D5}:SUNRISE`, 'INVERSION');
  });

  it('routes a press: otherwise nowhere, and the lane is text rather than a control', async () => {
    await renderStrip({ cards: COLUMNS, hotTopics: [tide(D4)] });
    const lane = screen.getByTestId('wf-glance-lane');
    expect(lane.tagName).toBe('DIV');
    expect(screen.queryByRole('button', { name: /Spring tide/ })).toBeNull();
  });

  it('phone: each day\'s lanes are a cell directly under ITS OWN day header; lane-free days add nothing', async () => {
    useIsMobile.mockReturnValue(true);
    await renderStrip({ cards: COLUMNS, hotTopics: [tide(D5, 1, 2), tide(D6, 2, 2)] });
    expect(screen.queryByTestId('wf-glance-lanes')).toBeNull();
    const kids = Array.from(screen.getByTestId('wf-heat-grid').children)
      .flatMap((el) => (el.classList.contains('wf-day-body') ? Array.from(el.children) : [el]))
      .map((el) => el.getAttribute('data-testid'));
    expect(kids).toEqual([
      'wf-heat-day', 'wf-heat-empty', 'wf-heat-card',
      'wf-heat-day', 'wf-glance-lanes-day', 'wf-heat-card', 'wf-heat-card',
      'wf-heat-day', 'wf-glance-lanes-day', 'wf-heat-card', 'wf-heat-empty',
      'wf-heat-day', 'wf-heat-card', 'wf-heat-empty',
    ]);
    // The run is ONE lane drawn on each day it covers.
    expect(screen.getAllByTestId('wf-glance-lane')).toHaveLength(2);
  });
});

describe('WindowFirstHeatStrip — the reach-scoped headline (reach-scoped-card-plan R2 steps 9 and 11)', () => {
  const REGION = 'Northumberland';

  /** A card wearing the 45-minute headline: Poor 2.0, with the served Worth it kept beside it. */
  const scopedCard = (overrides = {}) => stripCard({
    verdict: 'STAND_DOWN',
    verdictLabel: 'Poor',
    verdictMean: 2.0,
    verdictScope: { tierMinutes: 45 },
    regionVerdict: 'WORTH_IT',
    regionVerdictMean: 3.9,
    regionHotRegionName: REGION,
    scopedThinCount: null,
    hotRegionName: 'Lakes',
    pool: [poolSpot()],
    bestReach: poolSpot(),
    ...overrides,
  });

  it('prints the scope on its own line directly under the verdict row, outside it', async () => {
    await renderStrip({ cards: [scopedCard()] });

    const scope = screen.getByTestId('wf-heat-scope');
    const row = screen.getByTestId('wf-heat-verdict').parentElement;
    expect(scope).toHaveTextContent(/^within 45m$/);
    expect(scope).toHaveClass('wf-hc-scope');
    // A sibling of the row, the very next element of the value grid: not inside the one-line row.
    expect(row.contains(scope)).toBe(false);
    expect(row.nextElementSibling).toBe(scope);
    expect(row.className).toBe('wf-hc-pv');
    expect(scope.parentElement).toBe(screen.getByTestId('wf-heat-value-grid'));
  });

  it.each([[45, 'within 45m'], [90, 'within 1h30'], [150, 'within 2h30']])(
    'spells the %s-minute tier as "%s", in the Spread qualifier\'s own compact form', async (tierMinutes, text) => {
      await renderStrip({ cards: [scopedCard({ verdictScope: { tierMinutes }, reachLimitMinutes: tierMinutes })] });

      expect(screen.getByTestId('wf-heat-scope')).toHaveTextContent(text);
      expect(screen.getByTestId('wf-heat-spread-qualifier')).toHaveTextContent(`(${text})`);
      expect(screen.getByRole('button', { name: new RegExp(`within ${{ 45: '45 min', 90: '1h 30min', 150: '2h 30min' }[tierMinutes]}`) }))
        .toBeInTheDocument();
    },
  );

  it('draws no scope line, and an unchanged grid, on a card with no scoped headline', async () => {
    const shape = async (card) => {
      await renderStrip({ cards: [card] });
      const out = [...screen.getByTestId('wf-heat-value-grid').children].map((el) => el.dataset.testid);
      cleanup();
      return out;
    };
    const plain = await shape(scopedCard({ verdictScope: undefined }));
    const scoped = await shape(scopedCard());

    expect(plain).not.toContain('wf-heat-scope');
    expect(scoped).toContain('wf-heat-scope');
    expect(scoped.filter((id) => id !== 'wf-heat-scope')).toEqual(plain);
  });

  it('draws none on an away cell', async () => {
    await renderStrip({ cards: [scopedCard({ away: true, verdict: null, verdictLabel: 'Not forecast' })] });

    expect(screen.queryByTestId('wf-heat-scope')).toBeNull();
  });

  it('voices the scope straight after the verdict word, spelled exactly as printed', async () => {
    await renderStrip({ cards: [scopedCard()] });

    const name = screen.getByTestId('wf-heat-card-button').getAttribute('aria-labelledby');
    const sentence = document.getElementById(name).textContent;
    // Printed short, spoken long: "45m" is voiced as a letter (the Spread qualifier's own precedent).
    expect(sentence).toMatch(/Tonight Sunset on the map, 21:11, Poor, within 45 min, 2\.0 star average/);
    expect(sentence).not.toContain('45m');
  });

  it.each([
    ['a rated word', {}],
    ['an UNRATED word', { verdict: 'UNRATED', verdictLabel: 'Too few rated', verdictMean: 3.6 }],
    ['a blanked stand-down', { verdictMean: null, blankedReason: 'STOOD_DOWN' }],
    ['a thin rated word', { verdict: 'MAYBE', verdictLabel: 'Maybe', verdictMean: 3.1, scopedThinCount: 3 }],
  ])('WCAG 2.5.3: every visible string of %s is a substring of the spoken sentence', async (_n, overrides) => {
    await renderStrip({ cards: [scopedCard(overrides)] });

    const sentence = document.getElementById(
      screen.getByTestId('wf-heat-card-button').getAttribute('aria-labelledby'),
    ).textContent;
    const visible = ['wf-heat-verdict', 'wf-heat-scope', 'wf-heat-mean', 'wf-heat-thin', 'wf-heat-blanked']
      .map((id) => screen.queryByTestId(id))
      .filter(Boolean)
      // Glyphs and the separator dot are decoration; the words and figures are the label.
      .map((el) => el.textContent.replace('★', '').replace(/^· /, '').trim());
    expect(visible.length).toBeGreaterThanOrEqual(2);
    const spokenOf = (text) => (text === 'within 45m' ? 'within 45 min' : text);
    visible.forEach((text) => expect(sentence.toLowerCase()).toContain(spokenOf(text).toLowerCase()));
    // The scope maps to its long form, as the qualifier's visible label maps to its `spoken`.
    expect(screen.getByTestId('wf-heat-scope').textContent).toBe('within 45m');
    expect(sentence).toContain('within 45 min');
  });

  it('prints and voices the SERVER\'s thin count on a scoped word, and the pool\'s only on an unscoped one', async () => {
    await renderStrip({ cards: [scopedCard({ verdict: 'MAYBE', verdictLabel: 'Maybe', scopedThinCount: 3 })] });

    expect(screen.getByTestId('wf-heat-thin')).toHaveTextContent('· 3 rated');
    const sentence = document.getElementById(
      screen.getByTestId('wf-heat-card-button').getAttribute('aria-labelledby'),
    ).textContent;
    expect(sentence).toMatch(/2\.0 star average, 3 rated/);
    cleanup();

    // A scoped word with no server count prints none, whatever the pool's spread says.
    const thinPool = [1, 2, 3].map((id) => poolSpot({ locationId: id, key: String(id), rating: 4 }));
    await renderStrip({
      cards: [scopedCard({ verdict: 'MAYBE', verdictLabel: 'Maybe', scopedThinCount: null, pool: thinPool })],
    });
    expect(screen.queryByTestId('wf-heat-thin')).toBeNull();
  });

  it('is identical on a phone and on desktop: the value grid under Any, and the scope line under a tier', async () => {
    const gridOf = async (card, mobile) => {
      useIsMobile.mockReturnValue(mobile);
      await renderStrip({ cards: [card] });
      const html = screen.getByTestId('wf-heat-value-grid').innerHTML;
      cleanup();
      return html;
    };
    try {
      const any = scopedCard({ verdictScope: undefined, reachLimitMinutes: null });
      expect(await gridOf(any, true)).toBe(await gridOf(any, false));
      const tier = scopedCard();
      expect(await gridOf(tier, true)).toBe(await gridOf(tier, false));
      expect(await gridOf(tier, true)).toContain('within 45m');
    } finally {
      useIsMobile.mockReturnValue(false);
    }
  });

  it('reserves the scope row on a card with none of its own while a sibling wears one, and nowhere under Any', async () => {
    const siblings = [
      scopedCard(),
      scopedCard({
        key: `${TODAY}:SUNRISE`, targetType: 'SUNRISE', sunrise: true, label: 'Tonight Sunrise',
        verdictScope: undefined, regionVerdict: undefined,
      }),
    ];
    await renderStrip({ cards: siblings });

    const reserved = screen.getAllByTestId('wf-heat-scope-reserved');
    expect(reserved).toHaveLength(1);
    expect(reserved[0]).toHaveClass('wf-hc-scope', 'reserved');
    expect(reserved[0]).toHaveAttribute('aria-hidden', 'true');
    // Hidden, not removed, and in the same place the real row takes: directly after the verdict row.
    const grid = screen.getByTestId('wf-heat-scope-reserved').parentElement;
    expect(screen.getByTestId('wf-heat-scope-reserved').previousElementSibling).toBe(
      grid.querySelector('[data-testid="wf-heat-verdict"]').parentElement,
    );
    // Not announced: the sentence says nothing of it.
    const names = screen.getAllByTestId('wf-heat-card-button')
      .map((el) => document.getElementById(el.getAttribute('aria-labelledby')).textContent);
    expect(names.find((name) => name.startsWith('Open Tonight Sunrise'))).not.toMatch(/Poor, within/);
    cleanup();

    const any = [
      scopedCard({ verdictScope: undefined, reachLimitMinutes: null }),
      scopedCard({ key: `${TODAY}:SUNRISE`, targetType: 'SUNRISE', verdictScope: undefined, reachLimitMinutes: null }),
    ];
    await renderStrip({ cards: any });
    expect(screen.queryByTestId('wf-heat-scope-reserved')).toBeNull();
    expect(screen.queryByTestId('wf-heat-scope')).toBeNull();
  });

  it('puts the ellipsis on an inner block, not on the flex container', async () => {
    await renderStrip({ cards: [scopedCard()] });

    const outer = screen.getByTestId('wf-heat-scope');
    expect(outer.firstElementChild).toHaveClass('wf-hc-scope-t');
    expect(outer.firstElementChild).toHaveTextContent('within 45m');
    const css = readFileSync(resolve(__dirname, '../index.css'), 'utf8');
    const rule = css.slice(css.indexOf('.wf-hc-scope-t {'));
    expect(rule.slice(0, rule.indexOf('}'))).toMatch(/overflow: hidden[\s\S]*text-overflow: ellipsis[\s\S]*white-space: nowrap/);
    const outerRule = css.slice(css.indexOf('.wf-hc-pls > .wf-hc-scope {'));
    expect(outerRule.slice(0, outerRule.indexOf('}'))).not.toMatch(/text-overflow|overflow:/);
  });

  describe('H2 under a scoped headline', () => {
    // The pair the plan pins: the card wears "Too few rated / within 45 min" (nothing rated is within reach), and
    // the Region line says whose verdict the SERVED word is and that its rated places are beyond the tier.
    const pair = (overrides = {}) => scopedCard({
      verdict: 'UNRATED',
      verdictLabel: 'Too few rated',
      verdictMean: null,
      regionVerdict: 'WORTH_IT',
      regionVerdictMean: 3.9,
      pool: [poolSpot({ rating: null, driveMinutes: 20 })],
      bestReach: null,
      reachLimitMinutes: 45,
      confidence: null,
      ...overrides,
    });

    it('pins the pair: the in-reach word with its scope, beside the region-wide "beyond" line', async () => {
      await renderStrip({ cards: [pair()] });

      expect(screen.getByTestId('wf-heat-verdict')).toHaveTextContent('Too few');
      expect(screen.getByTestId('wf-heat-scope')).toHaveTextContent('within 45m');
      expect(screen.queryByTestId('wf-heat-mean')).toBeNull();
      const best = screen.getByTestId('wf-heat-best');
      expect(best).toHaveTextContent(`${REGION} · beyond 45 min`);
      expect(best).toHaveClass('beyond');
      expect(best).toHaveAttribute(
        'title', `${REGION} is Worth it; its rated places are beyond 45 min`,
      );
    });

    it('does not fire on the in-reach mean (null by construction): the region-wide mean is what gates it', async () => {
      await renderStrip({ cards: [pair({ regionVerdictMean: null })] });

      expect(screen.queryByTestId('wf-heat-best')).not.toHaveClass('beyond');
    });

    it('names an UNRATED region-wide word without claiming a verdict', async () => {
      await renderStrip({ cards: [pair({ regionVerdict: 'UNRATED', regionVerdictMean: 3.6 })] });

      expect(screen.getByTestId('wf-heat-best')).toHaveAttribute(
        'title', `Too few rated in ${REGION} to call it; its rated places are beyond 45 min`,
      );
    });

    it('keeps R1\'s unroutable wording under the scoped title: mixed, and none far', async () => {
      await renderStrip({ cards: [pair({ reachUnroutableRemoved: 2, reachFarRemoved: 3 })] });
      expect(screen.getByTestId('wf-heat-best')).toHaveAttribute(
        'title', `${REGION} is Worth it; its rated places are beyond 45 min or have no route from home`,
      );
      cleanup();

      await renderStrip({ cards: [pair({ reachUnroutableRemoved: 2, reachFarRemoved: 0 })] });
      expect(screen.getByTestId('wf-heat-best')).toHaveAttribute(
        'title', `${REGION} is Worth it; its rated places have no route from home`,
      );
      expect(screen.getByTestId('wf-heat-best')).toHaveTextContent(`${REGION} · no route`);
    });

    it('leaves the UNSCOPED title exactly as it was', async () => {
      await renderStrip({
        cards: [stripCard({
          pool: [poolSpot({ rating: null, driveMinutes: 20 })],
          bestReach: null,
          verdictMean: 3.53,
          hotRegionName: REGION,
          reachLimitMinutes: 45,
        })],
      });

      expect(screen.getByTestId('wf-heat-best')).toHaveAttribute(
        'title', `The verdict is ${REGION}'s, and its rated places are all further than 45 min away`,
      );
    });
  });
});

describe('WindowFirstHeatStrip — the reach split (reach-field plan)', () => {
  const KEY = `${TODAY}:SUNSET`;
  const NEAR = { id: 1, name: 'Bamburgh Beach', lat: 55.61, lng: -1.71, rid: 'Northumberland & Tyneside', r: [4] };
  const FAR = { id: 2, name: 'Ladybower', lat: 53.4, lng: -1.7, rid: 'Peak District', r: [3] };
  const POINTS = [NEAR, FAR];
  const HOME = new Map([[1, { driveMinutes: 20 }], [2, { driveMinutes: 20 }]]);
  const EFFECTIVE = new Map([[1, { driveMinutes: 20 }], [2, { driveMinutes: 90 }]]);
  const U_NEAR = { id: 1, name: 'A', lat: 55.5, lng: -1.6, rid: 'Northumberland & Tyneside', r: [0] };
  const U_FAR = { id: 2, name: 'B', lat: 53.5, lng: -1.8, rid: 'Peak District', r: [0] };
  const S_NEAR = { id: 1, lat: 55.4, lng: -1.6, reason: 'HIGH_CLOUD', rid: 'Northumberland & Tyneside', key: '#1' };
  const S_FAR = { id: 2, lat: 53.6, lng: -1.8, reason: 'PRECIPITATION', rid: 'Peak District', key: '#2' };
  const CARD = stripCard({ bestRating: 4 });
  const lastOpts = () => drawGeo.mock.calls.at(-1)[5];
  const lastPoints = () => drawGeo.mock.calls.at(-1)[3];
  const nameOf = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label')
    ?? b.getAttribute('aria-labelledby'));

  async function paintWith(props = {}) {
    const pointSets = props.pointSets ?? new Map([[KEY, POINTS]]);
    await withMeasuredThumbs(160, async () => {
      await renderStrip({
        cards: [CARD], pointSets, reachById: HOME, fieldReachById: EFFECTIVE, ...props,
      });
    });
    return pointSets;
  }

  const strip = (props) => (
    <WindowFirstHeatStrip
      spots={[spot()]} todayStr={TODAY} onOpenWindow={vi.fn()} cards={[CARD]}
      pointSets={new Map([[KEY, POINTS]])} reachById={HOME} fieldReachById={EFFECTIVE} {...props}
    />
  );

  it('under tier Any hands drawGeo today\'s exact points and options (no beyond key)', async () => {
    const pointSets = await paintWith({ cards: [stripCard({ bestRating: 4, reachLimitMinutes: null })] });
    expect(lastOpts()).not.toHaveProperty('beyond');
    expect(lastPoints()).toBe(pointSets.get(KEY));
  });

  it('adds no beyond key when the reader has no measured drive', async () => {
    const pointSets = await paintWith({ cards: [stripCard({ bestRating: 4, reachMeasured: false })] });
    expect(lastOpts()).not.toHaveProperty('beyond');
    expect(lastPoints()).toBe(pointSets.get(KEY));
  });

  it('adds no beyond key without a field reach map, or when everything is within the tier', async () => {
    await paintWith({ fieldReachById: undefined });
    expect(lastOpts()).not.toHaveProperty('beyond');
    drawGeo.mockClear();
    cleanup();
    const pointSets = await paintWith({ fieldReachById: HOME });
    expect(lastOpts()).not.toHaveProperty('beyond');
    expect(lastPoints()).toBe(pointSets.get(KEY));
  });

  it('under a tier, the within places are the points and the rest are beyond.points', async () => {
    await paintWith();
    expect(lastPoints()).toEqual([NEAR]);
    expect(lastOpts().beyond).toEqual({ points: [FAR] });
  });

  it('splits by the effective map, never the home map framing uses', async () => {
    // Home says both are 20 min away; the away-origin map says FAR is 90. The effective map decides.
    await paintWith({ reachById: HOME, fieldReachById: EFFECTIVE });
    expect(lastOpts().beyond.points).toEqual([FAR]);
    drawGeo.mockClear();
    cleanup();
    await paintWith({ reachById: EFFECTIVE, fieldReachById: HOME });
    expect(lastOpts()).not.toHaveProperty('beyond');
  });

  it('splits the unrated and stood lists, and the stood field per half', async () => {
    await paintWith({
      unratedSets: new Map([[KEY, [U_NEAR, U_FAR]]]),
      stoodSets: new Map([[KEY, [S_NEAR, S_FAR]]]),
    });
    const opts = lastOpts();
    expect(opts.unrated).toEqual([U_NEAR]);
    expect(opts.stood).toEqual([S_NEAR]);
    expect(opts.stoodField).toEqual([S_NEAR]);
    expect(opts.beyond.unrated).toEqual([U_FAR]);
    expect(opts.beyond.stood).toEqual([S_FAR]);
    expect(opts.beyond.stoodField).toEqual([S_FAR]);
  });

  it('carries a beyond key for a stood place alone, and drops the empty within keys', async () => {
    await paintWith({
      pointSets: new Map([[KEY, [NEAR]]]),
      stoodSets: new Map([[KEY, [S_FAR]]]),
    });
    const opts = lastOpts();
    expect(opts).not.toHaveProperty('stood');
    expect(opts).not.toHaveProperty('stoodField');
    expect(opts.beyond).toEqual({ points: [], stood: [S_FAR], stoodField: [S_FAR] });
  });

  it('repaints without the split when the lens moves to Any', async () => {
    const pointSets = new Map([[KEY, POINTS]]);
    let rerenderRoot;
    await withMeasuredThumbs(160, async () => {
      await act(async () => {
        rerenderRoot = render(strip({ pointSets })).rerender;
      });
      expect(lastOpts()).toHaveProperty('beyond');
      await act(async () => {
        rerenderRoot(strip({ pointSets, cards: [stripCard({ bestRating: 4, reachLimitMinutes: null })] }));
      });
    });
    expect(lastOpts()).not.toHaveProperty('beyond');
    expect(lastPoints()).toBe(pointSets.get(KEY));
  });

  it('repaints when the effective reach map changes', async () => {
    const pointSets = new Map([[KEY, POINTS]]);
    let rerenderRoot;
    await withMeasuredThumbs(160, async () => {
      await act(async () => {
        rerenderRoot = render(strip({ pointSets, fieldReachById: HOME })).rerender;
      });
      expect(lastOpts()).not.toHaveProperty('beyond');
      await act(async () => {
        rerenderRoot(strip({ pointSets, fieldReachById: EFFECTIVE }));
      });
    });
    expect(lastOpts().beyond.points).toEqual([FAR]);
  });

  it('leaves the card text and accessible name unchanged by the split', async () => {
    await paintWith();
    const withSplit = screen.getByTestId('wf-heat-card').textContent;
    const nameWith = nameOf();
    cleanup();
    await paintWith({ fieldReachById: undefined });
    expect(screen.getByTestId('wf-heat-card').textContent).toBe(withSplit);
    expect(nameOf()).toEqual(nameWith);
  });

  it('gives a plate-hatched card no beyond.unrated', async () => {
    const hatched = stripCard({
      key: '2026-08-07:SUNRISE', date: '2026-08-07', targetType: 'SUNRISE', bestRating: null,
    });
    await paintWith({
      cards: [hatched],
      pointSets: new Map([[hatched.key, POINTS]]),
      unratedSets: new Map([[hatched.key, [U_NEAR, U_FAR]]]),
    });
    expect(lastOpts().hatch).toBe(true);
    expect(lastOpts()).not.toHaveProperty('unrated');
    expect(lastOpts().beyond).not.toHaveProperty('unrated');
  });

  it('never gives an away card a beyond key', async () => {
    const away = stripCard({
      key: '2026-08-06:SUNSET', date: '2026-08-06', bestRating: null, away: true,
      verdict: null, verdictLabel: 'Not forecast',
    });
    await paintWith({
      cards: [away],
      pointSets: new Map([[away.key, POINTS]]),
      unratedSets: new Map([[away.key, [U_FAR]]]),
      stoodSets: new Map([[away.key, [S_FAR]]]),
    });
    drawGeo.mock.calls.forEach((c) => expect(c[5]).not.toHaveProperty('beyond'));
  });
});

describe('WindowFirstHeatStrip — Your places on the best-spot line (find-and-favourites-plan.md F4)', () => {
  it('marks the best spot with the bookmark mark and says "bookmarked" when the reader bookmarked that place; rating and name are untouched', async () => {
    await renderStrip({ cards: [ratedCard()], wrap: (node) => withFavourites(node, { places: [1] }) });
    expect(screen.getByTestId('wf-heat-best-fav')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('wf-heat-best')).toHaveTextContent('Bamburgh Beach');
    expect(screen.getByTestId('wf-heat-best-rating')).toHaveTextContent('4★');
    expect(screen.getByTestId('wf-heat-card-button')).toHaveAccessibleName(/best Bamburgh Beach.*bookmarked/);
  });

  it('⚠️ marks nothing for a place inside a bookmarked area, an unbookmarked best, or no provider', async () => {
    await renderStrip({ cards: [ratedCard()], wrap: (node) => withFavourites(node, { places: [], locationIds: [1], areas: [4] }) });
    expect(screen.queryByTestId('wf-heat-best-fav')).toBeNull();
    cleanup();
    await renderStrip({ cards: [ratedCard()] });
    expect(screen.queryByTestId('wf-heat-best-fav')).toBeNull();
  });
});

describe('WindowFirstHeatStrip — a watched date is its day\'s lane (screen-spec.md D2)', () => {
  const D4 = '2026-08-04';
  const D5 = '2026-08-05';
  const D6 = '2026-08-06';
  const RUN = {
    id: 'spring-tide:run', type: 'spring-tide', title: 'Spring tide', metric: '4.6 m', family: 'coastal',
    startDate: D4, endDate: D6, coincidence: [], dayRanges: [],
  };
  const CARDS = [
    stripCard(),
    stripCard({
      key: `${D5}:SUNRISE`, date: D5, targetType: 'SUNRISE', sunrise: true, dow: 'Wed', time: '05:20',
      tide: { lightAlignment: 'HW' }, bestReach: { rating: 4, locationId: 7, locationName: 'Crimdon Beach' },
    }),
    stripCard({ key: `${D5}:SUNSET`, date: D5, targetType: 'SUNSET', dow: 'Wed', time: '21:09' }),
    stripCard({ key: `${D6}:SUNRISE`, date: D6, targetType: 'SUNRISE', sunrise: true, dow: 'Thu', time: '05:22' }),
  ];
  const tideTopic = (date, n) => ({
    type: 'SPRING_TIDE',
    label: 'Spring tide',
    date,
    eventType: null,
    regions: [],
    tideRun: { runLabel: 'SPRING RUN', dayNumber: n, dayCount: 3 },
    glance: { weather: false, value: '4.8 m', badge: 'PEAK' },
  });
  const inversion = (date) => ({
    type: 'INVERSION', label: 'Cloud inversion', date, eventType: 'SUNRISE', regions: [],
    glance: { weather: true, value: 'dawn · 9/10' },
  });
  const watching = (dates, props = {}) => renderStrip({
    cards: CARDS,
    comingUpEntries: [RUN],
    renderedEntryIds: new Set([RUN.id]),
    wrap: (node) => withFavourites(node, { dates }),
    ...props,
  });

  afterEach(() => { useIsMobile.mockReturnValue(false); });

  it('with no topic lane carrying the entry, adds a watched lane of its own: mark, name and metric over the plan', async () => {
    const onLaneEntryIds = vi.fn();
    await watching(['spring-tide:2026-08-04'], { onLaneEntryIds, onOpenWatched: vi.fn() });
    const lane = screen.getByTestId('wf-watched-lane');
    expect(lane.tagName).toBe('BUTTON');
    expect(lane.querySelector('[data-testid="bookmark-mark"]')).not.toBeNull();
    expect(lane).toHaveTextContent('Spring tide · 4.6 m');
    expect(within(lane).getByTestId('wf-watched-plan').textContent)
      .toBe('sunrise 05:20 · , best Crimdon Beach 4★ stars · , tide on the light ›');
    expect(lane).toHaveAccessibleName(/^Spring tide · 4.6 m sunrise 05:20, best Crimdon Beach 4 stars, tide on the light, watching, Wednesday, opens that window on the map$/);
    // The entry is reported, so Further ahead and Watching do not list it a second time.
    expect(onLaneEntryIds).toHaveBeenLastCalledWith(new Set([RUN.id]));
    expect(screen.queryByTestId('wf-glance-lane')).toBeNull();
  });

  it('sits in its own date column, after the warnings and before the topic lanes, which shift down a row', async () => {
    await watching(['spring-tide:2026-08-04'], { hotTopics: [inversion(D5)], onOpenWatched: vi.fn() });
    const items = [...screen.getByTestId('wf-glance-lanes').children];
    expect(items.map((li) => li.getAttribute('data-testid') ?? 'topic')).toEqual(['wf-watched-lane-item', 'topic']);
    // Wednesday is the second column; the watched lane takes row 1 and the topic lane (model row 1) row 2.
    expect(items[0].style.getPropertyValue('--ls')).toBe('2');
    expect(items[0].style.getPropertyValue('--le')).toBe('3');
    expect(items.map((li) => li.style.getPropertyValue('--lr'))).toEqual(['1', '2']);
  });

  it('presses through onOpenWatched with the window, the best place to focus and the pressed element', async () => {
    const onOpenWatched = vi.fn();
    await watching(['spring-tide:2026-08-04'], { onOpenWatched });
    const lane = screen.getByTestId('wf-watched-lane');
    fireEvent.click(lane);
    expect(onOpenWatched).toHaveBeenCalledWith({
      window: { date: D5, eventType: 'SUNRISE' },
      focus: { kind: 'location', id: 7, name: 'Crimdon Beach' },
      from: lane,
    });
  });

  it('is plain text when the strip has no map route to give it', async () => {
    await watching(['spring-tide:2026-08-04']);
    expect(screen.getByTestId('wf-watched-lane').tagName).toBe('DIV');
  });

  it('⚠️ DECORATES a topic lane that carries the entry that day, and never removes it (the two-question rule)', async () => {
    const onLaneEntryIds = vi.fn();
    await watching(['spring-tide:2026-08-04'], {
      hotTopics: [tideTopic(D4, 1), tideTopic(D5, 2), tideTopic(D6, 3)],
      onLaneEntryIds,
      onOpenWatched: vi.fn(),
      onOpenLaneOnMap: vi.fn(),
      openableKeys: new Set([`${D5}:SUNRISE`, `${D4}:SUNSET`]),
    });
    expect(screen.queryByTestId('wf-watched-lane')).toBeNull();
    const lane = screen.getByTestId('wf-glance-lane');
    expect(lane).toHaveAttribute('data-watched', 'true');
    expect(lane.querySelector('[data-testid="bookmark-mark"]')).not.toBeNull();
    expect(within(lane).getByTestId('wf-watched-plan').textContent)
      .toBe('Wed sunrise 05:20 · , best Crimdon Beach 4★ stars · , tide on the light ›');
    expect(lane).toHaveAccessibleName(/, watching/);
    expect(onLaneEntryIds).toHaveBeenLastCalledWith(new Set([RUN.id]));
    // Its own route is unchanged: it still opens its own window.
    fireEvent.click(lane);
    expect(lane.tagName).toBe('BUTTON');
  });

  it('draws a meteor peak as text that says so, with no map route, and still takes the entry out of Further ahead', async () => {
    const meteor = {
      id: 'meteor:2026-08-05', type: 'meteor', title: 'Perseids', metric: '~100/hr', startDate: D5, endDate: D5,
      coincidence: [], dayRanges: [],
    };
    const onLaneEntryIds = vi.fn();
    await watching(['meteor:2026-08-05'], { comingUpEntries: [meteor], onLaneEntryIds, onOpenWatched: vi.fn() });
    const lane = screen.getByTestId('wf-watched-lane');
    expect(lane.tagName).toBe('DIV');
    expect(lane).toHaveAttribute('data-kind', 'static');
    expect(within(lane).getByTestId('wf-watched-plan').textContent).toBe('clear-sky check on the night');
    expect(onLaneEntryIds).toHaveBeenLastCalledWith(new Set([meteor.id]));
  });

  it('draws nothing for a watch with no window in the forecast, a reader whose list has not landed, or no watch', async () => {
    const onLaneEntryIds = vi.fn();
    await watching(['spring-tide:2026-08-04'], {
      cards: [stripCard(), CARDS[3]], onLaneEntryIds, onOpenWatched: vi.fn(),
    });
    expect(screen.queryByTestId('wf-watched-lane')).toBeNull();
    expect(onLaneEntryIds).toHaveBeenLastCalledWith(new Set());
    cleanup();
    await renderStrip({
      cards: CARDS, comingUpEntries: [RUN], wrap: (node) => withFavourites(node, { status: 'loading', dates: ['spring-tide:2026-08-04'] }),
    });
    expect(screen.queryByTestId('wf-watched-lane')).toBeNull();
    cleanup();
    await watching([]);
    expect(screen.queryByTestId('wf-watched-lane')).toBeNull();
  });

  it('phone: the lane is in its own day\'s cell only, before that day\'s topic lanes', async () => {
    useIsMobile.mockReturnValue(true);
    await watching(['spring-tide:2026-08-04'], { hotTopics: [inversion(D5)], onOpenWatched: vi.fn() });
    const cells = screen.getAllByTestId('wf-glance-lanes-day');
    expect(cells).toHaveLength(1);
    expect([...cells[0].querySelector('ul').children].map((li) => li.getAttribute('data-testid') ?? 'topic'))
      .toEqual(['wf-watched-lane-item', 'topic']);
    expect(screen.getAllByTestId('wf-watched-lane')).toHaveLength(1);
  });

  it('⚠️ a watched entry a topic lane carries but whose plan finds no window still shows: the mark alone, no plan, no arrow', async () => {
    const onLaneEntryIds = vi.fn();
    const noLight = CARDS.map((card) => ({ ...card, tide: { lightAlignment: 'NONE' }, bestReach: null }));
    await watching(['spring-tide:2026-08-04'], {
      cards: noLight,
      hotTopics: [tideTopic(D4, 1), tideTopic(D5, 2), tideTopic(D6, 3)],
      onLaneEntryIds,
      onOpenWatched: vi.fn(),
      onOpenLaneOnMap: vi.fn(),
      openableKeys: new Set([`${D5}:SUNRISE`, `${D4}:SUNSET`]),
    });
    const lane = screen.getByTestId('wf-glance-lane');
    expect(lane).toHaveAttribute('data-watched', 'true');
    expect(lane.querySelector('[data-testid="bookmark-mark"]')).not.toBeNull();
    expect(within(lane).queryByTestId('wf-watched-plan')).toBeNull();
    expect(lane.textContent).not.toContain('›');
    expect(lane).toHaveAccessibleName(/, watching/);
    expect(screen.queryByTestId('wf-watched-lane')).toBeNull();
    // One home: the lane that carries it.
    expect(onLaneEntryIds).toHaveBeenLastCalledWith(new Set([RUN.id]));
  });

  it('with no lane carrying a plan-less watched entry, nothing is drawn and the entry is left for Watching', async () => {
    const onLaneEntryIds = vi.fn();
    const noLight = CARDS.map((card) => ({ ...card, tide: { lightAlignment: 'NONE' }, bestReach: null }));
    await watching(['spring-tide:2026-08-04'], { cards: noLight, onLaneEntryIds, onOpenWatched: vi.fn() });
    expect(screen.queryByTestId('wf-watched-lane')).toBeNull();
    expect(screen.queryByTestId('wf-glance-lane')).toBeNull();
    expect(onLaneEntryIds).toHaveBeenLastCalledWith(new Set());
  });

  it('⚠️ a decorated topic lane with a plan presses through the watched route: the window and the best place', async () => {
    const onOpenWatched = vi.fn();
    const onOpenLaneOnMap = vi.fn();
    await watching(['spring-tide:2026-08-04'], {
      hotTopics: [tideTopic(D4, 1), tideTopic(D5, 2), tideTopic(D6, 3)],
      onOpenWatched,
      onOpenLaneOnMap,
      openableKeys: new Set([`${D5}:SUNRISE`, `${D4}:SUNSET`]),
    });
    const lane = screen.getByTestId('wf-glance-lane');
    fireEvent.click(lane);
    expect(onOpenLaneOnMap).not.toHaveBeenCalled();
    expect(onOpenWatched).toHaveBeenCalledWith({
      window: { date: D5, eventType: 'SUNRISE' },
      focus: { kind: 'location', id: 7, name: 'Crimdon Beach' },
      from: lane,
    });
  });

  it('a multi-day decorated lane names the plan\'s day on the desktop, and the phone (its own day\'s cell) does not', async () => {
    const topics = [tideTopic(D4, 1), tideTopic(D5, 2), tideTopic(D6, 3)];
    await watching(['spring-tide:2026-08-04'], { hotTopics: topics, onOpenWatched: vi.fn() });
    expect(within(screen.getByTestId('wf-glance-lane')).getByTestId('wf-watched-plan').textContent)
      .toMatch(/^Wed sunrise 05:20/);
    cleanup();
    useIsMobile.mockReturnValue(true);
    await watching(['spring-tide:2026-08-04'], { hotTopics: topics, onOpenWatched: vi.fn() });
    const plans = screen.getAllByTestId('wf-watched-plan');
    expect(plans).toHaveLength(1);
    expect(plans[0].textContent).toMatch(/^sunrise 05:20/);
  });

  it('⚠️ a lane that cannot be tapped never draws the arrow: the plan reads as plain text', async () => {
    await watching(['spring-tide:2026-08-04'], { onOpenWatched: undefined });
    const lane = screen.getByTestId('wf-watched-lane');
    expect(lane.tagName).toBe('DIV');
    expect(within(lane).getByTestId('wf-watched-plan').textContent).not.toContain('›');
  });

  it('registers where a date about to be watched will live, for the toast: its day in this strip, else nothing', async () => {
    const value = favouritesValue({ dates: [] });
    await renderStrip({
      cards: CARDS,
      comingUpEntries: [RUN],
      renderedEntryIds: new Set([RUN.id]),
      wrap: (node) => <FavouritesContext.Provider value={value}>{node}</FavouritesContext.Provider>,
    });
    const resolve = value.registerWatchHome.mock.calls.at(-1)[0];
    expect(resolve('spring-tide:2026-08-04')).toEqual({ dow: 'Wed' });
    // A key with no entry, or one whose plan finds no window here, has no lane to name.
    expect(resolve('spring-tide:2027-01-07')).toBeNull();
    expect(resolve('meteor:2026-08-05')).toBeNull();
  });

  it('stops answering when the strip goes, and the strip never needs a registrar', async () => {
    const value = favouritesValue({ dates: [] });
    const cleanupSpy = vi.fn();
    value.registerWatchHome = vi.fn(() => cleanupSpy);
    const view = await renderStrip({
      cards: CARDS,
      comingUpEntries: [RUN],
      wrap: (node) => <FavouritesContext.Provider value={value}>{node}</FavouritesContext.Provider>,
    });
    await view.unmount();
    expect(cleanupSpy).toHaveBeenCalled();
    cleanup();
    const bare = { ...favouritesValue({ dates: [] }) };
    delete bare.registerWatchHome;
    await renderStrip({
      cards: CARDS, wrap: (node) => <FavouritesContext.Provider value={bare}>{node}</FavouritesContext.Provider>,
    });
    expect(screen.getByTestId('wf-heat-grid')).toBeInTheDocument();
  });

  describe('a multi-day decorated lane, cell by cell', () => {
    const topics = [tideTopic(D4, 1), tideTopic(D5, 2), tideTopic(D6, 3)];
    const open = (props = {}) => watching(['spring-tide:2026-08-04'], {
      hotTopics: topics,
      onOpenWatched: props.onOpenWatched ?? vi.fn(),
      onOpenLaneOnMap: props.onOpenLaneOnMap ?? vi.fn(),
      openableKeys: new Set([`${D4}:SUNSET`, `${D5}:SUNRISE`, `${D5}:SUNSET`, `${D6}:SUNRISE`]),
    });

    it('⚠️ phone: only the plan\'s own day takes the watched route; the other days keep their own route and words', async () => {
      useIsMobile.mockReturnValue(true);
      const onOpenWatched = vi.fn();
      const onOpenLaneOnMap = vi.fn();
      await open({ onOpenWatched, onOpenLaneOnMap });
      const lanes = screen.getAllByTestId('wf-glance-lane');
      expect(lanes).toHaveLength(3);
      const [first, planDay, last] = lanes;
      expect(planDay).toHaveAttribute('data-watched', 'true');
      expect(planDay).toHaveAccessibleName(/, watching, opens the map on Wednesday sunrise at Crimdon Beach$/);
      expect(planDay.getAttribute('aria-label')).toBeNull();
      for (const other of [first, last]) {
        expect(other).not.toHaveAttribute('data-watched');
        expect(other).toHaveAccessibleName(/opens that window on the map$/);
        expect(other).not.toHaveAccessibleName(/watching/);
      }
      fireEvent.click(first);
      expect(onOpenWatched).not.toHaveBeenCalled();
      expect(onOpenLaneOnMap).toHaveBeenCalledTimes(1);
      fireEvent.click(planDay);
      expect(onOpenWatched).toHaveBeenCalledWith({
        window: { date: D5, eventType: 'SUNRISE' },
        focus: { kind: 'location', id: 7, name: 'Crimdon Beach' },
        from: planDay,
      });
      expect(onOpenLaneOnMap).toHaveBeenCalledTimes(1);
    });

    it('desktop: the one decorated lane says what it opens, not the map-door wording', async () => {
      await open();
      const lane = screen.getByTestId('wf-glance-lane');
      expect(lane).toHaveAccessibleName(/, watching, opens the map on Wednesday sunrise at Crimdon Beach$/);
      expect(lane).not.toHaveAccessibleName(/opens that window on the map/);
    });

    it('names the day and the event but no place when the plan has no best place', async () => {
      const bare = CARDS.map((card) => (card.bestReach ? { ...card, bestReach: null } : card));
      await watching(['spring-tide:2026-08-04'], {
        cards: bare, hotTopics: topics, onOpenWatched: vi.fn(), onOpenLaneOnMap: vi.fn(),
        openableKeys: new Set([`${D5}:SUNRISE`]),
      });
      expect(screen.getByTestId('wf-glance-lane')).toHaveAccessibleName(/, watching, opens the map on Wednesday sunrise$/);
    });
  });

  it('⚠️ a watched entry whose plan day has no column here still has its topic lane marked (mark only), one home', async () => {
    const onLaneEntryIds = vi.fn();
    // D6's only window has a kind the grid has no row for, so it opens no column, but the tide is on its light.
    const noColumn = [
      CARDS[0],
      { ...CARDS[1], tide: { lightAlignment: 'NONE' }, bestReach: null },
      CARDS[2],
      stripCard({
        key: `${D6}:DUSK`, date: D6, targetType: 'DUSK', dow: 'Thu', time: '17:00',
        tide: { lightAlignment: 'HW' }, bestReach: { rating: 4, locationId: 7, locationName: 'Crimdon Beach' },
      }),
    ];
    await watching(['spring-tide:2026-08-04'], {
      cards: noColumn,
      hotTopics: [tideTopic(D4, 1), tideTopic(D5, 2)],
      onLaneEntryIds,
      onOpenWatched: vi.fn(),
      onOpenLaneOnMap: vi.fn(),
      openableKeys: new Set([`${D5}:SUNRISE`, `${D4}:SUNSET`]),
    });
    const lane = screen.getByTestId('wf-glance-lane');
    expect(lane).toHaveAttribute('data-watched', 'true');
    expect(within(lane).queryByTestId('wf-watched-plan')).toBeNull();
    expect(screen.queryByTestId('wf-watched-lane')).toBeNull();
    expect(onLaneEntryIds).toHaveBeenLastCalledWith(new Set([RUN.id]));
  });

  it('with no lane to carry such an entry, it is not graduated: it stays for Watching', async () => {
    const onLaneEntryIds = vi.fn();
    const noColumn = [
      CARDS[0],
      stripCard({
        key: `${D6}:DUSK`, date: D6, targetType: 'DUSK', dow: 'Thu', time: '17:00',
        tide: { lightAlignment: 'HW' }, bestReach: null,
      }),
    ];
    await watching(['spring-tide:2026-08-04'], { cards: noColumn, onLaneEntryIds, onOpenWatched: vi.fn() });
    expect(screen.queryByTestId('wf-watched-lane')).toBeNull();
    expect(onLaneEntryIds).toHaveBeenLastCalledWith(new Set());
  });

  it('the toast resolver promises "This week" only when the strip draws lanes: with no spots it answers nothing', async () => {
    const value = favouritesValue({ dates: [] });
    await renderStrip({
      cards: CARDS,
      spots: [],
      comingUpEntries: [RUN],
      wrap: (node) => <FavouritesContext.Provider value={value}>{node}</FavouritesContext.Provider>,
    });
    const resolve = value.registerWatchHome.mock.calls.at(-1)[0];
    expect(resolve('spring-tide:2026-08-04')).toBeNull();
  });
});

describe('WindowFirstHeatStrip — quiet days fold (screen-spec.md D5)', () => {
  const D4 = '2026-08-04';
  const D5 = '2026-08-05';
  const D6 = '2026-08-06';
  const D7 = '2026-08-07';
  const win = (date, targetType, dow, bestRating) => stripCard({
    key: `${date}:${targetType}`, date, targetType, dow, sunrise: targetType === 'SUNRISE', bestRating,
    label: `${dow} ${targetType.toLowerCase()}`,
  });
  /** D4 and D5 are quiet (at most 2 stars both ways); D6 has one window above 2; D7 has an unscored window. */
  const WEEK = [
    win(D4, 'SUNRISE', 'Tue', 2), win(D4, 'SUNSET', 'Tue', 1),
    win(D5, 'SUNRISE', 'Wed', 1), win(D5, 'SUNSET', 'Wed', 2),
    win(D6, 'SUNRISE', 'Thu', 2), win(D6, 'SUNSET', 'Thu', 4),
    win(D7, 'SUNRISE', 'Fri', null), win(D7, 'SUNSET', 'Fri', 1),
  ];
  const inversion = (date) => ({
    type: 'INVERSION', label: 'Cloud inversion', date, eventType: 'SUNRISE', regions: [],
    glance: { weather: true, value: 'dawn · 9/10' },
  });

  /** Owns the open set the shell owns in production, so a press really re-renders the same button. */
  function Opener({ children }) {
    const [open, setOpen] = React.useState(() => new Set());
    return React.cloneElement(children, {
      quietOpen: open,
      onQuietToggle: (date) => setOpen((prev) => {
        const next = new Set(prev);
        if (next.has(date)) next.delete(date);
        else next.add(date);
        return next;
      }),
    });
  }
  const strip = (props = {}) => renderStrip({ cards: WEEK, wrap: (node) => <Opener>{node}</Opener>, ...props });

  afterEach(() => { useIsMobile.mockReturnValue(false); });

  describe('on a phone', () => {
    beforeEach(() => { useIsMobile.mockReturnValue(true); });

    it('folds only the days whose every window is served and at most 2 stars, and never an unscored one', async () => {
      await strip();
      const folds = screen.getAllByTestId('wf-quiet-fold');
      expect(folds.map((f) => f.getAttribute('aria-expanded'))).toEqual(['false', 'false']);
      expect(folds[0]).toHaveTextContent('Today 4 · , nothing above 2★ stars');
      expect(folds[1]).toHaveTextContent('Wed 5 · , nothing above 2★ stars');
      // The mixed day and the day with an unscored window keep their own day header and open cards.
      expect(screen.getAllByTestId('wf-heat-day').map((d) => d.textContent)).toEqual(['Thu6', 'Fri7']);
    });

    it('the fold REPLACES the day header (no second header for the day) and names the day in words', async () => {
      await strip();
      const fold = screen.getAllByTestId('wf-quiet-fold')[1];
      expect(fold).toHaveAccessibleName(/^Wed 5,\s*nothing above 2 stars$/);
      expect(screen.getAllByTestId('wf-heat-day').map((d) => d.textContent)).not.toContain('Wed5');
    });

    it('keeps the body mounted and hidden while folded, and the button controls exactly it', async () => {
      await strip();
      const fold = screen.getAllByTestId('wf-quiet-fold')[0];
      const body = document.getElementById(fold.getAttribute('aria-controls'));
      expect(body).not.toBeNull();
      expect(body).toHaveAttribute('hidden');
      expect(within(body).getAllByTestId('wf-heat-card')).toHaveLength(2);
      // Folded cards are not in the reading order or the tab order.
      expect(within(body).queryAllByRole('button')).toEqual([]);
    });

    it('opens in place: the SAME button stays, keeps focus, flips aria-expanded and shows the cards', async () => {
      await strip();
      const fold = screen.getAllByTestId('wf-quiet-fold')[0];
      fold.focus();

      fireEvent.click(fold);

      expect(screen.getAllByTestId('wf-quiet-fold')[0]).toBe(fold);
      expect(fold).toHaveFocus();
      expect(fold).toHaveAttribute('aria-expanded', 'true');
      expect(fold).toHaveTextContent('Today 4 · , nothing above 2★ stars');
      expect(document.getElementById(fold.getAttribute('aria-controls'))).not.toHaveAttribute('hidden');

      fireEvent.click(fold);
      expect(fold).toHaveFocus();
      expect(fold).toHaveAttribute('aria-expanded', 'false');
      expect(document.getElementById(fold.getAttribute('aria-controls'))).toHaveAttribute('hidden');
    });

    it('counts the topic lanes inside the folded line, so nothing is hidden silently', async () => {
      await strip({ hotTopics: [inversion(D4)] });
      const fold = screen.getAllByTestId('wf-quiet-fold')[0];
      expect(within(fold).getByTestId('wf-quiet-topics')).toHaveTextContent('1 topic');
      expect(fold).toHaveTextContent('Today 4 · , nothing above 2★ stars · , 1 topic');
      expect(fold).toHaveAccessibleName(/^Today 4,\s*nothing above 2 stars,\s*1 topic$/);
      // The lane itself is inside the hidden body, still mounted.
      expect(within(document.getElementById(fold.getAttribute('aria-controls'))).getByTestId('wf-glance-lane')).toBeInTheDocument();
      // The other quiet day has no topic and says no count.
      expect(within(screen.getAllByTestId('wf-quiet-fold')[1]).queryByTestId('wf-quiet-topics')).toBeNull();
    });

    it('says "topics" for more than one', async () => {
      await strip({ hotTopics: [inversion(D4), { ...inversion(D4), type: 'MIST', label: 'Valley mist' }] });
      expect(screen.getAllByTestId('wf-quiet-fold')[0]).toHaveTextContent('· , 2 topics');
    });

    it('stays open with a watched date on the day: the lane is drawn and that day does not fold', async () => {
      const RUN = {
        id: 'spring-tide:run', type: 'spring-tide', title: 'Spring tide', metric: '4.6 m', family: 'coastal',
        startDate: D5, endDate: D5, coincidence: [], dayRanges: [],
      };
      await strip({
        // The tide's plan needs a window on the day: Wednesday's sunrise sits on the tide, with a best place.
        cards: WEEK.map((card) => (card.key === `${D5}:SUNRISE`
          ? { ...card, tide: { lightAlignment: 'HW' }, bestReach: { rating: 4, locationId: 7, locationName: 'Crimdon Beach' } }
          : card)),
        comingUpEntries: [RUN],
        renderedEntryIds: new Set([RUN.id]),
        onOpenWatched: vi.fn(),
        wrap: (node) => withFavourites(<Opener>{node}</Opener>, { dates: ['spring-tide:2026-08-05'] }),
      });
      expect(screen.getAllByTestId('wf-quiet-fold')).toHaveLength(1);
      expect(screen.getAllByTestId('wf-quiet-fold')[0]).toHaveTextContent('Today 4');
      expect(screen.getByTestId('wf-watched-lane')).toBeVisible();
    });

    it('a Lite reader (every best rating null) never sees a fold', async () => {
      await strip({ cards: WEEK.map((card) => ({ ...card, bestRating: null })) });
      expect(screen.queryByTestId('wf-quiet-fold')).toBeNull();
      expect(screen.getAllByTestId('wf-heat-day')).toHaveLength(4);
    });

    it('honours the shell-owned open set handed in: an opened day starts open', async () => {
      await strip({ quietOpen: new Set([D5]), wrap: (node) => node });
      const folds = screen.getAllByTestId('wf-quiet-fold');
      expect(folds.map((f) => f.getAttribute('aria-expanded'))).toEqual(['false', 'true']);
    });

    it('tolerates a fold press with no handler handed in', async () => {
      await strip({ wrap: (node) => node });
      fireEvent.click(screen.getAllByTestId('wf-quiet-fold')[0]);
      expect(screen.getAllByTestId('wf-quiet-fold')[0]).toHaveAttribute('aria-expanded', 'false');
    });
  });

  describe('on desktop and tablet', () => {
    it('keeps the column header, puts the fold in the sunrise row and a quiet cell in the sunset row', async () => {
      await strip();
      expect(screen.getAllByTestId('wf-heat-day')).toHaveLength(4);
      const cells = screen.getAllByTestId('wf-quiet-cell');
      expect(cells).toHaveLength(4);
      // The sunrise row's two folded days first, then the sunset row's.
      const [amCell, , pmCell] = cells;
      expect(within(amCell).getByTestId('wf-quiet-fold')).toHaveTextContent('Today 4 · , nothing above 2★ stars');
      expect(within(pmCell).queryByTestId('wf-quiet-fold')).toBeNull();
      expect(amCell.style.getPropertyValue('--c')).toBe('1');
      expect(pmCell.style.getPropertyValue('--c')).toBe('1');
    });

    it('the fold controls both of the day\'s hidden cells, which stay mounted, and opens them in place', async () => {
      await strip();
      const fold = screen.getAllByTestId('wf-quiet-fold')[0];
      const ids = fold.getAttribute('aria-controls').split(' ');
      expect(ids).toHaveLength(2);
      ids.forEach((id) => expect(document.getElementById(id)).toHaveAttribute('hidden'));

      fold.focus();
      fireEvent.click(fold);

      expect(fold).toHaveFocus();
      expect(fold).toHaveAttribute('aria-expanded', 'true');
      ids.forEach((id) => expect(document.getElementById(id)).not.toHaveAttribute('hidden'));
    });

    it('draws no topic count (the topic lanes stay in the shared lanes grid, nothing hidden)', async () => {
      await strip({ hotTopics: [inversion(D4)] });
      expect(screen.queryByTestId('wf-quiet-topics')).toBeNull();
      expect(screen.getAllByTestId('wf-quiet-fold')[0]).toHaveAccessibleName(/^Today 4,\s*nothing above 2 stars$/);
      expect(screen.getByTestId('wf-glance-lane')).toBeVisible();
    });

    it('a day with a single window left (today after its sunrise) can still fold, and its hole is explained', async () => {
      await strip({ cards: [win(D4, 'SUNSET', 'Tue', 1), win(D5, 'SUNRISE', 'Wed', 4), win(D5, 'SUNSET', 'Wed', 4)] });
      expect(screen.getAllByTestId('wf-quiet-fold')).toHaveLength(1);
      expect(screen.getAllByTestId('wf-quiet-cell')).toHaveLength(2);
      const body = document.getElementById(screen.getByTestId('wf-quiet-fold').getAttribute('aria-controls').split(' ')[0]);
      expect(body).toHaveTextContent('this morning has gone');
    });
  });

  describe('the canvases of a folded day', () => {
    /** The canvases drawGeo has been handed since the last clear, de-duplicated. */
    const painted = () => new Set(drawGeo.mock.calls.map((call) => call[0]));

    it.each([['a phone', true], ['desktop and tablet', false]])(
      'on %s: a card in a folded day is NOT painted (it has no box), and is painted once the fold opens',
      async (_name, mobile) => {
        useIsMobile.mockReturnValue(mobile);
        await withMeasuredThumbs(160, async () => {
          drawGeo.mockClear();
          await strip();
          const hidden = [...document.querySelectorAll('[hidden] canvas')];
          expect(hidden.length).toBeGreaterThan(0);
          // Nothing hidden was drawn at the frame's width, which `fit()` would have written inline for good.
          hidden.forEach((canvas) => expect(painted().has(canvas)).toBe(false));
          expect(painted().size).toBeGreaterThan(0);

          drawGeo.mockClear();
          const fold = screen.getAllByTestId('wf-quiet-fold')[0];
          await act(async () => { fireEvent.click(fold); });

          const opened = fold.getAttribute('aria-controls').split(' ')
            .flatMap((id) => [...document.getElementById(id).querySelectorAll('canvas')]);
          expect(opened.length).toBeGreaterThan(0);
          opened.forEach((canvas) => expect(painted().has(canvas)).toBe(true));
        });
      },
    );
  });

  describe('the measuring gate when the first day is folded (production 2026-11-28)', () => {
    /** Like `withMeasuredThumbs`, but a well inside a `[hidden]` body measures 0, as a browser reports for display: none. */
    async function withLayout(px, run) {
      const original = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
      Object.defineProperty(Element.prototype, 'clientWidth', {
        configurable: true,
        get() { return this.closest?.('[hidden]') ? 0 : px; },
      });
      try {
        await run();
      } finally {
        if (original) Object.defineProperty(Element.prototype, 'clientWidth', original);
        else delete Element.prototype.clientWidth;
      }
    }
    const painted = () => new Set(drawGeo.mock.calls.map((call) => call[0]));
    const cardCanvases = (date) => [...document.querySelectorAll(`[data-testid="wf-heat-card"][data-date="${date}"] canvas`)];

    it.each([['a phone', true], ['desktop and tablet', false]])(
      'on %s: today folded as a quiet day does not stop the later days being drawn',
      async (_name, mobile) => {
        useIsMobile.mockReturnValue(mobile);
        await withLayout(160, async () => {
          drawGeo.mockClear();
          await strip();
          expect(screen.getAllByTestId('wf-quiet-fold').length).toBeGreaterThan(0);
          expect(document.querySelector(`[data-testid="wf-heat-card"][data-date="${D4}"]`).closest('[hidden]')).not.toBeNull();
          const open = cardCanvases(D6);
          expect(open.length).toBeGreaterThan(0);
          open.forEach((canvas) => expect(painted().has(canvas)).toBe(true));
        });
      },
    );

    it.each([['a phone', true], ['desktop and tablet', false]])(
      'on %s: with every day folded nothing crashes or draws, and opening a fold draws that day',
      async (_name, mobile) => {
        useIsMobile.mockReturnValue(mobile);
        await withLayout(160, async () => {
          drawGeo.mockClear();
          await strip({ cards: WEEK.filter((card) => card.date === D4 || card.date === D5) });
          expect(screen.getAllByTestId('wf-quiet-fold')).toHaveLength(2);
          expect(drawGeo).not.toHaveBeenCalled();

          await act(async () => { fireEvent.click(screen.getAllByTestId('wf-quiet-fold')[0]); });

          const opened = cardCanvases(D4);
          expect(opened.length).toBeGreaterThan(0);
          opened.forEach((canvas) => expect(painted().has(canvas)).toBe(true));
        });
      },
    );
  });

  describe('focus never drops to the body (plan 1)', () => {
    /** Lets a test change one day's served rating after mount, as a refreshed forecast would. */
    let setD4Rating;
    function Flipper({ children }) {
      const [rating, setRating] = React.useState(1);
      setD4Rating = setRating;
      return React.cloneElement(children, {
        cards: WEEK.map((card) => (card.date === D4 ? { ...card, bestRating: rating } : card)),
        quietOpen: new Set(),
      });
    }

    it.each([['a phone', true], ['desktop and tablet', false]])(
      'on %s: a day that stops being quiet while its fold has focus hands focus to its first card, with no remount',
      async (_name, mobile) => {
        useIsMobile.mockReturnValue(mobile);
        await strip({ wrap: (node) => <Flipper>{node}</Flipper> });
        const cardBefore = document.querySelector(`[data-testid="wf-heat-card"][data-date="${D4}"]`);
        const fold = screen.getAllByTestId('wf-quiet-fold')[0];
        fold.focus();
        expect(fold).toHaveFocus();

        await act(async () => { setD4Rating(4); });

        expect(fold.isConnected).toBe(false);
        const cardAfter = document.querySelector(`[data-testid="wf-heat-card"][data-date="${D4}"]`);
        expect(cardAfter).toBe(cardBefore);
        expect(document.activeElement).not.toBe(document.body);
        expect(cardAfter.querySelector('.wf-hc-hit')).toHaveFocus();
      },
    );

    it('a card inside a body that has just been hidden hands focus to its fold button', async () => {
      useIsMobile.mockReturnValue(true);
      let closeD4;
      function Closer({ children }) {
        const [open, setOpen] = React.useState(new Set([D4]));
        closeD4 = () => setOpen(new Set());
        return React.cloneElement(children, { quietOpen: open });
      }
      await strip({ wrap: (node) => <Closer>{node}</Closer> });
      const fold = screen.getAllByTestId('wf-quiet-fold')[0];
      const hit = document.getElementById(fold.getAttribute('aria-controls')).querySelector('.wf-hc-hit');
      hit.focus();
      expect(hit).toHaveFocus();

      await act(async () => { closeD4(); });

      expect(document.getElementById(fold.getAttribute('aria-controls'))).toHaveAttribute('hidden');
      expect(fold).toHaveFocus();
    });
  });
});
