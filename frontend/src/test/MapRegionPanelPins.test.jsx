/**
 * Pins for `MapRegionPanel` that `MapRegionPanel.test.jsx` and `MapPanelsShaped.test.jsx` do not reach: the whole
 * text of each header and block, their order, which nodes and which choice survive a re-render, and focus.
 */
import React, { StrictMode } from 'react';
import { describe, it, expect } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import MapRegionPanel from '../components/map/MapRegionPanel.jsx';
import {
  EVENT, regionRow, spot, outsidePlace, picksOf, renderWith,
} from './mapPanelPinKit.jsx';

const LAKES = regionRow('The Lakes');
const SPOTS = [spot(1, 'Ashness'), spot(2, 'Buttermere')];
const FIVE = [1, 2, 3, 4, 5].map((id) => outsidePlace(id));
// With places outside, as the server sends them: only the outside block speaks for a region with no pick.
const NONE = picksOf({
  allowedPlaces: 0, places: 3, subRegions: [{ key: 'a', name: 'Coast', places: 1 }], outsidePlaces: FIVE,
});
const SOME = picksOf({ outsidePlaces: FIVE });

const panel = (props = {}, wrapper = undefined) => renderWith(
  MapRegionPanel,
  { row: EVENT, region: LAKES, locations: SPOTS },
  props,
  wrapper,
);
const root = () => screen.getByTestId('wf-reg-panel');
const text = (id) => screen.getByTestId(id).textContent;
const order = () => [...root().children].map((c) => c.getAttribute('data-testid') ?? c.className);
const showAll = () => screen.getByTestId('wf-reg-panel-show-all');
const outsideRows = () => screen.queryAllByTestId('wf-reg-panel-outside-row');

describe('MapRegionPanel pins: header and stats', () => {
  it.each([
    ['time and pick', {}, 'Tonight sunset · 20:28 · ◎ Best bet'],
    ['the also pick', { pickKind: 'also' }, 'Tonight sunset · 20:28 · ○ Also good'],
    ['no time', { time: null }, 'Tonight sunset · ◎ Best bet'],
    ['no pick', { pickKind: null }, 'Tonight sunset · 20:28'],
  ])('writes the meta line with %s', (_, change, expected) => {
    panel({ row: { ...EVENT, ...change } });
    expect(text('wf-reg-panel-meta')).toBe(expected);
  });

  it('marks the pick glyph hidden and keeps its words in their own span', () => {
    panel();
    const pick = screen.getByTestId('wf-reg-panel-pick');
    expect(pick.querySelector('.wf-land-pick-glyph')).toHaveAttribute('aria-hidden', 'true');
    expect(pick.querySelector('.wf-land-pick-words')).toHaveTextContent('Best bet');
  });

  it('writes the whole stats line', () => {
    panel();
    expect(text('wf-reg-panel-stats')).toBe('4 of 9 worth it · nearest 1h 35min');
  });

  it('keeps only the count when the region has no drive and no average', () => {
    panel({ region: { ...LAKES, driveLabel: null, meanRating: null } });
    expect(text('wf-reg-panel-stats')).toBe('4 of 9 worth it');
  });

  it('writes the stats of a region with none of the reader places', () => {
    panel({ picks: NONE, locations: [] });
    expect(text('wf-reg-panel-stats')).toBe('1 sub-region · 3 places · none picked');
  });

  it('writes the stats of a region with some of them', () => {
    panel({ picks: picksOf({ pickedNames: ['Coast', 'Fells'], allowedPlaces: 1 }) });
    expect(text('wf-reg-panel-stats')).toBe('Coast, Fells · 1 place · 4 worth it');
  });

  it('keeps the star count in that line on a past window', () => {
    panel({ row: { ...EVENT, past: true }, picks: picksOf({ pickedNames: ['Coast'], allowedPlaces: 1 }) });
    expect(text('wf-reg-panel-stats')).toBe('Coast · 1 place · 4 at 4★+ stars or better');
  });

  it('announces nothing through a live region', () => {
    panel({ picks: SOME });
    expect(root().querySelector('[aria-live], [role="status"], [role="alert"]')).toBeNull();
  });
});

