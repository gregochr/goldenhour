/** Pins for RegionsJump, written before its split (frontend-debt-plan.md, batch V1). */
import React, { StrictMode, useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import RegionsJump from '../components/map/RegionsJump.jsx';
import { FavouritesContext } from '../context/FavouritesContext.jsx';
import { rampFor } from '../utils/scoreRamp.js';
import { favouritesValue } from './favouritesKit.jsx';
import { attrsOf, outlineOf } from './domPins.js';

let mockIsMobile = false;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockIsMobile }));

const AREA = { id: 9, name: 'Hadrian\'s Wall', locationIds: [2] };
const ROWS = [
  { name: 'North East', driveMinutes: 35, beyondArea: false, bestRating: 5 },
  { name: 'The Lakes', driveMinutes: 200, beyondArea: true, bestRating: null },
  { name: 'The Borders', driveMinutes: null, beyondArea: false, bestRating: null, outside: true },
];
const VERDICT_ROWS = [
  { name: 'A', beyondArea: false, verdictLabel: 'Worth it', tier: 'go', showCounts: true, atFourPlus: 2, placeCount: 5 },
  { name: 'B', beyondArea: false, verdictLabel: 'Unlikely', tier: 'no', showCounts: false },
  { name: 'C', beyondArea: false, verdictLabel: 'Maybe', tier: 'maybe', outside: true, outsideCount: 1 },
  { name: 'D', beyondArea: false, verdictLabel: 'Maybe', tier: 'maybe', outside: true, outsideCount: 4 },
];
const SOME = { places: [1, 2], areas: [9], bookmarkedAreas: [AREA] };

afterEach(() => {
  cleanup();
  mockIsMobile = false;
});

/** A controlled host: it owns `open`, as MapView does. */
function Host({ favourites, initialOpen = false, ...props }) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <FavouritesContext.Provider value={favourites}>
      <button type="button" data-testid="other" onClick={() => setOpen(false)}>close it</button>
      <RegionsJump
        rows={ROWS}
        onSelectRegion={() => setOpen(false)}
        {...props}
        open={open}
        onOpenChange={(next) => { props.onOpenChange?.(next); setOpen(next); }}
      />
    </FavouritesContext.Provider>
  );
}

const draw = (props = {}, favourites = favouritesValue()) => {
  const view = (extra) => (
    <StrictMode><Host favourites={favourites} initialOpen {...props} {...extra} /></StrictMode>
  );
  const utils = render(view({}));
  return { ...utils, redraw: (extra) => utils.rerender(view(extra)) };
};

const menu = () => screen.getByTestId('wf-jump-menu');
const chip = () => screen.getByTestId('wf-jump-chip');
const rows = () => screen.queryAllByTestId('wf-jump-row');

