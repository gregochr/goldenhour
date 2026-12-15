/**
 * The tide strip's own behaviours that the component-level pins leave open: its effects (refocus, height
 * report, teaser-gone), the exported pieces' defaults, the copy branches of the footer, and the declared
 * prop types. Complements `MapTideStrip.test.jsx` rather than repeating it.
 */
import React, { useState } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import PropTypes from 'prop-types';
import MapTideStrip, {
  TideDayChart, TideStripFooter, footerModel, nextFitCopy, statePhrase,
} from '../components/map/MapTideStrip.jsx';
import { LockedTideRow, CollapsedTideRow } from '../components/map/MapTideStripParts.jsx';
import { curvePaths, hasNightPositions, isDotPlaceable } from '../components/map/mapTideStripModel.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

const TIDE = {
  state: 'MID',
  direction: 'RISING',
  heightAtWindow: '2.6 m',
  curve: [0, 0.5, 1],
  windowPosition: 0.5,
  windowLevel: 0.5,
};
const MODEL = {
  visible: true, namedCoastal: [{}, {}], dimmed: [], matched: [], nextFitRow: -1,
};

let observers;
let originalRO;
let originalHeight;

beforeEach(() => {
  observers = [];
  originalRO = global.ResizeObserver;
  global.ResizeObserver = class {
    constructor(cb) { this.cb = cb; this.disconnected = false; observers.push(this); }

    observe(el) { this.target = el; }

    disconnect() { this.disconnected = true; }
  };
  originalHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 61.4 });
});

afterEach(() => {
  global.ResizeObserver = originalRO;
  if (originalHeight) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', originalHeight);
  else delete HTMLElement.prototype.offsetHeight;
  vi.restoreAllMocks();
});

function pane() {
  return { current: document.createElement('div') };
}

/** Records uncaught errors a React event handler reports, so a handler that throws fails the test. */
function trackWindowErrors() {
  const errors = [];
  const onError = (event) => { event.preventDefault(); errors.push(event.message); };
  window.addEventListener('error', onError);
  return { errors, stop: () => window.removeEventListener('error', onError) };
}

describe('the strip root', () => {
  it('is a focus target that is not in the tab order', () => {
    render(<MapTideStrip model={MODEL} tide={TIDE} />);
    expect(screen.getByRole('group', { name: 'Tide' })).toHaveAttribute('tabindex', '-1');
  });

  it('draws nothing when the model is hidden', () => {
    render(<MapTideStrip model={{ ...MODEL, visible: false }} tide={TIDE} />);
    expect(screen.queryByRole('group', { name: 'Tide' })).toBeNull();
  });
});

describe('height report', () => {
  it('reports the rounded height on mount and null on unmount', () => {
    const onHeightChange = vi.fn();
    const { unmount } = render(
      <MapTideStrip model={MODEL} tide={TIDE} mapPaneRef={pane()} onHeightChange={onHeightChange} />,
    );
    expect(onHeightChange.mock.calls).toStrictEqual([[61]]);
    expect(observers).toHaveLength(1);
    expect(observers[0].target).toBe(screen.getByRole('group', { name: 'Tide' }));
    unmount();
    expect(onHeightChange.mock.calls).toStrictEqual([[61], [null]]);
    expect(observers[0].disconnected).toBe(true);
  });

  it('reports again when the observed size changes', () => {
    const onHeightChange = vi.fn();
    render(<MapTideStrip model={MODEL} tide={TIDE} mapPaneRef={pane()} onHeightChange={onHeightChange} />);
    observers[0].cb();
    expect(onHeightChange.mock.calls).toStrictEqual([[61], [61]]);
  });

  it('observes nothing without a pane ref', () => {
    const onHeightChange = vi.fn();
    render(<MapTideStrip model={MODEL} tide={TIDE} onHeightChange={onHeightChange} />);
    expect(observers).toHaveLength(0);
    expect(onHeightChange).not.toHaveBeenCalled();
  });

  it('observes nothing while the pane ref is still empty', () => {
    const onHeightChange = vi.fn();
    render(
      <MapTideStrip model={MODEL} tide={TIDE} mapPaneRef={{ current: null }} onHeightChange={onHeightChange} />,
    );
    expect(observers).toHaveLength(0);
    expect(onHeightChange).not.toHaveBeenCalled();
  });

  it('observes nothing where there is no ResizeObserver', () => {
    global.ResizeObserver = undefined;
    const onHeightChange = vi.fn();
    render(<MapTideStrip model={MODEL} tide={TIDE} mapPaneRef={pane()} onHeightChange={onHeightChange} />);
    expect(onHeightChange).not.toHaveBeenCalled();
  });

  it('measures without a callback to report to', () => {
    render(<MapTideStrip model={MODEL} tide={TIDE} mapPaneRef={pane()} />);
    expect(() => observers[0].cb()).not.toThrow();
  });

  it('reports null when the strip stops being visible', () => {
    const onHeightChange = vi.fn();
    const mapPaneRef = pane();
    const { rerender } = render(
      <MapTideStrip model={MODEL} tide={TIDE} mapPaneRef={mapPaneRef} onHeightChange={onHeightChange} />,
    );
    rerender(
      <MapTideStrip model={{ ...MODEL, visible: false }} tide={TIDE} mapPaneRef={mapPaneRef} onHeightChange={onHeightChange} />,
    );
    expect(onHeightChange.mock.calls).toStrictEqual([[61], [null]]);
  });
});

