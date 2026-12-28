/**
 * Pins for `MapWindowPanel` that `MapWindowPanel.test.jsx` does not reach: the whole text of each header, note,
 * row and empty state, which nodes survive a re-render, and where focus goes.
 */
import { StrictMode } from 'react';
import { describe, it, expect } from 'vitest';
import { screen, fireEvent, within } from '@testing-library/react';
import MapWindowPanel from '../components/map/MapWindowPanel.jsx';
import {
  EVENT, regionRow, SHAPED_SOME, renderWith,
} from './mapPanelPinKit.jsx';
import { VERDICT_WORDS } from '../utils/verdictWords.js';

const LAKES = regionRow('The Lakes');
const NORTH = regionRow('North East', {
  tier: 'MAYBE', verdictLabel: 'Maybe', driveLabel: null, bestRating: null, placeCount: 3, atFourPlus: 0,
});
const NONE_PICKED = regionRow('The Dales', {
  shaped: true, hasPicks: false, outsideCount: 2, bestRating: null,
});

const panel = (props = {}, wrapper = undefined) => renderWith(
  MapWindowPanel,
  { row: EVENT, verdict: { tier: 'WORTH_IT' }, note: 'A note.', rows: [LAKES, NORTH] },
  props,
  wrapper,
);
const root = () => screen.getByTestId('wf-win-panel');
const meta = () => screen.getByTestId('wf-win-panel-meta').textContent;
const rowNamed = (name) => screen.getAllByTestId('wf-win-panel-row').find((r) => r.dataset.region === name);
const childIds = () => [...root().children].map((c) => c.className);

describe('MapWindowPanel pins: header', () => {
  it.each([
    ['time, confidence and best pick', {}, '20:28 · High confidence · ◎ Best bet'],
    ['the also pick', { pickKind: 'also', confidence: 'low' }, '20:28 · Low confidence · provisional · ○ Also good'],
    ['no pick', { pickKind: null, confidence: 'medium' }, '20:28 · Medium confidence'],
    ['no confidence', { confidence: null, pickKind: null }, '20:28'],
    ['no time', { time: null, pickKind: null }, 'High confidence'],
    ['nothing', { time: null, confidence: null, pickKind: null }, ''],
    ['a night window keeps its pick', { kind: 'astro' }, '20:28 · ◎ Best bet'],
  ])('writes the meta line for %s', (_, change, expected) => {
    panel({ row: { ...EVENT, ...change } });
    expect(meta()).toBe(expected);
  });

  it('marks the pick glyph hidden and keeps its words in their own span', () => {
    panel();
    const pick = screen.getByTestId('wf-win-panel-pick');
    expect(pick.querySelector('.wf-land-pick-glyph')).toHaveAttribute('aria-hidden', 'true');
    expect(pick.querySelector('.wf-land-pick-words')).toHaveTextContent('Best bet');
  });

  it('draws no verdict word on a solar window with none', () => {
    panel({ verdict: null });
    expect(screen.queryByTestId('wf-win-panel-verdict')).toBeNull();
  });

  it('reads an unknown tier as not scored', () => {
    panel({ verdict: { tier: 'NOPE' } });
    expect(screen.getByTestId('wf-win-panel-verdict').textContent).toBe('Not scored');
  });

  it('prints a scoped verdict short and speaks it long', () => {
    panel({ verdict: { tier: 'WORTH_IT', scope: { tierMinutes: 45 } } });
    const chip = screen.getByTestId('wf-win-panel-verdict');
    const short = within(chip).getByTestId('wf-win-panel-verdict-scope');
    expect(short.textContent).toBe('within 45m');
    expect(short).toHaveAttribute('aria-hidden', 'true');
    expect(chip.querySelector('.sr-only').textContent).toBe(', within 45 min');
  });

  it('adds nothing to a verdict with no scope', () => {
    panel({ verdict: { tier: 'WORTH_IT', scope: {} } });
    expect(screen.getByTestId('wf-win-panel-verdict').textContent).toBe(VERDICT_WORDS.WORTH_IT);
  });

  it('names the close button and the dialog for the window', () => {
    panel();
    expect(screen.getByTestId('wf-win-panel-close')).toHaveAccessibleName('Close Tonight sunset');
    expect(root()).toHaveAccessibleName('Tonight sunset, region by region');
    expect(root()).toHaveAttribute('tabindex', '-1');
  });

  it('announces nothing through a live region', () => {
    panel({ rows: [] });
    expect(root().querySelector('[aria-live], [role="status"], [role="alert"]')).toBeNull();
  });
});