describe('RegionsJump: rows, word for word', () => {
  it('draws each row\'s spans, drive words and score cell', () => {
    draw();
    expect(rows().map((r) => outlineOf(r))).toEqual([
      ['wf-jump-name', 'wf-jump-drive', 'wf-jump-score'],
      ['wf-jump-name', 'wf-jump-drive', 'wf-jump-score'],
      ['wf-jump-name', 'wf-jump-drive', 'wf-jump-score'],
    ]);
    expect(rows().map((r) => r.querySelector('.wf-jump-drive').textContent))
      .toEqual(['35 min', '3h 20min · beyond your area', '']);
    const scores = rows().map((r) => r.querySelector('.wf-jump-score'));
    expect(scores.map((s) => s.textContent)).toEqual(['5★', '—', 'Pro']);
    expect(scores.map((s) => outlineOf(s).join('|'))).toEqual(['i|"5"|"★"', 'wf-jump-unscored', 'wf-jump-pro']);
    const probe = document.createElement('i');
    probe.style.background = rampFor('dark').hex(5);
    expect(scores[0].querySelector('i').style.background).toBe(probe.style.background);
    expect(scores[0].querySelector('i')).toHaveAttribute('aria-hidden', 'true');
    expect(attrsOf(rows()[0])).toEqual({ type: 'button', class: 'wf-jump-row', 'data-testid': 'wf-jump-row' });
  });

  it('draws the second line for a served verdict only, with its parts', () => {
    draw({ rows: VERDICT_ROWS });
    const subs = rows().map((r) => r.querySelector('[data-testid="wf-jump-sub"]'));
    expect(subs.map((s) => outlineOf(s))).toEqual([
      ['wf-jump-word', 'wf-jump-count'],
      ['wf-jump-word'],
      ['wf-jump-word', 'wf-jump-outside'],
      ['wf-jump-word', 'wf-jump-outside'],
    ]);
    expect(subs.map((s) => s.textContent)).toEqual([
      'Worth it2 of 5 at 4★+', 'Unlikely', 'MaybeOutside your sub-regions · 1 place', 'MaybeOutside your sub-regions · 4 places',
    ]);
    expect(subs[0].firstChild).toHaveAttribute('data-tier', 'go');
  });

  it('says so with no rows', () => {
    draw({ rows: [] });
    expect(screen.getByTestId('wf-jump-empty').textContent).toBe('No regions yet');
  });

  it('marks the active row and passes back its name alone', () => {
    const onSelectRegion = vi.fn();
    draw({ onSelectRegion, activeRegion: 'The Lakes' });
    expect(rows().map((r) => r.getAttribute('aria-current'))).toEqual([null, 'true', null]);
    fireEvent.click(rows()[2]);
    expect(onSelectRegion.mock.calls).toEqual([['The Borders']]);
  });
});

describe('RegionsJump: the menu\'s order and the way back', () => {
  const handlers = { onReset: vi.fn(), resetLabel: 'My area', onSelectFavourite: vi.fn() };

  it('draws reset, then Your places, then the rows', () => {
    draw({ ...handlers, activeRegion: 'North East' }, favouritesValue(SOME));
    expect(outlineOf(menu())).toEqual([
      'wf-jump-reset', 'wf-jump-favourites', 'wf-jump-row', 'wf-jump-row', 'wf-jump-row',
    ]);
    const reset = screen.getByTestId('wf-jump-reset');
    expect(attrsOf(reset)).toEqual({ type: 'button', class: 'wf-jump-row wf-jump-reset', 'data-testid': 'wf-jump-reset' });
    expect(reset.textContent).toBe('↺ Back to My area');
    fireEvent.click(reset);
    expect(handlers.onReset).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['no jump stands', { activeRegion: null }],
    ['there is no way back', { activeRegion: 'North East', onReset: null }],
  ])('has no reset row when %s', (_, props) => {
    draw({ ...handlers, ...props });
    expect(screen.queryByTestId('wf-jump-reset')).toBeNull();
  });

  it('keeps the row buttons when the reset row and places appear above them', () => {
    const { redraw } = draw(handlers);
    const before = rows();
    redraw({ activeRegion: 'North East' });
    rows().forEach((row, i) => expect(row).toBe(before[i]));
  });
});