describe('focus after the toggle remounts it', () => {
  function Host({ onToggleCollapse = undefined, flip = undefined }) {
    const [collapsed, setCollapsed] = useState(false);
    const [hidden, setHidden] = useState(false);
    const [locked, setLocked] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setCollapsed((c) => !c)}>Flip from outside</button>
        <MapTideStrip
        model={{ ...MODEL, visible: !hidden }}
        tide={TIDE}
        collapsed={collapsed}
        locked={locked}
        onToggleCollapse={() => {
          onToggleCollapse?.();
          if (flip === 'hide') setHidden(true);
          else if (flip === 'lock') setLocked(true);
          else setCollapsed((c) => !c);
        }}
        />
      </>
    );
  }

  it('does not steal focus on mount', () => {
    render(<Host />);
    expect(document.body).toHaveFocus();
  });

  it('focuses the new toggle without scrolling after collapsing', () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Tide' }));
    expect(focus).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(screen.getByRole('button', { name: 'Tide' })).toHaveFocus();
  });

  it('collapses without a toggle handler of its own', () => {
    const watch = trackWindowErrors();
    render(<MapTideStrip model={MODEL} tide={TIDE} />);
    fireEvent.click(screen.getByRole('button', { name: 'Tide' }));
    watch.stop();
    expect(watch.errors).toStrictEqual([]);
  });

  it('finds no toggle to focus when the strip locked itself and is then collapsed from outside', () => {
    render(<Host flip="lock" />);
    fireEvent.click(screen.getByRole('button', { name: 'Tide' }));
    expect(() => fireEvent.click(screen.getByRole('button', { name: 'Flip from outside' }))).not.toThrow();
    expect(screen.getByRole('button', { name: 'Tide at this light: mid tide, rising. Pro' })).toBeInTheDocument();
  });

  it('survives the strip hiding itself in response to the toggle', () => {
    render(<Host flip="hide" />);
    fireEvent.click(screen.getByRole('button', { name: 'Tide' }));
    expect(screen.queryByRole('group', { name: 'Tide' })).toBeNull();
  });

  it('survives the strip locking itself in response to the toggle', () => {
    render(<Host flip="lock" />);
    fireEvent.click(screen.getByRole('button', { name: 'Tide' }));
    expect(screen.getByRole('button', { name: 'Tide at this light: mid tide, rising. Pro' })).toBeInTheDocument();
  });
});

