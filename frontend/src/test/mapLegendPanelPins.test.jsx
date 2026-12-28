/** Pins for MapLegendPanel, written before its split (frontend-debt-plan.md, batch V1). */
import React, { StrictMode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import MapLegendPanel from '../components/map/MapLegendPanel.jsx';
import { FIT_ROOM_PROPERTY } from '../hooks/useFitToFrame.js';
import { picksNoteText } from '../utils/pickGeography.js';
import { attrsOf, outlineOf } from './domPins.js';
import { VERDICT_WORDS } from '../utils/verdictWords.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);
let mockStatus = { state: null, openSubRegions: null };
vi.mock('../context/SubRegionStatusContext.jsx', () => ({ useSubRegionStatus: () => mockStatus }));

const COLOUR_KEY = {
  label: 'sky colour', aurora: false, low: 'poor', high: 'worth it', gradient: 'linear-gradient(red, blue)',
};
const COUNTS = {
  activeMapEvent: null,
  counts: { noPicks: false, scopedOwnCount: 3, scopeOwnCount: 3, scopedRatedCount: 3, standFooterCount: 0 },
};
const PICKS_NONE = { allowed: 0, total: 6 };
const PICKS_SOME = { allowed: 2, total: 6 };
const UNSCORED = { windowUnscored: true, unscoredLineShown: true, unscoredLineText: 'not scored yet' };

const view = (props = {}) => (
  <MapLegendPanel
    open
    onOpenChange={vi.fn()}
    handoverFraction={0}
    ringsEnabled
    onToggleRings={vi.fn()}
    hasHome
    countsProps={COUNTS}
    {...props}
  />
);
const panel = () => screen.getByTestId('wf-legend-panel');
const bar = () => screen.getByTestId('wf-legend-chip');

/** The tail every solar panel ends with. */
const SOLAR_TAIL = ['wf-legend-note', 'wf-legend-guide', 'wf-map-counts-footer'];
const HEAD = ['wf-legend-ramp', 'wf-legend-ramp-row'];
const CONTROLS = ['wf-legend-hand', 'wf-legend-rings-toggle'];

afterEach(() => {
  cleanup();
  mockStatus = { state: null, openSubRegions: null };
});

describe('MapLegendPanel: the panel\'s sections, in order', () => {
  it.each([
    ['a plain solar window', {}, [...HEAD, 'wf-legend-ground', ...CONTROLS, ...SOLAR_TAIL]],
    ['unscored with a line', UNSCORED, ['wf-legend-unscored', ...HEAD, 'wf-legend-ground', ...CONTROLS, ...SOLAR_TAIL]],
    ['unscored without one', { ...UNSCORED, unscoredLineShown: false }, [...HEAD, 'wf-legend-ground', ...CONTROLS, ...SOLAR_TAIL]],
    ['a line while scored', { ...UNSCORED, windowUnscored: false }, [...HEAD, 'wf-legend-ground', ...CONTROLS, ...SOLAR_TAIL]],
    ['every solar key, no picks yet', {
      stoodKey: true, seasKey: true, picks: PICKS_NONE,
    }, [...HEAD, 'wf-legend-ground', 'wf-legend-picks', 'wf-legend-standdown', 'wf-legend-bigseas', ...CONTROLS,
      'wf-legend-picks-note', ...SOLAR_TAIL]],
    ['a stand-down alone', { stoodKey: true }, [...HEAD, 'wf-legend-ground', 'wf-legend-standdown', ...CONTROLS, ...SOLAR_TAIL]],
    ['big seas alone', { seasKey: true }, [...HEAD, 'wf-legend-ground', 'wf-legend-bigseas', ...CONTROLS, ...SOLAR_TAIL]],
    ['no ground key, no home, no counts', { groundKey: false, hasHome: false, countsProps: null }, [
      ...HEAD, 'wf-legend-hand', 'wf-legend-note', 'wf-legend-guide']],
    ['aurora with the viewline', {
      variant: 'aurora', viewlineShown: true, stoodKey: true, seasKey: true, picks: PICKS_NONE,
    }, ['wf-legend-ramp-label', ...HEAD, ...CONTROLS, 'wf-legend-note', 'wf-legend-guide', 'wf-map-counts-footer']],
    ['aurora without it', { variant: 'aurora' }, [
      'wf-legend-ramp-label', ...HEAD, ...CONTROLS, 'wf-legend-guide', 'wf-map-counts-footer']],
  ])('%s', (_, props, expected) => {
    render(view(props));
    expect(outlineOf(panel())).toEqual(expected);
  });

  it('the picks note words the picks, and the way in shows only with none picked and a door to open', () => {
    const openSubRegions = vi.fn();
    mockStatus = { state: { enforced: true, status: 'FIRST_CHOICE' }, openSubRegions };
    const wrap = (picks) => view({ picks });
    const { rerender } = render(wrap(PICKS_NONE));
    expect(screen.getByTestId('wf-legend-picks-note').textContent).toBe(picksNoteText(PICKS_NONE));
    const action = screen.getByTestId('wf-legend-picks-action');
    expect(outlineOf(panel()).indexOf('wf-legend-picks-action'))
      .toBe(outlineOf(panel()).indexOf('wf-legend-picks-note') + 1);
    fireEvent.click(action);
    expect(openSubRegions).toHaveBeenCalledTimes(1);
    rerender(wrap(PICKS_SOME));
    expect(screen.queryByTestId('wf-legend-picks-action')).toBeNull();
    expect(screen.getByTestId('wf-legend-picks-note').textContent).toBe(picksNoteText(PICKS_SOME));
    rerender(wrap(null));
    expect(screen.queryByTestId('wf-legend-picks-note')).toBeNull();
  });

  it('draws the hand bar width, phase words and the two ramps\' labels', () => {
    const { rerender } = render(view({ handoverFraction: 0.5 }));
    const hand = screen.getByTestId('wf-legend-hand');
    expect(hand.querySelector('i').getAttribute('style')).toBe('width: 60%;');
    expect(hand.querySelector('b').textContent).toBe('Zooming in');
    expect(hand.querySelector('.wf-legend-hand-txt').textContent).toBe('Zooming inregions giving way to places');
    const row = () => Array.from(screen.getByTestId('wf-legend-ramp').nextSibling.children, (n) => n.textContent);
    expect(row()).toEqual([`1★ ${VERDICT_WORDS.STAND_DOWN.toLowerCase()}`, '3★', `5★ ${VERDICT_WORDS.WORTH_IT.toLowerCase()}`]);
    rerender(view({ variant: 'aurora' }));
    expect(row()).toEqual([
      `${VERDICT_WORDS.STAND_DOWN}: dark sky, no show`, VERDICT_WORDS.MAYBE, `${VERDICT_WORDS.WORTH_IT}: bright aurora`,
    ]);
    expect(screen.getByText('Colour = aurora rating').getAttribute('class')).toBe('wf-legend-ramp-label');
    expect(screen.getByTestId('wf-legend-ramp').getAttribute('class')).toBe('wf-legend-ramp wf-legend-ramp-aurora');
  });

  it('draws the rings toggle pressed or not, with the box mark and the ring text', () => {
    const onToggleRings = vi.fn();
    const { rerender } = render(view({ onToggleRings }));
    const toggle = screen.getByTestId('wf-legend-rings-toggle');
    expect(attrsOf(toggle)).toEqual({
      type: 'button', 'data-testid': 'wf-legend-rings-toggle', 'aria-pressed': 'true', class: 'wf-legend-ring-toggle on',
    });
    expect(toggle.textContent).toBe('Reach rings · 25 mi, 50 mi');
    fireEvent.click(toggle);
    expect(onToggleRings).toHaveBeenCalledTimes(1);
    // The handler is the caller's own: it gets the click, not a next value.
    expect(onToggleRings.mock.calls[0]).toEqual([expect.objectContaining({ type: 'click' })]);
    rerender(view({ ringsEnabled: false, reachMeasured: true }));
    expect(screen.getByTestId('wf-legend-rings-toggle')).toHaveAttribute('class', 'wf-legend-ring-toggle');
    expect(screen.getByTestId('wf-legend-rings-toggle').textContent).toBe('Reach rings · 45 min, 1h 30min');
  });
});

describe('MapLegendPanel: the bar', () => {
  it.each([
    ['the key', { colourKey: COLOUR_KEY }, ['wf-map-heat-legend', 'wf-caret wf-caret--up']],
    ['no key', {}, ['"Legend"', 'wf-caret wf-caret--up']],
    ['unscored with a line', { ...UNSCORED, colourKey: COLOUR_KEY }, ['wf-legend-bar-line', 'wf-caret wf-caret--up']],
    ['unscored without one', { windowUnscored: true }, ['wf-legend-bar-line', 'wf-caret wf-caret--up']],
  ])('%s', (_, props, expected) => {
    render(view(props));
    expect(outlineOf(bar())).toEqual(expected);
  });

  it('words the unscored line, or says Legend', () => {
    const { rerender } = render(view(UNSCORED));
    expect(bar().querySelector('.wf-legend-bar-line').textContent).toBe('Legend: not scored yet');
    expect(screen.getByTestId('wf-map-heat-unscored').textContent).toBe('not scored yet');
    rerender(view({ ...UNSCORED, unscoredLineShown: false }));
    expect(bar().querySelector('.wf-legend-bar-line').textContent).toBe('Legend');
  });

  it('draws the key\'s ramp and keeps the visible words first', () => {
    render(view({ colourKey: { ...COLOUR_KEY, aurora: true } }));
    const key = screen.getByTestId('wf-map-heat-legend');
    expect(key.textContent).toBe('poor  worth it, map legend: sky colour');
    expect(screen.getByTestId('wf-map-heat-legend-ramp')).toHaveAttribute('class', 'wf-map-key-ramp wf-map-key-ramp-aurora');
  });
});

describe('MapLegendPanel: identity, focus and the counts', () => {
  const strict = (props) => <StrictMode>{view(props)}</StrictMode>;
  const nodes = () => ['wf-legend-chip', 'wf-legend-panel', 'wf-legend-ramp', 'wf-legend-hand', 'wf-legend-rings-toggle']
    .map((id) => screen.getByTestId(id))
    .concat(panel().querySelector('.wf-legend-guide'), panel().querySelector('.wf-legend-ramp-row'));

  it('keeps the standing nodes while sections come and go', () => {
    const { rerender } = render(strict({ viewlineShown: true }));
    const before = nodes();
    const note = screen.getByTestId('wf-legend-note');
    const spans = Array.from(panel().querySelector('.wf-legend-ramp-row').children);
    [
      { variant: 'aurora', viewlineShown: true },
      { stoodKey: true, seasKey: true, picks: PICKS_NONE, viewlineShown: true },
      { ...UNSCORED, groundKey: false, viewlineShown: true },
      { handoverFraction: 0.99, ringsEnabled: false, viewlineShown: true },
    ].forEach((props) => {
      rerender(strict(props));
      nodes().forEach((node, i) => expect(node).toBe(before[i]));
      expect(screen.getByTestId('wf-legend-note')).toBe(note);
      Array.from(panel().querySelector('.wf-legend-ramp-row').children)
        .forEach((node, i) => expect(node).toBe(spans[i]));
    });
  });

  it('keeps focus on the rings toggle while its state flips', () => {
    const { rerender } = render(strict({}));
    const toggle = screen.getByTestId('wf-legend-rings-toggle');
    act(() => toggle.focus());
    rerender(strict({ ringsEnabled: false, stoodKey: true, picks: PICKS_SOME }));
    expect(document.activeElement).toBe(toggle);
  });

  it('moves the one counts element between the panel and the hidden line', () => {
    const { rerender, container } = render(view({ open: false }));
    const root = screen.getByTestId('wf-legend');
    expect(outlineOf(root)).toEqual(['wf-legend-chip', 'wf-map-counts-footer']);
    expect(screen.getByTestId('wf-map-counts-footer')).toHaveClass('wf-legend-counts', 'sr-only');
    rerender(view({}));
    expect(outlineOf(root)).toEqual(['wf-legend-chip', 'wf-legend-panel']);
    expect(container.querySelectorAll('[data-testid="wf-map-counts-footer"]')).toHaveLength(1);
    expect(screen.getByTestId('wf-map-counts-footer')).not.toHaveClass('sr-only');
    expect(screen.getByTestId('wf-map-counts-footer').textContent).toBe('3 of 3 shown');
    rerender(view({ open: false, countsProps: null }));
    expect(outlineOf(root)).toEqual(['wf-legend-chip']);
  });

  it('sizes the open popover to the map frame', () => {
    render(
      <div className="wf-map-tab">
        <div>{view({})}</div>
      </div>,
    );
    expect(panel().style.getPropertyValue(FIT_ROOM_PROPERTY)).toBe('0px');
  });
});

describe('MapLegendPanel: a dialog over the map', () => {
  it('leaves Escape to a modal outside the map pane', () => {
    const onOpenChange = vi.fn();
    render(
      <>
        <div className="wf-map-tab">
          <div>{view({ onOpenChange })}</div>
        </div>
        <div role="dialog" aria-modal="true" aria-label="over the map" />
      </>,
    );
    fireEvent.keyDown(panel(), { key: 'Escape' });
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