describe('MapRegionPanel pins: blocks and their order', () => {
  const HEAD = 'wf-win-panel-head wf-reg-panel-head';

  it('draws everything in order for an unshaped region', () => {
    panel({ gloss: { headline: 'H', detail: 'D' }, footerSlot: <i>foot</i>, actionsSlot: <em>act</em> });
    expect(order()).toEqual([
      HEAD, 'wf-reg-panel-stats', 'wf-win-panel-rows', 'wf-reg-panel-gloss', 'wf-reg-actions', 'wf-reg-panel-foot',
    ]);
    expect(root().querySelector('.wf-reg-actions').lastElementChild.tagName).toBe('EM');
    expect(text('wf-reg-panel-foot')).toBe('foot');
    expect(text('wf-reg-panel-gloss')).toBe('H. D');
  });

  it('draws nothing optional when there is nothing', () => {
    panel({ locations: [] });
    expect(order()).toEqual([HEAD, 'wf-reg-panel-stats', 'wf-win-panel-rows', 'wf-reg-panel-empty', 'wf-reg-actions']);
  });

  it('draws the no-picks blocks in order, with the slot inside', () => {
    panel({ picks: NONE, locations: [], outsideSlot: <em>door</em> });
    expect(order()).toEqual([
      HEAD, 'wf-reg-panel-stats', 'wf-reg-panel-outside-block', 'wf-reg-panel-subs', 'wf-win-panel-rows',
      'wf-reg-actions',
    ]);
    expect(text('wf-reg-panel-outside-block')).toBe('Ratings here are outside your sub-regions.door');
    expect(screen.getByTestId('wf-reg-panel-subs')).toHaveAccessibleName('Sub-regions in The Lakes');
    expect(text('wf-reg-panel-sub')).toBe('Coast1 place');
  });

  it('draws no sub-region list for a region with no sub-regions', () => {
    panel({ picks: { ...NONE, subRegions: [] } });
    expect(screen.queryByTestId('wf-reg-panel-subs')).toBeNull();
  });

  it('draws no outside block or list for an unshaped reader', () => {
    panel({ outsideSlot: <em>door</em> });
    expect(screen.queryByTestId('wf-reg-panel-outside-block')).toBeNull();
    expect(screen.queryByTestId('wf-reg-panel-outside-head')).toBeNull();
  });

  it('puts the outside list after the empty line and before the gloss', () => {
    panel({ picks: SOME, locations: [], gloss: { headline: 'H', detail: null } });
    expect(order()).toEqual([
      HEAD, 'wf-reg-panel-stats', 'wf-win-panel-rows', 'wf-reg-panel-empty', 'wf-reg-panel-outside-head',
      'wf-reg-panel-outside-rows', 'wf-reg-panel-gloss', 'wf-reg-actions',
    ]);
    expect(text('wf-reg-panel-empty'))
      .toBe('Nothing in your sub-regions in The Lakes is rated for this window yet.');
  });

  it('draws no outside list when nothing lies outside', () => {
    panel({ picks: picksOf() });
    expect(screen.queryByTestId('wf-reg-panel-outside-head')).toBeNull();
  });

  it.each([
    ['one sub-region', FIVE, '5 places in 1 sub-region'],
    ['two, told apart by id', [outsidePlace(1, 'Coast', 1), outsidePlace(2, 'Coast', 2)], '2 places in 2 sub-regions'],
    ['two, told apart by name', [outsidePlace(1, 'Coast', null), outsidePlace(2, 'Fells', null)],
      '2 places in 2 sub-regions'],
    ['none', [outsidePlace(1, null, null)], '1 place'],
  ])('counts the outside places with %s', (_, outsidePlaces, expected) => {
    panel({ picks: picksOf({ outsidePlaces }) });
    expect(text('wf-reg-panel-outside-count')).toBe(expected);
  });

  it('writes an outside row with its sub-region, or its name alone', () => {
    panel({ picks: picksOf({ outsidePlaces: [outsidePlace(1), outsidePlace(2, null, null)] }) });
    expect(outsideRows().map((r) => r.textContent)).toEqual(['Outside 1 Coast', 'Outside 2']);
  });

  it('writes each location row with every part, or the name and stars alone', () => {
    panel({
      locations: [
        spot(1, 'Full', { leaveDayWord: 'Thu' }),
        spot(2, 'Bare', { driveLabel: null, leaveTime: null }),
        spot(3, 'Drive', { leaveTime: null }),
        spot(4, 'Leave', { driveLabel: null }),
      ],
    });
    expect(screen.getAllByTestId('wf-reg-panel-row').map((r) => r.textContent)).toEqual([
      'Full 40 min · leave 15:21 (Thu)  Worth it',
      'Bare   Worth it',
      'Drive 40 min  Worth it',
      'Leave leave 15:21  Worth it',
    ]);
  });
});