describe('the teaser-gone notice', () => {
  const locked = { locked: true, model: MODEL, tide: TIDE };

  it('stays quiet while the teaser was never shown', () => {
    const onTeaserGone = vi.fn();
    const { unmount } = render(<MapTideStrip model={MODEL} tide={TIDE} onTeaserGone={onTeaserGone} />);
    unmount();
    expect(onTeaserGone).not.toHaveBeenCalled();
  });

  it('stays quiet while the teaser stays shown', () => {
    const onTeaserGone = vi.fn();
    const { rerender } = render(<MapTideStrip {...locked} onTeaserGone={onTeaserGone} />);
    rerender(<MapTideStrip {...locked} onTeaserGone={onTeaserGone} />);
    expect(onTeaserGone).not.toHaveBeenCalled();
  });

  it('fires once when the teaser stops being shown', () => {
    const onTeaserGone = vi.fn();
    const { rerender } = render(<MapTideStrip {...locked} onTeaserGone={onTeaserGone} />);
    rerender(<MapTideStrip {...locked} model={{ ...MODEL, visible: false }} onTeaserGone={onTeaserGone} />);
    expect(onTeaserGone).toHaveBeenCalledTimes(1);
    rerender(<MapTideStrip {...locked} model={{ ...MODEL, visible: false }} onTeaserGone={onTeaserGone} />);
    expect(onTeaserGone).toHaveBeenCalledTimes(1);
  });

  it('fires when the teaser unmounts while shown', () => {
    const onTeaserGone = vi.fn();
    const { unmount } = render(<MapTideStrip {...locked} onTeaserGone={onTeaserGone} />);
    unmount();
    expect(onTeaserGone).toHaveBeenCalledTimes(1);
  });

  it('does not fire when the teaser only appears', () => {
    const onTeaserGone = vi.fn();
    const { rerender } = render(<MapTideStrip model={MODEL} tide={TIDE} onTeaserGone={onTeaserGone} />);
    rerender(<MapTideStrip {...locked} onTeaserGone={onTeaserGone} />);
    expect(onTeaserGone).not.toHaveBeenCalled();
  });

  it('calls the latest handler, not the one from when the teaser appeared', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<MapTideStrip {...locked} onTeaserGone={first} />);
    rerender(<MapTideStrip {...locked} onTeaserGone={second} />);
    rerender(<MapTideStrip {...locked} model={{ ...MODEL, visible: false }} onTeaserGone={second} />);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('goes away quietly without a handler', () => {
    const { rerender, unmount } = render(<MapTideStrip {...locked} />);
    expect(() => rerender(<MapTideStrip {...locked} model={{ ...MODEL, visible: false }} />)).not.toThrow();
    expect(() => unmount()).not.toThrow();
  });

  it('unmounts without a handler while the teaser is shown', () => {
    const { unmount } = render(<MapTideStrip {...locked} />);
    expect(() => unmount()).not.toThrow();
  });
});

