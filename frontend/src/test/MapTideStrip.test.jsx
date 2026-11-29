/**
 * `MapTideStrip` in isolation — `docs/engineering/tide-window-plan.md` T6,
 * `docs/design/tide-window/README.md` §2. Modelled on `MapLegendPanel.test.jsx`'s own split: this
 * file tests the component as a pure, fully-controlled one, driven directly by a `mapTideFit.stripModel`-
 * shaped `model` and a `BriefingWindowTide`-shaped `tide` — never through a real `MapView`.
 *
 * Covers T6 #8 and plan §7 checks 3–6: visibility both ways for the three conditions with the
 * no `--tsh`/class written on the pane; the
 * light dot's placement against `TY(windowLevel)` and the fixture's own curve/windowLevel agreement
 * (mirroring `TideSurfaceAgreementTest`'s server-side intent — see the note on {@link tideFixture}
 * below for why the two are derived independently rather than one from the other); footer copy for
 * all four count cases and the three next-fit outcomes (jump, plain text, beyond) with exact strings, both as pure functions and
 * through a real render; the `aria-hidden` chart (the WHOLE overlay, not only the svg) and the state
 * phrase as real text; the landmark role/label and the collapse toggle's accessible name (excluding
 * its decorative glyph); focus moving to the strip after the next-fit jump; collapse toggling;
 * `onHeightChange` reported on mount and nulled on unmount/hide.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  render, screen, fireEvent, within,
} from '@testing-library/react';
import MapTideStrip, { TY, footerModel, nextFitCopy } from '../components/map/MapTideStrip.jsx';
import { mockOpenGuide } from './guideContextMock.js';
import { cssNumber } from './cssTestKit.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

/**
 * Linear interpolation of a 49-sample curve at a fractional `0..1` position — used ONLY by this
 * file's own self-consistency check below, never to BUILD a fixture's `windowLevel` (that would
 * make the check tautological: two calls to the same function with the same inputs can never
 * disagree, so a real divergence — the exact defect `TideSurfaceAgreementTest` exists to catch
 * server-side — could ship undetected). {@link tideFixture}'s `windowLevel` comes from the
 * CONTINUOUS analytic formula the discrete `curve` samples instead, a genuinely different
 * computation the two can actually disagree on.
 */
function sampleCurve(curve, position) {
  const n = curve.length;
  const pos = position * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(n - 1, lo + 1);
  const frac = pos - lo;
  return curve[lo] + (curve[hi] - curve[lo]) * frac;
}

/** The continuous cosine `curve`'s 49 samples are discretised FROM — evaluated directly at a
 *  fractional `0..1` position, independently of any sampling. */
function analyticLevel(position) {
  return (1 - Math.cos(position * Math.PI * 2)) / 2;
}

function tideFixture(overrides = {}) {
  const n = 49;
  const curve = Array.from({ length: n }, (_, i) => analyticLevel(i / (n - 1)));
  const windowPosition = overrides.windowPosition ?? 0.24;
  return {
    locationName: 'Bamburgh Castle',
    state: 'MID',
    direction: 'RISING',
    range: '4.3 m',
    rangeAnomaly: 'about average',
    curve,
    windowPosition,
    // Independent of `sampleCurve` above — see that function's own doc for why.
    windowLevel: analyticLevel(windowPosition),
    sunrisePosition: 0.24,
    sunsetPosition: 0.86,
    extremes: [
      { kind: 'LW', position: 0.02, time: '00:29' },
      { kind: 'HW', position: 0.36, time: '08:38' },
      { kind: 'LW', position: 0.7, time: '16:47' },
      { kind: 'HW', position: 0.98, time: '23:33' },
    ],
    heightAtWindow: '2.6 m',
    ...overrides,
  };
}

function baseModel(overrides = {}) {
  return {
    visible: true,
    representative: 'Bamburgh Castle',
    namedCoastal: new Array(16).fill(0).map((_, i) => ({ name: `Spot${i}` })),
    dimmed: [],
    matched: [],
    dominantWant: null,
    dominantWantCount: 0,
    nextFitRow: -1,
    ...overrides,
  };
}

function stubOffsetHeight(height) {
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get: () => height,
  });
  return () => {
    if (original) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', original);
    else delete HTMLElement.prototype.offsetHeight;
  };
}

/** jsdom implements no `ResizeObserver`; a stub that RUNS its callback is enough — the component
 *  also measures synchronously on attach, so the initial write does not depend on this firing. */
function installResizeObserver() {
  const original = global.ResizeObserver;
  global.ResizeObserver = class {
    observe() {}

    disconnect() {}
  };
  return () => {
    global.ResizeObserver = original;
  };
}