describe('MapRegionPanel pins: the outside toggle', () => {
  it('shows all of four without a toggle, and three of five with one', () => {
    const view = panel({ picks: picksOf({ outsidePlaces: FIVE.slice(0, 4) }) });
    expect(outsideRows()).toHaveLength(4);
    expect(screen.queryByTestId('wf-reg-panel-show-all')).toBeNull();
    view.again({ picks: SOME });
    expect(outsideRows()).toHaveLength(3);
    expect(showAll().textContent).toBe('All 5 outside places');
    expect(showAll()).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens and closes, staying the same button with focus on it', () => {
    panel({ picks: SOME });
    const button = showAll();
    button.focus();
    fireEvent.click(button);
    expect(outsideRows()).toHaveLength(5);
    expect(showAll()).toBe(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button.querySelector('svg')).toHaveClass('wf-chev--open');
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(outsideRows()).toHaveLength(3);
  });

  it('remembers the choice while the list is not drawn', () => {
    const view = panel({ picks: SOME });
    fireEvent.click(showAll());
    view.again({ picks: null });
    view.again({ picks: SOME });
    expect(outsideRows()).toHaveLength(5);
    view.again({ picks: { ...SOME, outsidePlaces: [] } });
    view.again({ picks: SOME });
    expect(outsideRows()).toHaveLength(5);
  });
});

describe('MapRegionPanel pins: presses, keys, nodes and focus', () => {
  it('calls each handler with the object it was given', () => {
    const view = panel({ picks: SOME });
    fireEvent.click(screen.getAllByTestId('wf-reg-panel-row')[1]);
    fireEvent.click(outsideRows()[2]);
    expect(view.onSelectLocation.mock.calls[0][0]).toBe(SPOTS[1]);
    expect(view.onSelectLocation.mock.calls[1][0]).toBe(FIVE[2]);
    fireEvent.click(screen.getByTestId('wf-reg-panel-zoom'));
    expect(view.onZoomToRegion.mock.calls).toEqual([['The Lakes']]);
  });

  it('keeps the dialog, controls and rows through a poll that reshapes the region', () => {
    const view = panel();
    const nodes = () => [
      root(), screen.getByTestId('wf-reg-panel-back'), screen.getByTestId('wf-reg-panel-zoom'),
      screen.getByTestId('wf-reg-panel-stats'), ...screen.getAllByTestId('wf-reg-panel-row'),
    ];
    const before = nodes();
    view.again({ picks: SOME, gloss: { headline: 'H', detail: null }, footerSlot: <i>f</i> });
    nodes().forEach((node, i) => expect(node).toBe(before[i]));
  });

  it('keeps each row node with its place when the order changes', () => {
    const view = panel({ picks: SOME });
    const [a, b] = screen.getAllByTestId('wf-reg-panel-row');
    const [first] = outsideRows();
    view.again({ picks: { ...SOME, outsidePlaces: [FIVE[1], FIVE[0]] }, locations: [SPOTS[1], SPOTS[0]] });
    expect(screen.getAllByTestId('wf-reg-panel-row')).toEqual([b, a]);
    expect(outsideRows()[1]).toBe(first);
  });

  it('does not take focus back on a re-render', () => {
    const view = panel();
    screen.getByTestId('wf-reg-panel-zoom').focus();
    view.again({ picks: SOME, region: { ...LAKES, atFourPlus: 5 } });
    expect(document.activeElement).toBe(screen.getByTestId('wf-reg-panel-zoom'));
  });

  it('takes focus on mount under StrictMode', () => {
    panel({}, StrictMode);
    expect(document.activeElement).toBe(root());
  });

  it('steps back on Escape from a row, once, without closing', () => {
    const view = panel();
    fireEvent.keyDown(screen.getAllByTestId('wf-reg-panel-row')[0], { key: 'Escape' });
    expect(view.onBack).toHaveBeenCalledTimes(1);
    expect(view.onClose).not.toHaveBeenCalled();
  });
});