describe('TideDayChart defaults', () => {
  it('is the short viewBox without the tall class unless asked', () => {
    render(<TideDayChart tide={TIDE} />);
    expect(screen.getByTestId('wf-tide-strip-svg')).toHaveAttribute('viewBox', '0 0 1000 32');
    expect(screen.getByTestId('wf-tide-strip-chart').parentElement).toHaveAttribute('class', 'wf-tide-strip-body');
  });

  it('is the tall viewBox with the tall class when asked', () => {
    render(<TideDayChart tide={TIDE} tall />);
    expect(screen.getByTestId('wf-tide-strip-svg')).toHaveAttribute('viewBox', '0 0 1000 92');
    expect(screen.getByTestId('wf-tide-strip-chart').parentElement)
      .toHaveAttribute('class', 'wf-tide-strip-body wf-tide-strip-body-tall');
  });

  it('draws only the svg and the dot for a tide with no extremes and no sun times', () => {
    render(<TideDayChart tide={{ ...TIDE, heightAtWindow: '' }} />);
    const chart = screen.getByTestId('wf-tide-strip-chart');
    expect(Array.from(chart.children).map((c) => c.tagName)).toStrictEqual(['svg', 'SPAN']);
  });

  it('draws the served extremes inside the chart', () => {
    render(<TideDayChart tide={{ ...TIDE, heightAtWindow: '', extremes: [{ kind: 'HW', time: '08:47', position: 0.4 }] }} />);
    expect(screen.getByTestId('wf-tide-strip-chart').children).toHaveLength(3);
    expect(screen.getByText('08:47').parentElement).toHaveStyle({ left: '40%' });
  });

  it('draws nothing for a tide without a curve', () => {
    const { container } = render(<TideDayChart tide={{ ...TIDE, curve: [0.5] }} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('the footer', () => {
  const noTier = {
    namedCoastal: [{}], dimmed: [], matched: [], fitKnown: false,
  };

  it('says no coastal spot has its water when no curve flag is passed (the curve is assumed served)', () => {
    render(<TideStripFooter model={noTier} />);
    expect(screen.getByTestId('wf-tide-strip-footer')).toHaveTextContent('No coastal spot here has its water on this light');
  });

  it('says there is no per-spot fit when the curve is withheld', () => {
    render(<TideStripFooter model={noTier} hasCurve={false} />);
    expect(screen.getByTestId('wf-tide-strip-footer')).toHaveTextContent('No per-spot tide fit for this window');
  });

  it('draws no bold count when there is no count', () => {
    render(<TideStripFooter model={noTier} />);
    expect(screen.getByTestId('wf-tide-strip-footer').getElementsByTagName('b')).toHaveLength(0);
  });

  it('bolds the count when there is one', () => {
    render(<TideStripFooter model={{ ...MODEL, matched: [{}, {}] }} />);
    expect(screen.getByTestId('wf-tide-strip-footer').getElementsByTagName('b')).toHaveLength(1);
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
  });

  const dimmedModel = {
    namedCoastal: [{}, {}, {}],
    dimmed: [{}],
    matched: [],
    dominantWant: 'LOW',
    dominantWantCount: 1,
    nextFitRow: { dayLabel: 'Wed', eventType: 'SUNRISE' },
  };

  it('jumps with focus first, then the row', () => {
    const calls = [];
    render(
      <TideStripFooter
        model={dimmedModel}
        focusAfterJump={() => calls.push('focus')}
        onSelectEv={(row) => calls.push(row)}
      />,
    );
    fireEvent.click(screen.getByTestId('wf-tide-strip-next'));
    expect(calls).toStrictEqual(['focus', dimmedModel.nextFitRow]);
  });

  it('jumps without a focus target', () => {
    const onSelectEv = vi.fn();
    const watch = trackWindowErrors();
    render(<TideStripFooter model={dimmedModel} onSelectEv={onSelectEv} />);
    fireEvent.click(screen.getByTestId('wf-tide-strip-next'));
    watch.stop();
    expect(watch.errors).toStrictEqual([]);
    expect(onSelectEv).toHaveBeenCalledWith(dimmedModel.nextFitRow);
  });

  it('jumps without a row handler', () => {
    const focusAfterJump = vi.fn();
    const watch = trackWindowErrors();
    render(<TideStripFooter model={dimmedModel} focusAfterJump={focusAfterJump} />);
    fireEvent.click(screen.getByTestId('wf-tide-strip-next'));
    watch.stop();
    expect(watch.errors).toStrictEqual([]);
    expect(focusAfterJump).toHaveBeenCalledTimes(1);
  });
});

describe('the locked row without a handler', () => {
  it('presses without throwing', () => {
    const watch = trackWindowErrors();
    render(<LockedTideRow tide={TIDE} />);
    fireEvent.click(screen.getByRole('button'));
    watch.stop();
    expect(watch.errors).toStrictEqual([]);
  });
});

describe('the collapsed row chevron', () => {
  it('points up while closed', () => {
    render(<CollapsedTideRow model={MODEL} tide={TIDE} onToggle={() => {}} />);
    const chevron = screen.getByRole('button', { name: 'Tide' }).firstElementChild;
    expect(chevron).toHaveClass('wf-chev--up');
    expect(chevron).not.toHaveClass('wf-chev--open');
  });
});

describe('footerModel defaults', () => {
  const base = {
    namedCoastal: [{}, {}], dimmed: [], matched: [], dominantWant: undefined, dominantWantCount: 0,
  };

  it('treats the fit as known unless told otherwise', () => {
    expect(footerModel({ ...base, unserved: true, dimmed: [{}], dominantWant: 'LOW', dominantWantCount: 1 }))
      .toStrictEqual({ countText: '1 of 2', restText: ' coastal spots are dimmed — they want low water' });
  });

  it('treats the row as served unless told otherwise', () => {
    expect(footerModel({ ...base, fitKnown: false, hasCurve: true }))
      .toStrictEqual({ countText: null, restText: 'No coastal spot here has its water on this light' });
  });

  it('treats the curve as served unless told otherwise', () => {
    expect(footerModel({ ...base, fitKnown: false }))
      .toStrictEqual({ countText: null, restText: 'No coastal spot here has its water on this light' });
  });

  it('gives the no-fit sentence for an unserved row with no known fit', () => {
    expect(footerModel({ ...base, fitKnown: false, unserved: true }))
      .toStrictEqual({ countText: null, restText: 'No per-spot tide fit for this window' });
  });
});

describe('nextFitCopy', () => {
  const row = { dayLabel: 'Wed', eventType: 'SUNRISE' };
  const other = { dayLabel: 'Thu', eventType: 'SUNSET' };
  const dimmed = { namedCoastal: [{}], dimmed: [{}], matched: [], dominantWant: 'HIGH' };

  it('is null when the fit is not known', () => {
    expect(nextFitCopy({ ...dimmed, fitKnown: false, nextFitRow: row }, null)).toBeNull();
  });

  it('is null when nothing is dimmed', () => {
    expect(nextFitCopy({ ...dimmed, dimmed: [], nextFitRow: row }, null)).toBeNull();
  });

  it('is null when there is no dominant want', () => {
    expect(nextFitCopy({ ...dimmed, dominantWant: undefined, nextFitRow: row }, null)).toBeNull();
  });

  it('jumps to the tide-bearing row when it is also the earliest', () => {
    expect(nextFitCopy({ ...dimmed, nextFitRow: row, nextFitAny: row }, null)).toStrictEqual({
      kind: 'jump', text: 'Next high water on the light · Wed sunrise ›', row,
    });
  });

  it('names an earlier fit the strip cannot show as plain text', () => {
    expect(nextFitCopy({ ...dimmed, nextFitRow: other, nextFitAny: row }, null)).toStrictEqual({
      kind: 'noStrip', text: 'Next high water on the light · Wed sunrise', row: null,
    });
  });

  it('names a fit with no tide row at all as plain text', () => {
    expect(nextFitCopy({ ...dimmed, nextFitRow: -1, nextFitAny: row }, null)).toStrictEqual({
      kind: 'noStrip', text: 'Next high water on the light · Wed sunrise', row: null,
    });
  });

  it('falls back to the tide-bearing row when no earliest is served', () => {
    expect(nextFitCopy({ ...dimmed, nextFitRow: row }, null)).toStrictEqual({
      kind: 'jump', text: 'Next high water on the light · Wed sunrise ›', row,
    });
  });

  it('denies the fit beyond the horizon in the on-screen window words', () => {
    expect(nextFitCopy({ ...dimmed, nextFitRow: -1, nextFitAny: -1 }, { eventType: 'SUNRISE' })).toStrictEqual({
      kind: 'beyond', text: 'Next high water on a sunrise is beyond these four days',
    });
  });

  it('denies the fit when both rows are null', () => {
    expect(nextFitCopy({ ...dimmed, nextFitRow: null, nextFitAny: null }, { eventType: 'SUNSET' })).toStrictEqual({
      kind: 'beyond', text: 'Next high water on a sunset is beyond these four days',
    });
  });

  it('denies the fit when there is no window on screen', () => {
    expect(nextFitCopy({ ...dimmed, nextFitRow: -1 }, null)).toStrictEqual({
      kind: 'beyond', text: 'Next high water on a sunset is beyond these four days',
    });
  });
});

describe('statePhrase', () => {
  it('joins the state and direction', () => {
    expect(statePhrase({ state: 'HIGH', direction: 'FALLING' })).toBe('high water, falling');
  });

  it('is the state alone without a direction', () => {
    expect(statePhrase({ state: 'LOW' })).toBe('low water');
  });

  it('is the direction alone without a state', () => {
    expect(statePhrase({ direction: 'RISING' })).toBe('rising');
  });

  it('is empty for neither or no tide', () => {
    expect(statePhrase({})).toBe('');
    expect(statePhrase(null)).toBe('');
  });
});

describe('model steps at their boundaries', () => {
  it('draws a line for exactly two samples', () => {
    expect(curvePaths([0, 1], 32).path).toBe('M0.0 26.00 L1000.0 6.00');
  });

  it('needs the sunset position as well as the sunrise position', () => {
    expect(hasNightPositions({ sunrisePosition: 0.2, sunsetPosition: undefined })).toBe(false);
  });

  it('needs the level as well as the position', () => {
    expect(isDotPlaceable({ windowPosition: 0.4, windowLevel: undefined })).toBe(false);
  });
});

describe('declared prop types', () => {
  /**
   * Runs the declared checks (React 19 no longer does) and counts the failures they print. The modules are
   * loaded fresh inside the test: their `propTypes` are assigned at import, so only an import made while this
   * test runs executes that code under it (a module loaded before the first test would be covered by none).
   */
  async function failuresFor(name, pick, props) {
    vi.resetModules();
    const strip = await import('../components/map/MapTideStrip.jsx');
    const parts = await import('../components/map/MapTideStripParts.jsx');
    const Component = pick({ ...strip, ...parts, MapTideStrip: strip.default });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    PropTypes.checkPropTypes(Component.propTypes, props, 'prop', name);
    const count = spy.mock.calls.length;
    spy.mockRestore();
    return count;
  }

  const cases = [
    ['TideStripHeader', 'TideStripHeader', { tide: 'x' }],
    ['TideStripHeader.toggle', 'TideStripHeader', { tide: {}, onToggleCollapse: 'x' }],
    ['TideDayChart', 'TideDayChart', { tide: 'x' }],
    ['TideDayChart.sunrise', 'TideDayChart', { sunriseTime: 1 }],
    ['TideDayChart.sunset', 'TideDayChart', { sunsetTime: 1 }],
    ['TideDayChart.tall', 'TideDayChart', { tall: 'x' }],
    ['TideStripFooter', 'TideStripFooter', { model: 'x' }],
    ['TideStripFooter.row', 'TideStripFooter', { model: { nextFitRow: 'x' } }],
    ['TideStripFooter.any', 'TideStripFooter', { model: { nextFitAny: 'x' } }],
    ['TideStripFooter.dimmed', 'TideStripFooter', { model: { dimmed: 'x' } }],
    ['TideStripFooter.curve', 'TideStripFooter', { model: {}, hasCurve: 'x' }],
    ['TideStripFooter.active', 'TideStripFooter', { model: {}, activeRow: 'x' }],
    ['MapTideStrip', 'MapTideStrip', { tide: 'x' }],
    ['MapTideStrip.model', 'MapTideStrip', { model: 'x' }],
    ['MapTideStrip.row', 'MapTideStrip', { model: { nextFitRow: 'x' } }],
    ['MapTideStrip.any', 'MapTideStrip', { model: { nextFitAny: 'x' } }],
    ['MapTideStrip.locked', 'MapTideStrip', { locked: 'x' }],
    ['MapTideStrip.upsellId', 'MapTideStrip', { upsellId: 1 }],
    ['TideBands', 'TideBands', { tide: 'x' }],
    ['TideNightShade', 'TideNightShade', { tide: 'x', vbHeight: 32 }],
    ['TideSunLines', 'TideSunLines', { tide: 'x', vbHeight: 32 }],
    ['TideSvg', 'TideSvg', { tide: {}, hasNight: true, path: '', areaPath: '', vbHeight: 'x' }],
    ['TideSunLabels', 'TideSunLabels', { tide: {}, hasNight: true, sunriseTime: 1 }],
    ['TideExtremes', 'TideExtremes', { extremes: 'x' }],
    ['TideLightDot', 'TideLightDot', { tide: 'x' }],
    ['LockedTideRow', 'LockedTideRow', { tide: 'x' }],
    ['LockedTideRow.id', 'LockedTideRow', { tide: {}, upsellId: 1 }],
    ['CollapsedTideRow', 'CollapsedTideRow', { model: {}, tide: {}, onToggle: 'x' }],
  ];

  it.each(cases)('rejects a wrong %s prop', async (name, key, props) => {
    expect(await failuresFor(name, (all) => all[key], props)).toBe(1);
  });

  it('accepts a served strip', async () => {
    expect(await failuresFor('MapTideStrip.ok', (all) => all.MapTideStrip, { model: MODEL, tide: TIDE })).toBe(0);
  });

  it('accepts a row object or a number for either next-fit field on the strip', async () => {
    const model = { ...MODEL, nextFitRow: {}, nextFitAny: -1 };
    expect(await failuresFor('MapTideStrip.rows', (all) => all.MapTideStrip, { model })).toBe(0);
    const other = { ...MODEL, nextFitRow: -1, nextFitAny: {} };
    expect(await failuresFor('MapTideStrip.rows2', (all) => all.MapTideStrip, { model: other })).toBe(0);
  });

  it('accepts a row object or a number for either next-fit field on the footer', async () => {
    const model = { nextFitRow: {}, nextFitAny: -1 };
    expect(await failuresFor('TideStripFooter.rows', (all) => all.TideStripFooter, { model })).toBe(0);
    const other = { nextFitRow: -1, nextFitAny: {} };
    expect(await failuresFor('TideStripFooter.rows2', (all) => all.TideStripFooter, { model: other })).toBe(0);
  });
});