describe('MapWindowPanel pins: note, rows and empty line', () => {
  it('bolds the lead region inside the note, once', () => {
    panel({ note: 'Lakes leads. Lakes is outside.', noteStrong: 'Lakes' });
    const note = screen.getByTestId('wf-win-panel-note');
    expect(note.textContent).toBe('Lakes leads. Lakes is outside.');
    expect(note.querySelectorAll('b')).toHaveLength(1);
    expect(note.innerHTML).toBe('<b>Lakes</b> leads. Lakes is outside.');
  });

  it.each([[null], [''], ['Wales']])('leaves the note plain when the lead is %s', (noteStrong) => {
    panel({ noteStrong });
    expect(screen.getByTestId('wf-win-panel-note').innerHTML).toBe('A note.');
  });

  it('draws no note element for an empty note', () => {
    panel({ note: '' });
    expect(screen.queryByTestId('wf-win-panel-note')).toBeNull();
    expect(childIds()).toEqual(['wf-win-panel-head', 'wf-win-panel-rows']);
  });

  it('writes each row as its accessible name', () => {
    panel({ rows: [LAKES, NORTH, SHAPED_SOME, NONE_PICKED] });
    expect(screen.getAllByTestId('wf-win-panel-row').map((r) => r.textContent)).toEqual([
      `The Lakes 1h 35min · 4 of 9 at 4★+ stars or better ${VERDICT_WORDS.WORTH_IT}  5★ best stars, the best here`,
      `North East 0 of 3 at 4★+ stars or better ${VERDICT_WORDS.MAYBE} not scored`,
      `Northumberland 4 of 9 at 4★+ stars or better · 3 more outside ${VERDICT_WORDS.WORTH_IT}  5★ best stars, the best here`,
      `The Dales Outside your sub-regions · 2 places ${VERDICT_WORDS.WORTH_IT} Pro`,
    ]);
  });

  it('shows a best of one star, not "not scored"', () => {
    panel({ rows: [regionRow('Coast', { bestRating: 1 })] });
    expect(screen.getByTestId('wf-win-panel-best').textContent).toBe(' 1★ best stars, the best here');
  });

  it('marks only a shaped region with none of the reader places as outside', () => {
    panel({ rows: [LAKES, SHAPED_SOME, NONE_PICKED] });
    const marked = screen.getAllByTestId('wf-win-panel-stat').map((s) => s.getAttribute('data-outside'));
    expect(marked).toEqual([null, null, 'true']);
  });

  it('says nothing about outside places on a picked row with none, or an unshaped row with some', () => {
    panel({ rows: [{ ...SHAPED_SOME, outsideCount: 0 }, { ...LAKES, outsideCount: 4 }] });
    expect(screen.queryByTestId('wf-win-panel-more-outside')).toBeNull();
  });

  it('draws the empty line under an empty list', () => {
    panel({ rows: [] });
    expect(childIds()).toEqual(['wf-win-panel-head', 'wf-win-panel-note', 'wf-win-panel-rows', 'wf-win-panel-empty']);
    expect(screen.getByTestId('wf-win-panel-empty').textContent)
      .toBe('No region in your area has a sunset answer for this window yet.');
  });

  it('words the empty line for a sunrise, out of scope', () => {
    panel({ rows: [], scopeIsArea: false, row: { ...EVENT, eventType: 'SUNRISE' } });
    expect(screen.getByTestId('wf-win-panel-empty').textContent)
      .toBe('No region in the map’s current scope has a sunrise answer for this window yet.');
  });

  it('presses a row with the row object itself', () => {
    const { onSelectRegion } = panel();
    fireEvent.click(rowNamed('North East'));
    expect(onSelectRegion).toHaveBeenCalledTimes(1);
    expect(onSelectRegion.mock.calls[0][0]).toBe(NORTH);
  });
});

describe('MapWindowPanel pins: nodes and focus', () => {
  it('keeps the dialog, header and rows through a poll that changes and reorders them', () => {
    const view = panel({ rows: [LAKES, NORTH] });
    const before = [root(), screen.getByTestId('wf-win-panel-close'), rowNamed('The Lakes'), rowNamed('North East')];
    view.again({
      rows: [{ ...NORTH, shaped: true, hasPicks: false, outsideCount: 1 }, { ...LAKES, bestRating: null }],
      verdict: null, note: '',
    });
    const after = [root(), screen.getByTestId('wf-win-panel-close'), rowNamed('The Lakes'), rowNamed('North East')];
    after.forEach((node, i) => expect(node).toBe(before[i]));
  });

  it('does not take focus again on a re-render', () => {
    const view = panel({ focusRegion: 'North East' });
    rowNamed('The Lakes').focus();
    view.again({ focusRegion: 'North East', rows: [{ ...LAKES }, { ...NORTH }] });
    expect(document.activeElement).toBe(rowNamed('The Lakes'));
  });

  it('moves focus when the region to return to changes', () => {
    const view = panel({ focusRegion: 'North East' });
    view.again({ focusRegion: 'The Lakes' });
    expect(document.activeElement).toBe(rowNamed('The Lakes'));
    view.again({ focusRegion: null });
    expect(document.activeElement).toBe(root());
  });

  it.each([['fresh', null], ['returning', 'North East']])('lands focus under StrictMode, %s', (_, focusRegion) => {
    panel({ focusRegion }, StrictMode);
    expect(document.activeElement).toBe(focusRegion ? rowNamed(focusRegion) : root());
  });

  it('closes on Escape from a row, once, and on nothing else', () => {
    const view = panel();
    fireEvent.keyDown(rowNamed('The Lakes'), { key: 'Enter' });
    expect(view.onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(rowNamed('The Lakes'), { key: 'Escape' });
    expect(view.onClose).toHaveBeenCalledTimes(1);
  });

  it('is not dismissed by a press inside it', () => {
    const view = panel();
    fireEvent.mouseDown(rowNamed('The Lakes'));
    expect(view.onClose).not.toHaveBeenCalled();
  });
});