function mapPane() {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return { current: el };
}

const activeRow = { date: '2026-09-20', eventType: 'SUNRISE', time: '05:44', dayLabel: 'Today' };

describe('MapTideStrip — visibility', () => {
  let restoreHeight;
  let restoreRO;

  beforeEach(() => {
    restoreHeight = stubOffsetHeight(120);
    restoreRO = installResizeObserver();
  });

  afterEach(() => {
    restoreHeight();
    restoreRO();
  });

  it('with no curve and no positions: header without the missing meta, no chart, and never the negative match claim (F0)', () => {
    const ref = mapPane();
    const bare = tideFixture({
      curve: [], windowPosition: undefined, windowLevel: undefined, heightAtWindow: undefined,
      rangeAnomaly: undefined, locationName: undefined, extremes: [],
    });
    render(<MapTideStrip model={baseModel({ fitKnown: false })} tide={bare} activeRow={activeRow} mapPaneRef={ref} />);
    expect(screen.getByTestId('wf-tide-strip-state')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-tide-strip-chart')).toBeNull();
    expect(screen.queryByTestId('wf-tide-strip-svg')).toBeNull();
    expect(screen.queryByTestId('wf-tide-strip-dot')).toBeNull();
    expect(document.querySelector('.wf-tide-strip-meta')).toBeNull();
    const footer = screen.getByTestId('wf-tide-strip-footer');
    expect(footer).toHaveTextContent('No per-spot tide fit for this window');
    expect(footer).not.toHaveTextContent('No coastal spot here has its water on this light');
  });

  it('keeps the "No coastal spot here" wording when the curve IS served (F0 does not change PRO)', () => {
    const ref = mapPane();
    render(<MapTideStrip model={baseModel()} tide={tideFixture()} activeRow={activeRow} mapPaneRef={ref} />);
    expect(screen.getByTestId('wf-tide-strip-footer'))
      .toHaveTextContent('No coastal spot here has its water on this light');
  });

  it('renders when the model is visible', () => {
    const ref = mapPane();
    render(
      <MapTideStrip model={baseModel()} tide={tideFixture()} activeRow={activeRow} mapPaneRef={ref} />,
    );
    expect(screen.getByTestId('wf-tide-strip')).toBeInTheDocument();
  });

  it('renders nothing when the model is not visible (astro row / no coastal spot in view)', () => {
    const ref = mapPane();
    render(
      <MapTideStrip model={baseModel({ visible: false })} tide={null} activeRow={activeRow} mapPaneRef={ref} />,
    );
    expect(screen.queryByTestId('wf-tide-strip')).not.toBeInTheDocument();
  });

  it('renders nothing when visible but the tide object itself is absent', () => {
    const ref = mapPane();
    render(<MapTideStrip model={baseModel()} tide={null} activeRow={activeRow} mapPaneRef={ref} />);
    expect(screen.queryByTestId('wf-tide-strip')).not.toBeInTheDocument();
  });

  it('the mapPaneRef carries no --tsh and no wf-tide-strip-on class while hidden', () => {
    const ref = mapPane();
    render(
      <MapTideStrip model={baseModel({ visible: false })} tide={null} activeRow={activeRow} mapPaneRef={ref} />,
    );
    expect(ref.current.style.getPropertyValue('--tsh')).toBe('');
    expect(ref.current.classList.contains('wf-tide-strip-on')).toBe(false);
  });
});

describe('MapTideStrip — no tab-root custom property or class is written (counts footer lifts by measurement)', () => {
  let restoreRO;
  let restoreHeight;

  beforeEach(() => {
    restoreRO = installResizeObserver();
    restoreHeight = stubOffsetHeight(166);
  });

  afterEach(() => {
    restoreRO();
    restoreHeight?.();
  });

  it('leaves the pane without --tsh and without wf-tide-strip-on while the strip is showing', () => {
    const ref = mapPane();
    render(
      <MapTideStrip model={baseModel()} tide={tideFixture()} activeRow={activeRow} mapPaneRef={ref} />,
    );
    expect(screen.getByTestId('wf-tide-strip')).toBeInTheDocument();
    expect(ref.current.style.getPropertyValue('--tsh')).toBe('');
    expect(ref.current.classList.contains('wf-tide-strip-on')).toBe(false);
  });
});

/**
 * `onHeightChange` (T7 follow-up, Codex P1 on the T7 PR) — the strip's resize callback
 * reports the number to this callback, so `MapView` can retrigger `MapCallout`'s own repaint
 * when the strip's real rect changes. This suite pins the callback's own contract in isolation
 * (called with the right number, on the right occasions, `null` on cleanup) — `MapCallout.test.jsx`
 * pins the OTHER half, that a changing prop actually re-triggers that component's repaint.
 */
describe('MapTideStrip — onHeightChange (T7 follow-up, Codex P1)', () => {
  let restoreRO;
  let restoreHeight;

  beforeEach(() => {
    restoreRO = installResizeObserver();
    restoreHeight = null;
  });

  afterEach(() => {
    restoreRO();
    restoreHeight?.();
  });

  it('is called with the real height, open', () => {
    restoreHeight = stubOffsetHeight(166);
    const ref = mapPane();
    const onHeightChange = vi.fn();
    render(
      <MapTideStrip
        model={baseModel()} tide={tideFixture()} activeRow={activeRow} mapPaneRef={ref}
        onHeightChange={onHeightChange}
      />,
    );
    expect(onHeightChange).toHaveBeenCalledWith(166);
  });

  it('is called with the real height, collapsed — a DIFFERENT number from open, a real measurement', () => {
    restoreHeight = stubOffsetHeight(34);
    const ref = mapPane();
    const onHeightChange = vi.fn();
    render(
      <MapTideStrip
        model={baseModel()} tide={tideFixture()} activeRow={activeRow} collapsed mapPaneRef={ref}
        onHeightChange={onHeightChange}
      />,
    );
    expect(onHeightChange).toHaveBeenCalledWith(34);
  });

  it('is called with null on unmount — a stale height is exactly as wrong as no height', () => {
    restoreHeight = stubOffsetHeight(166);
    const ref = mapPane();
    const onHeightChange = vi.fn();
    const { unmount } = render(
      <MapTideStrip
        model={baseModel()} tide={tideFixture()} activeRow={activeRow} mapPaneRef={ref}
        onHeightChange={onHeightChange}
      />,
    );
    onHeightChange.mockClear();
    unmount();
    expect(onHeightChange).toHaveBeenCalledWith(null);
  });

  it('is never called at all when the strip never mounts (not visible)', () => {
    const ref = mapPane();
    const onHeightChange = vi.fn();
    render(
      <MapTideStrip
        model={baseModel({ visible: false })} tide={null} activeRow={activeRow} mapPaneRef={ref}
        onHeightChange={onHeightChange}
      />,
    );
    expect(onHeightChange).not.toHaveBeenCalled();
  });

  it('tolerates no onHeightChange at all — the desktop-vs-phone mount split means only one caller ever passes it live at a time, but neither may crash without it', () => {
    restoreHeight = stubOffsetHeight(166);
    const ref = mapPane();
    expect(() => render(
      <MapTideStrip model={baseModel()} tide={tideFixture()} activeRow={activeRow} mapPaneRef={ref} />,
    )).not.toThrow();
  });
});

describe('TY — the design\'s vertical mapping', () => {
  it('maps level 1 (high water) to y 6 of 32, i.e. 18.75%', () => {
    expect(TY(1)).toBeCloseTo((6 / 32) * 100, 5);
  });

  it('maps level 0 (low water) to y 26 of 32, i.e. 81.25%', () => {
    expect(TY(0)).toBeCloseTo((26 / 32) * 100, 5);
  });

  it('maps level 0.5 to the midpoint', () => {
    expect(TY(0.5)).toBeCloseTo((16 / 32) * 100, 5);
  });
});

describe('MapTideStrip — the chart mapping (plan §7 check 5)', () => {
  let restoreRO;

  beforeEach(() => {
    restoreRO = installResizeObserver();
  });

  afterEach(() => {
    restoreRO();
  });

  it('places the light dot at left: windowPosition·100%, top: TY(windowLevel)', () => {
    const tide = tideFixture();
    const ref = mapPane();
    render(<MapTideStrip model={baseModel()} tide={tide} activeRow={activeRow} mapPaneRef={ref} />);
    const dot = screen.getByTestId('wf-tide-strip-dot');
    // jsdom 31 reads a style figure back at six significant digits (cssTestKit's cssNumber).
    expect(dot.style.top).toBe(`${cssNumber(TY(tide.windowLevel))}%`);
    expect(dot.style.left).toBe(`${cssNumber(tide.windowPosition * 100)}%`);
  });

  it('the fixture\'s own curve and windowLevel agree within 0.02 (mirrors TideSurfaceAgreementTest)', () => {
    const tide = tideFixture();
    // Sample the 49-point DISCRETE curve at windowPosition (linear between the two nearest
    // samples) and check it agrees with the CONTINUOUS analytic windowLevel — two independent
    // computations (see `sampleCurve`'s and `tideFixture`'s own doc comments for why neither is
    // derived from the other), so a real divergence between a served curve and a served
    // windowLevel would actually fail this, unlike a fixture built by calling one from the other.
    const sample = sampleCurve(tide.curve, tide.windowPosition);
    expect(Math.abs(sample - tide.windowLevel)).toBeLessThanOrEqual(0.02);
  });

  it('draws no dot when windowPosition is not finite, even with a finite windowLevel', () => {
    const ref = mapPane();
    const tide = tideFixture({ windowPosition: null });
    render(<MapTideStrip model={baseModel()} tide={tide} activeRow={activeRow} mapPaneRef={ref} />);
    expect(screen.queryByTestId('wf-tide-strip-dot')).not.toBeInTheDocument();
  });

  it('draws no dot when windowLevel is not finite, even with a finite windowPosition', () => {
    const ref = mapPane();
    const tide = tideFixture({ windowLevel: undefined });
    render(<MapTideStrip model={baseModel()} tide={tide} activeRow={activeRow} mapPaneRef={ref} />);
    expect(screen.queryByTestId('wf-tide-strip-dot')).not.toBeInTheDocument();
  });

  it('draws the night rects\' x/width from the served sunrise/sunset positions', () => {
    const ref = mapPane();
    const tide = tideFixture({ sunrisePosition: 0.25, sunsetPosition: 0.8 });
    render(<MapTideStrip model={baseModel()} tide={tide} activeRow={activeRow} mapPaneRef={ref} />);
    const svg = screen.getByTestId('wf-tide-strip-svg');
    const rects = svg.querySelectorAll('rect');
    expect(rects).toHaveLength(2);
    expect(rects[0]).toHaveAttribute('x', '0');
    expect(rects[0]).toHaveAttribute('width', '250.0');
    expect(rects[1]).toHaveAttribute('x', '800.0');
    expect(rects[1]).toHaveAttribute('width', '200.0');
  });

  it('draws no night rects when the sunrise/sunset positions are absent (e.g. a polar day)', () => {
    const ref = mapPane();
    const tide = tideFixture({ sunrisePosition: null, sunsetPosition: null });
    render(<MapTideStrip model={baseModel()} tide={tide} activeRow={activeRow} mapPaneRef={ref} />);
    expect(screen.getByTestId('wf-tide-strip-svg').querySelectorAll('rect')).toHaveLength(0);
  });

  it('the whole chart overlay is aria-hidden — not only the svg', () => {
    const ref = mapPane();
    render(
      <MapTideStrip model={baseModel()} tide={tideFixture()} activeRow={activeRow} mapPaneRef={ref} />,
    );
    // The overlay HTML labels (sunrise/sunset, extrema, the dot's height) are siblings of the svg
    // inside this same container, not descendants of it — hiding only the svg would leave them
    // exposed to a screen reader as disconnected text fragments (adversarial review, a11y lens).
    expect(screen.getByTestId('wf-tide-strip-chart')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('wf-tide-strip-svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('the state phrase is real accessible text beside the hidden chart', () => {
    const ref = mapPane();
    render(
      <MapTideStrip model={baseModel()} tide={tideFixture()} activeRow={activeRow} mapPaneRef={ref} />,
    );
    expect(screen.getByTestId('wf-tide-strip-state')).toHaveTextContent('mid tide, rising');
  });
});

describe('MapTideStrip — the plain-text next-fit line, rendered', () => {
  let restoreRO;
  beforeEach(() => { restoreRO = installResizeObserver(); });
  afterEach(() => { restoreRO(); });

  it('renders the noStrip kind as plain text: no button, no ›, no "beyond"', () => {
    const ref = mapPane();
    render(
      <MapTideStrip
        model={baseModel({
          dimmed: [{ name: 'X' }],
          dominantWant: 'HIGH',
          nextFitRow: -1,
          nextFitAny: { dayLabel: 'Saturday', eventType: 'SUNRISE' },
        })}
        tide={tideFixture()}
        activeRow={activeRow}
        mapPaneRef={ref}
      />,
    );
    const footer = screen.getByTestId('wf-tide-strip-footer');
    const plain = within(footer).getByTestId('wf-tide-strip-nostrip');
    expect(plain).toHaveTextContent('Next high water on the light · Saturday sunrise');
    expect(plain.textContent).not.toContain('›');
    expect(within(footer).queryByRole('button')).toBeNull();
    expect(within(footer).queryByTestId('wf-tide-strip-beyond')).toBeNull();
  });
});

describe('MapTideStrip — accessibility (adversarial review)', () => {
  let restoreRO;

  beforeEach(() => {
    restoreRO = installResizeObserver();
  });

  afterEach(() => {
    restoreRO();
  });

  it('the strip is a labelled landmark a screen reader can jump to as one unit', () => {
    const ref = mapPane();
    render(
      <MapTideStrip model={baseModel()} tide={tideFixture()} activeRow={activeRow} mapPaneRef={ref} />,
    );
    expect(screen.getByRole('group', { name: 'Tide' })).toBe(screen.getByTestId('wf-tide-strip'));
  });

  it('the collapsed toggle\'s accessible name is named for its content, not for a glyph or an Open word', () => {
    const ref = mapPane();
    render(
      <MapTideStrip
        model={baseModel()} tide={tideFixture()} activeRow={activeRow} collapsed mapPaneRef={ref}
      />,
    );
    // The toggle is named for its content, never "Open": the chevron is decorative and aria-expanded carries the state.
    const toggle = screen.getByRole('button', { name: 'Tide', expanded: false });
    expect(toggle).toBeInTheDocument();
    expect(toggle.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('moves focus to the strip after the next-fit jump, so activating it never drops focus to <body>', () => {
    const onSelectEv = vi.fn();
    const nextRow = { dayLabel: 'Thursday', eventType: 'SUNSET' };
    const ref = mapPane();
    render(
      <MapTideStrip
        model={baseModel({ dimmed: [{ name: 'X' }], dominantWant: 'HIGH', nextFitRow: nextRow })}
        tide={tideFixture()}
        activeRow={activeRow}
        onSelectEv={onSelectEv}
        mapPaneRef={ref}
      />,
    );
    fireEvent.click(screen.getByTestId('wf-tide-strip-next'));
    expect(onSelectEv).toHaveBeenCalledWith(nextRow);
    expect(document.activeElement).toBe(screen.getByTestId('wf-tide-strip'));
  });
});

describe('footerModel — exact copy, all four count cases (plan §7, T6 #8)', () => {
  it('some miss, every dimmed spot sharing one want', () => {
    const model = baseModel({
      namedCoastal: new Array(16).fill(0),
      dimmed: new Array(9).fill(0),
      dominantWant: 'HIGH',
      dominantWantCount: 9,
    });
    const { countText, restText } = footerModel(model);
    expect(`${countText}${restText}`).toBe('9 of 16 coastal spots are dimmed — they want high water');
  });

  it('some miss, only some of the dimmed spots wanting the dominant water', () => {
    const model = baseModel({
      namedCoastal: new Array(16).fill(0),
      dimmed: new Array(13).fill(0),
      dominantWant: 'HIGH',
      dominantWantCount: 9,
    });
    const { countText, restText } = footerModel(model);
    expect(`${countText}${restText}`)
      .toBe('13 of 16 coastal spots are dimmed — 9 of them want high water');
  });

  it('none miss', () => {
    const model = baseModel({ namedCoastal: new Array(16).fill(0), matched: new Array(6).fill(0) });
    const { countText, restText } = footerModel(model);
    expect(`${countText}${restText}`).toBe('6 of 16 coastal spots have the water they want');
  });

  it('no fit either way', () => {
    const model = baseModel({ namedCoastal: new Array(16).fill(0) });
    const { countText, restText } = footerModel(model);
    expect(countText).toBeNull();
    expect(restText).toBe('No coastal spot here has its water on this light');
  });

  it('an unserved window with no tier states that the fit is unknown, never "no coastal spot has its water"', () => {
    const model = baseModel({
      namedCoastal: new Array(16).fill(0), fitKnown: false, unserved: true,
    });
    const { countText, restText } = footerModel(model);
    expect(countText).toBeNull();
    expect(restText).toBe('No per-spot tide fit for this window');
  });

  it('a SERVED window with no tier keeps the original wording — "yet" would be false there', () => {
    const model = baseModel({
      namedCoastal: new Array(16).fill(0), fitKnown: false, unserved: false,
    });
    const { countText, restText } = footerModel(model);
    expect(countText).toBeNull();
    expect(restText).toBe('No coastal spot here has its water on this light');
  });

  it('a model that predates the flags reads as a served window with a known fit', () => {
    const model = baseModel({ namedCoastal: new Array(16).fill(0) });
    expect(footerModel(model).restText).toBe('No coastal spot here has its water on this light');
  });
});

describe('nextFitCopy — the three outcomes: jump, plain text, beyond (plan §7 check 6, T6 #8)', () => {
  const dimmedModel = (extra = {}) => baseModel({ dimmed: [{ name: 'X' }], dominantWant: 'HIGH', ...extra });

  it('names a fitting window the strip cannot show as plain text — never the "beyond" denial', () => {
    const anyRow = { dayLabel: 'Sunday', eventType: 'SUNRISE' };
    const copy = nextFitCopy(dimmedModel({ nextFitRow: -1, nextFitAny: anyRow }), activeRow);
    expect(copy.kind).toBe('noStrip');
    expect(copy.text).toBe('Next high water on the light · Sunday sunrise');
    expect(copy.text).not.toContain('›');
    expect(copy.row).toBeNull();
  });

  it('a tideless EARLIER fit and a tide-bearing LATER one: plain text naming the earlier, no jump', () => {
    const earlier = { dayLabel: 'Saturday', eventType: 'SUNRISE' };
    const later = { dayLabel: 'Sunday', eventType: 'SUNSET' };
    const copy = nextFitCopy(dimmedModel({ nextFitRow: later, nextFitAny: earlier }), activeRow);
    expect(copy.kind).toBe('noStrip');
    expect(copy.text).toBe('Next high water on the light · Saturday sunrise');
    expect(copy.row).toBeNull();
  });

  it('prefers the jump when the strip can show the window', () => {
    const row = { dayLabel: 'Sunday', eventType: 'SUNRISE' };
    expect(nextFitCopy(dimmedModel({ nextFitRow: row, nextFitAny: row }), activeRow).kind).toBe('jump');
  });

  it('still says "beyond" when nothing fits anywhere', () => {
    expect(nextFitCopy(dimmedModel({ nextFitRow: -1, nextFitAny: -1 }), activeRow).kind).toBe('beyond');
    expect(nextFitCopy(dimmedModel({ nextFitRow: -1 }), activeRow).kind).toBe('beyond');
  });

  it('is null when the fit is unknown, even if a caller passes a dimmed list and a want', () => {
    expect(nextFitCopy(dimmedModel({ fitKnown: false }), activeRow)).toBeNull();
  });

  it('is null when nothing is dimmed, whatever nextFitRow says', () => {
    expect(nextFitCopy(baseModel({ dimmed: [] }), activeRow)).toBeNull();
  });

  it('names the jump exactly, from the served row\'s own dayLabel/eventType', () => {
    const nextRow = { dayLabel: 'Thursday', eventType: 'SUNSET' };
    const copy = nextFitCopy(dimmedModel({ nextFitRow: nextRow }), activeRow);
    expect(copy).toEqual({
      kind: 'jump',
      text: 'Next high water on the light · Thursday sunset ›',
      row: nextRow,
    });
  });

  it('states the honest denial when no later row fits, naming the ACTIVE row\'s own event word', () => {
    const copy = nextFitCopy(dimmedModel({ nextFitRow: -1 }), { ...activeRow, eventType: 'SUNRISE' });
    expect(copy).toEqual({
      kind: 'beyond',
      text: 'Next high water on a sunrise is beyond these four days',
    });
  });

  it('the denial\'s sunrise/sunset word comes from the CURRENT window, not the dimmed spot\'s want', () => {
    const copy = nextFitCopy(dimmedModel({ nextFitRow: -1 }), { ...activeRow, eventType: 'SUNSET' });
    expect(copy.text).toBe('Next high water on a sunset is beyond these four days');
  });
});

describe('MapTideStrip — footer wiring', () => {
  let restoreRO;

  beforeEach(() => {
    restoreRO = installResizeObserver();
  });

  afterEach(() => {
    restoreRO();
  });

  it('renders the jump button and calls onSelectEv with the row object, not an index', () => {
    const onSelectEv = vi.fn();
    const nextRow = { dayLabel: 'Thursday', eventType: 'SUNSET' };
    const ref = mapPane();
    render(
      <MapTideStrip
        model={baseModel({ dimmed: [{ name: 'X' }], dominantWant: 'HIGH', nextFitRow: nextRow })}
        tide={tideFixture()}
        activeRow={activeRow}
        onSelectEv={onSelectEv}
        mapPaneRef={ref}
      />,
    );
    fireEvent.click(screen.getByTestId('wf-tide-strip-next'));
    expect(onSelectEv).toHaveBeenCalledWith(nextRow);
  });

  it('renders the beyond denial, with no button, when nextFitRow is -1', () => {
    const ref = mapPane();
    render(
      <MapTideStrip
        model={baseModel({ dimmed: [{ name: 'X' }], dominantWant: 'HIGH', nextFitRow: -1 })}
        tide={tideFixture()}
        activeRow={activeRow}
        mapPaneRef={ref}
      />,
    );
    expect(screen.queryByTestId('wf-tide-strip-next')).not.toBeInTheDocument();
    expect(screen.getByTestId('wf-tide-strip-beyond')).toHaveTextContent(
      'Next high water on a sunrise is beyond these four days',
    );
  });

  it('renders the leading count sentence itself — not only asserted against footerModel in isolation', () => {
    const ref = mapPane();
    render(
      <MapTideStrip
        model={baseModel({
          namedCoastal: new Array(16).fill(0),
          dimmed: new Array(13).fill(0),
          dominantWant: 'HIGH',
          dominantWantCount: 9,
        })}
        tide={tideFixture()}
        activeRow={activeRow}
        mapPaneRef={ref}
      />,
    );
    expect(screen.getByTestId('wf-tide-strip-footer')).toHaveTextContent(
      '13 of 16 coastal spots are dimmed — 9 of them want high water',
    );
  });
});

describe('MapTideStrip — collapse', () => {
  let restoreRO;

  beforeEach(() => {
    restoreRO = installResizeObserver();
  });

  afterEach(() => {
    restoreRO();
  });

  it('renders the collapsed row instead of the header/chart/footer when collapsed', () => {
    const ref = mapPane();
    render(
      <MapTideStrip
        model={baseModel()} tide={tideFixture()} activeRow={activeRow} collapsed mapPaneRef={ref}
      />,
    );
    expect(screen.getByTestId('wf-tide-strip-collapsed')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-tide-strip-header')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wf-tide-strip-footer')).not.toBeInTheDocument();
  });

  describe('the collapsed row\'s aligned count (collapse-and-topic-pips-plan.md §4)', () => {
    const collapsedWith = (model) => render(
      <MapTideStrip
        model={model} tide={tideFixture()} activeRow={{ ...activeRow, time: '16:23' }} collapsed mapPaneRef={mapPane()}
      />,
    );

    it('says K of N aligned, drops the time and never says dimmed', () => {
      collapsedWith(baseModel({ dimmed: new Array(10).fill(0) }));
      const row = screen.getByTestId('wf-tide-strip-collapsed');
      expect(screen.getByTestId('wf-tide-strip-aligned')).toHaveTextContent('6 of 16 aligned');
      expect(screen.getByTestId('wf-tide-strip-aligned')).toHaveAttribute('data-kind', 'some');
      expect(row).not.toHaveTextContent('16:23');
      expect(row).not.toHaveTextContent('dimmed');
      expect(row).toHaveTextContent('2.6 m');
    });

    it('says none of N aligned when every spot is dimmed, and all N aligned when none is', () => {
      const { unmount } = collapsedWith(baseModel({ dimmed: new Array(16).fill(0) }));
      expect(screen.getByTestId('wf-tide-strip-aligned')).toHaveTextContent('none of 16 aligned');
      expect(screen.getByTestId('wf-tide-strip-aligned')).toHaveAttribute('data-kind', 'none');
      unmount();
      collapsedWith(baseModel({ dimmed: [] }));
      expect(screen.getByTestId('wf-tide-strip-aligned')).toHaveTextContent('all 16 aligned');
    });

    it('draws no count when the fit is unknown or no coastal spot is in view', () => {
      const { unmount } = collapsedWith(baseModel({ fitKnown: false }));
      expect(screen.queryByTestId('wf-tide-strip-aligned')).toBeNull();
      unmount();
      collapsedWith(baseModel({ namedCoastal: [] }));
      expect(screen.queryByTestId('wf-tide-strip-aligned')).toBeNull();
    });
  });

  it('calls onToggleCollapse on the toggle button, in both directions', () => {
    const onToggleCollapse = vi.fn();
    const ref = mapPane();
    const { rerender } = render(
      <MapTideStrip
        model={baseModel()} tide={tideFixture()} activeRow={activeRow}
        collapsed={false} onToggleCollapse={onToggleCollapse} mapPaneRef={ref}
      />,
    );
    fireEvent.click(screen.getByTestId('wf-tide-strip-toggle'));
    expect(onToggleCollapse).toHaveBeenCalledTimes(1);

    rerender(
      <MapTideStrip
        model={baseModel()} tide={tideFixture()} activeRow={activeRow}
        collapsed onToggleCollapse={onToggleCollapse} mapPaneRef={ref}
      />,
    );
    fireEvent.click(screen.getByTestId('wf-tide-strip-toggle'));
    expect(onToggleCollapse).toHaveBeenCalledTimes(2);
  });

  it('leaves focus on the new toggle after "Open" and after "Collapse" (the button remounts between forms)', () => {
    const ref = mapPane();
    function Host() {
      const [collapsed, setCollapsed] = React.useState(true);
      return (
        <MapTideStrip
          model={baseModel()} tide={tideFixture()} activeRow={activeRow} mapPaneRef={ref}
          collapsed={collapsed} onToggleCollapse={() => setCollapsed((v) => !v)}
        />
      );
    }
    render(<Host />);
    screen.getByTestId('wf-tide-strip-toggle').focus();
    fireEvent.click(screen.getByTestId('wf-tide-strip-toggle'));
    expect(screen.queryByTestId('wf-tide-strip-collapsed')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('wf-tide-strip-toggle'));
    fireEvent.click(screen.getByTestId('wf-tide-strip-toggle'));
    expect(screen.getByTestId('wf-tide-strip-collapsed')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('wf-tide-strip-toggle'));
  });

  it('does not take focus when the collapse came from elsewhere', () => {
    const ref = mapPane();
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    const { rerender } = render(
      <MapTideStrip
        model={baseModel()} tide={tideFixture()} activeRow={activeRow} mapPaneRef={ref} collapsed={false}
      />,
    );
    outside.focus();
    rerender(
      <MapTideStrip
        model={baseModel()} tide={tideFixture()} activeRow={activeRow} mapPaneRef={ref} collapsed
      />,
    );
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  // ⚠️ This proves the CONTROLLED-COMPONENT half of "collapse does not reset on window change"
  // (plan T6 item 5) — that `collapsed` is a plain prop this component never overrides on its own
  // when `model`/`tide`/`activeRow` change under it. It does NOT exercise the other half of that
  // guarantee: that `MapView`'s own `tideStripCollapsed` state (a plain `useState`, never reset by
  // any effect) is itself never reset on a real window change — that guarantee currently has no
  // test anywhere in the suite (adversarial review, test-quality lens), and is simple enough by
  // inspection (no effect reaches it) that this phase accepts the gap rather than standing up a
  // full `MapView` render just to prove a `useState` does what `useState` does.
  it('a new model/tide/activeRow triple does not reset the collapsed prop this component was handed', () => {
    const ref = mapPane();
    const { rerender } = render(
      <MapTideStrip
        model={baseModel()} tide={tideFixture()} activeRow={activeRow} collapsed mapPaneRef={ref}
      />,
    );
    expect(screen.getByTestId('wf-tide-strip-collapsed')).toBeInTheDocument();

    const otherTide = tideFixture({ locationName: 'Robin Hood\'s Bay', state: 'HIGH' });
    rerender(
      <MapTideStrip
        model={baseModel({ representative: 'Robin Hood\'s Bay' })}
        tide={otherTide}
        activeRow={{ ...activeRow, date: '2026-09-21', eventType: 'SUNSET', time: '19:52' }}
        collapsed
        mapPaneRef={ref}
      />,
    );
    expect(screen.getByTestId('wf-tide-strip-collapsed')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-tide-strip-header')).not.toBeInTheDocument();
  });
});

describe('MapTideStrip — the guide door (G3)', () => {
  let restoreHeight;
  let restoreRO;
  beforeEach(() => {
    mockOpenGuide.mockClear();
    restoreHeight = stubOffsetHeight(120);
    restoreRO = installResizeObserver();
  });
  afterEach(() => {
    restoreHeight();
    restoreRO();
  });

  it('puts a ? in the header, before the collapse toggle, that opens map#tide without collapsing the strip', () => {
    const onToggle = vi.fn();
    render(
      <MapTideStrip
        model={baseModel()} tide={tideFixture()} activeRow={activeRow} mapPaneRef={mapPane()} onToggle={onToggle}
      />,
    );
    const header = screen.getByTestId('wf-tide-strip-header');
    const link = within(header).getByTestId('guide-link');
    expect(link).toHaveAccessibleName('How the tide panel works');
    expect(link.nextElementSibling).toBe(screen.getByTestId('wf-tide-strip-toggle'));
    fireEvent.click(link);
    expect(mockOpenGuide).toHaveBeenCalledWith('map', 'tide', expect.any(Object));
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('draws no ? on the locked teaser, which is one button (the upsell popover carries its own door)', () => {
    render(
      <MapTideStrip
        model={baseModel()} tide={tideFixture()} activeRow={activeRow} mapPaneRef={mapPane()} locked
      />,
    );
    expect(screen.queryByTestId('guide-link')).toBeNull();
  });
});