describe('RegionsJump: Your places by reader', () => {
  const onSelectFavourite = vi.fn();

  it.each([
    ['no provider state', favouritesValue({ status: 'off' }), []],
    ['loading', favouritesValue({ status: 'loading' }), []],
    ['failed', favouritesValue({ status: 'error' }), []],
    ['ready with nothing', favouritesValue(), []],
    ['ready with some', favouritesValue(SOME), ['wf-jump-favourites']],
    ['Lite', favouritesValue({ status: 'locked' }), ['wf-jump-favourites-locked']],
  ])('%s', (_, favourites, section) => {
    draw({ onSelectFavourite }, favourites);
    expect(outlineOf(menu()).slice(0, section.length)).toEqual(section);
    expect(outlineOf(menu())).toHaveLength(section.length + ROWS.length);
  });

  it('draws nothing without the handler, for either reader', () => {
    draw({}, favouritesValue({ status: 'locked' }));
    expect(outlineOf(menu())).toEqual(['wf-jump-row', 'wf-jump-row', 'wf-jump-row']);
  });

  it('keeps the section\'s node when the reader turns from ready to Lite and back', () => {
    const { redraw } = draw({ onSelectFavourite }, favouritesValue(SOME));
    const section = menu().firstChild;
    redraw({ favourites: favouritesValue({ status: 'locked' }) });
    expect(menu().firstChild).toBe(section);
    redraw({ favourites: favouritesValue(SOME) });
    expect(menu().firstChild).toBe(section);
  });

  it('draws the entries with their counts and marks the one in force', () => {
    const select = vi.fn();
    draw({ onSelectFavourite: select, activeFavourite: 'area:9' }, favouritesValue(SOME));
    const entries = screen.getAllByTestId('wf-jump-favourite');
    expect(entries.map((e) => e.textContent)).toEqual(['My places2 places', 'Hadrian\'s Wall1 place']);
    expect(entries.map((e) => e.getAttribute('aria-current'))).toEqual([null, 'true']);
    expect(outlineOf(entries[0])).toEqual(['wf-jump-name', 'wf-jump-drive', 'wf-jump-score']);
    expect(attrsOf(entries[0])).toEqual({ type: 'button', class: 'wf-jump-row', 'data-testid': 'wf-jump-favourite' });
    fireEvent.click(entries[0]);
    expect(select.mock.calls).toEqual([[expect.objectContaining({ key: 'places', count: 2 })]]);
  });

  it('draws the Lite entry and opens, then closes, the worded upsell', () => {
    draw({ onSelectFavourite }, favouritesValue({ status: 'locked' }));
    const trigger = screen.getByTestId('wf-jump-favourite-locked');
    expect(trigger.textContent).toBe('My placesPro');
    expect(outlineOf(trigger)).toEqual(['wf-jump-name', 'wf-jump-drive', 'wf-jump-score']);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).not.toHaveAttribute('aria-controls');
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger.getAttribute('aria-controls')).toBe(screen.getByTestId('wf-jump-favourite-upsell-panel').id);
    expect(document.activeElement.textContent).toBe('Your places');
    fireEvent.click(screen.getByTestId('wf-jump-favourite-upsell-dismiss'));
    expect(document.activeElement).toBe(trigger);
    expect(screen.queryByTestId('wf-jump-favourite-upsell-panel')).toBeNull();
  });

  it.each([['desktop', false], ['phone', true]])('keeps the upsell open across the list closing, on %s', (_, mobile) => {
    mockIsMobile = mobile;
    draw({ onSelectFavourite }, favouritesValue({ status: 'locked' }));
    fireEvent.click(screen.getByTestId('wf-jump-favourite-locked'));
    fireEvent.click(screen.getByTestId('other'));
    expect(screen.queryByTestId('wf-jump-favourite-locked')).toBeNull();
    fireEvent.click(chip());
    expect(screen.getByTestId('wf-jump-favourite-locked')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('wf-jump-favourite-upsell-panel')).toBeInTheDocument();
  });
});

describe('RegionsJump: the chip, Escape and focus', () => {
  it('draws the trigger, and withholds it when hidden while the menu still draws', () => {
    const { redraw } = draw({ initialOpen: false });
    expect(attrsOf(chip())).toEqual({
      type: 'button', 'data-testid': 'wf-jump-chip', class: 'wf-jump-chip',
      'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'wf-jump-menu',
    });
    expect(outlineOf(chip())).toEqual(['span', '"Regions"', 'wf-caret']);
    redraw({ chipHidden: true });
    expect(screen.queryByTestId('wf-jump-chip')).toBeNull();
  });

  it.each([['desktop', false], ['phone', true]])('keeps the trigger across open and close, on %s', (_, mobile) => {
    mockIsMobile = mobile;
    const onOpenChange = vi.fn();
    draw({ initialOpen: false, onOpenChange });
    const trigger = chip();
    fireEvent.click(trigger);
    fireEvent.click(trigger);
    expect(chip()).toBe(trigger);
    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  });

  it('takes focus on open and gives it back when a row closes the desktop popover', async () => {
    draw({ initialOpen: false });
    act(() => chip().focus());
    fireEvent.click(chip());
    expect(attrsOf(menu())).toMatchObject({
      id: 'wf-jump-menu', class: 'wf-jump-menu', role: 'dialog', 'aria-label': 'Jump to a region', tabindex: '-1',
    });
    await waitFor(() => expect(document.activeElement).toBe(menu()));
    act(() => rows()[0].focus());
    fireEvent.click(rows()[0]);
    await waitFor(() => expect(document.activeElement).toBe(chip()));
  });

  it('gives focus back from the phone sheet to the fallback when the opener has gone', async () => {
    mockIsMobile = true;
    const fallback = document.createElement('button');
    document.body.appendChild(fallback);
    draw({ chipHidden: true, restoreFallback: () => fallback });
    await waitFor(() => expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true));
    fireEvent.click(rows()[0]);
    await waitFor(() => expect(document.activeElement).toBe(fallback));
    fallback.remove();
  });

  it('draws the phone sheet with the menu inside, no popover attributes', () => {
    mockIsMobile = true;
    draw();
    expect(attrsOf(menu())).toEqual({
      id: 'wf-jump-menu', 'data-testid': 'wf-jump-menu', 'data-map-obstacle': 'box', class: 'wf-jump-sheet',
    });
    expect(screen.getByRole('dialog', { name: 'Jump to a region' })).not.toHaveAttribute('aria-modal');
  });

  it('closes on Escape, preventing the default, and leaves other keys alone', () => {
    const onOpenChange = vi.fn();
    draw({ onOpenChange });
    expect(fireEvent.keyDown(rows()[0], { key: 'a' })).toBe(true);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(rows()[0], { key: 'Escape' })).toBe(false);
    expect(onOpenChange.mock.calls).toEqual([[false]]);
  });

  it('sizes the open popover to the map frame, on desktop only', () => {
    const inPane = (mobile) => {
      mockIsMobile = mobile;
      const utils = render(
        <div className="wf-map-tab">
          <div><RegionsJump open onOpenChange={vi.fn()} rows={ROWS} onSelectRegion={vi.fn()} /></div>
        </div>,
      );
      const value = menu().style.getPropertyValue('--wf-fit-room');
      utils.unmount();
      return value;
    };
    expect(inPane(false)).not.toBe('');
    expect(inPane(true)).toBe('');
  });
});

describe('RegionsJump: what a late directory, a new order and a dialog over the map leave alone', () => {
  it('still offers My places alone while the bookmarked areas have no names', () => {
    draw(
      { onSelectFavourite: vi.fn() },
      favouritesValue({ places: [1], locationIds: [1], areas: [9], bookmarkedAreas: [] }),
    );
    expect(screen.getAllByTestId('wf-jump-favourite').map((e) => e.textContent)).toEqual(['My places1 place']);
  });

  it('keeps each named row\'s button when the order changes', () => {
    const { redraw } = draw();
    const named = () => new Map(rows().map((row) => [row.querySelector('.wf-jump-name').textContent, row]));
    const before = named();
    redraw({ rows: [...ROWS].reverse() });
    expect([...named().keys()]).toEqual([...ROWS].reverse().map((row) => row.name));
    named().forEach((row, name) => expect(row).toBe(before.get(name)));
  });

  it('leaves Escape to a modal outside the map pane', () => {
    const onOpenChange = vi.fn();
    render(
      <>
        <div className="wf-map-tab">
          <div><RegionsJump open onOpenChange={onOpenChange} rows={ROWS} onSelectRegion={vi.fn()} /></div>
        </div>
        <div role="dialog" aria-modal="true" aria-label="over the map" />
      </>,
    );
    fireEvent.keyDown(rows()[0], { key: 'Escape' });
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

describe('RegionsJump as a map obstacle', () => {
  it('declares the desktop dropdown', () => {
    mockIsMobile = false;
    draw({ initialOpen: true });
    expect(menu()).toHaveAttribute('data-map-obstacle', 'box');
  });
});
