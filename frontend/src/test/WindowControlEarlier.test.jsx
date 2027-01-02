/**
 * `components/map/WindowControl.jsx` — the EARLIER group and the older-day fetch
 * (outcome-rating-plan.md §2 #2, §3 O3b).
 *
 * Pinned here: the header and the Load row (their text, order, accessible name and the press that
 * closes the menu and moves focus to the pill BEFORE the fetch starts); the past sub-headers and
 * rows; today appearing in BOTH groups; `‹` and `←` at the oldest window fetching rather than
 * stepping, with `‹` naming the day; the loading pill with both steppers and the Load row disabled;
 * the O4b seam (`ratedCounts`); and the stylesheet rules, by reading the real `index.css` (jsdom
 * applies none).
 */
import React from 'react';
import {
  describe, it, expect, vi, afterEach, beforeEach,
} from 'vitest';
import {
  render, screen, fireEvent, within, cleanup,
} from '@testing-library/react';
import WindowControl from '../components/map/WindowControl.jsx';
import { setRewind } from '../utils/rewind.js';
import { readAppCss } from './appCss.js';

// The menu names each day against the app clock (`dayNames.js`); pin it to the fixtures' own "today", Fri 16 Oct.
beforeEach(() => setRewind('2026-10-16T09:00:00Z'));
afterEach(() => {
  cleanup();
  setRewind(null);
});

function row(overrides = {}) {
  return {
    id: 'solar:2026-10-16:SUNSET',
    kind: 'solar',
    eventType: 'SUNSET',
    date: '2026-10-16',
    label: 'Today sunset',
    dayLabel: 'Today',
    time: '17:42',
    bestRating: 4,
    scored: true,
    served: true,
    badges: [],
    ...overrides,
  };
}

const past = (date, eventType, dayLabel, time) => row({
  id: `solar:${date}:${eventType}`,
  eventType,
  date,
  past: true,
  served: false,
  scored: false,
  bestRating: null,
  dayLabel,
  label: `${dayLabel} ${eventType.toLowerCase()}`,
  time,
});

const Y_RISE = past('2026-10-15', 'SUNRISE', 'Yesterday', '07:20');
const Y_SET = past('2026-10-15', 'SUNSET', 'Yesterday', '17:44');
const T_RISE = past('2026-10-16', 'SUNRISE', 'Today', '07:22');
const T_SET = row();
const TM_RISE = row({
  id: 'solar:2026-10-17:SUNRISE', eventType: 'SUNRISE', date: '2026-10-17', dayLabel: 'Tomorrow', label: 'Tomorrow sunrise', time: '07:24',
});
const EVENTS = [Y_RISE, Y_SET, T_RISE, T_SET, TM_RISE];

function renderControl(overrides = {}) {
  const onSelect = vi.fn();
  const onLoadOlderDay = vi.fn();
  const utils = render(
    <WindowControl
      events={EVENTS}
      activeIndex={3}
      onSelect={onSelect}
      canLoadOlder
      olderDayLabel="Wed 14"
      onLoadOlderDay={onLoadOlderDay}
      {...overrides}
    />,
  );
  return { onSelect, onLoadOlderDay, ...utils };
}

const openMenu = () => fireEvent.click(screen.getByTestId('wf-win-pill'));

describe('the EARLIER header', () => {
  it('reads Earlier on the left and "rate how it went" on the right, above the windows', () => {
    renderControl();
    openMenu();
    const header = screen.getByTestId('wf-win-earlier');
    expect(header).toHaveTextContent('Earlier');
    expect(within(header).getByText('rate how it went')).toHaveClass('wf-win-earlier-hint');
  });

  it('is drawn when only past rows exist (nothing left to fetch)', () => {
    renderControl({ canLoadOlder: false });
    openMenu();
    expect(screen.getByTestId('wf-win-earlier')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-win-load')).not.toBeInTheDocument();
  });

  it('is drawn when only a day to fetch exists (no past row yet)', () => {
    renderControl({ events: [T_SET, TM_RISE], activeIndex: 0 });
    openMenu();
    expect(screen.getByTestId('wf-win-earlier')).toBeInTheDocument();
    expect(screen.getByTestId('wf-win-load')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-win-sub')).not.toBeInTheDocument();
  });

  it('is absent when there is neither a past row nor a day to fetch', () => {
    renderControl({ events: [T_SET, TM_RISE], activeIndex: 0, canLoadOlder: false });
    openMenu();
    expect(screen.queryByTestId('wf-win-earlier')).not.toBeInTheDocument();
  });
});

describe('the Load row', () => {
  it('names the day it fetches, twice, with the prototype\'s sub-line', () => {
    renderControl();
    openMenu();
    const load = screen.getByTestId('wf-win-load');
    expect(load).toHaveTextContent('Load Wed 14');
    expect(load).toHaveTextContent('or press ‹ past the oldest window · fetches Wed 14');
  });

  it('has an accessible name that says what it fetches (the arrow glyph is decoration)', () => {
    renderControl();
    openMenu();
    expect(screen.getByRole('button', {
      name: 'Load Wed 14 or press ‹ past the oldest window · fetches Wed 14',
    })).toBe(screen.getByTestId('wf-win-load'));
  });

  it('sits first under the header, before the listbox, and outside it (it chooses no window)', () => {
    renderControl();
    openMenu();
    // The head and the body are the menu's two children; the Load row and the listbox are the body's (`WindowMenu`).
    const body = screen.getByTestId('wf-win-menu-body');
    const order = [...body.children].map((el) => el.getAttribute('data-testid'));
    expect(order.indexOf('wf-win-earlier')).toBeLessThan(order.indexOf('wf-win-load'));
    expect(order.indexOf('wf-win-load')).toBeLessThan(order.indexOf('wf-win-listbox'));
    expect(screen.getByTestId('wf-win-listbox')).not.toContainElement(screen.getByTestId('wf-win-load'));
  });

  it('is absent once nothing older can be loaded', () => {
    renderControl({ canLoadOlder: false });
    openMenu();
    expect(screen.queryByTestId('wf-win-load')).not.toBeInTheDocument();
  });

  it('is absent when no loader was handed in, even if the flag says a day exists', () => {
    renderControl({ onLoadOlderDay: null });
    openMenu();
    expect(screen.queryByTestId('wf-win-load')).not.toBeInTheDocument();
  });

  it('closes the menu, focuses the pill BEFORE the fetch starts, then fetches once', () => {
    let focusedAtFetch = null;
    const onLoadOlderDay = vi.fn(() => { focusedAtFetch = document.activeElement; });
    renderControl({ onLoadOlderDay });
    openMenu();
    const load = screen.getByTestId('wf-win-load');
    load.focus();

    fireEvent.click(load);

    expect(onLoadOlderDay).toHaveBeenCalledTimes(1);
    // The row unmounts with the menu and `useRowFocusRescue` will not rescue it, so the pill takes
    // focus in the handler — and has it already when the parent's state change begins.
    expect(focusedAtFetch).toBe(screen.getByTestId('wf-win-pill'));
    expect(screen.queryByTestId('wf-win-menu')).not.toBeInTheDocument();
  });

  it('does not select a window', () => {
    const { onSelect } = renderControl();
    openMenu();
    fireEvent.click(screen.getByTestId('wf-win-load'));
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe('the past days under EARLIER', () => {
  it('draws a sub-header per past day with its rows, sunrise first, then the future days', () => {
    renderControl();
    openMenu();
    const subs = screen.getAllByTestId('wf-win-sub').map((el) => el.textContent);
    expect(subs).toEqual(['Yesterday, Thu 15', 'Today, Fri 16']);
    const ids = screen.getAllByTestId('wf-win-row').map((r) => r.getAttribute('data-ev-id'));
    expect(ids).toEqual([Y_RISE.id, Y_SET.id, T_RISE.id, T_SET.id, TM_RISE.id]);
  });

  const NO_RATINGS = () => new Map([[Y_RISE.id, 0], [Y_SET.id, 0], [T_RISE.id, 0]]);

  it('prints the kind chip, the time and "Not rated" on a past row — and marks it data-past', () => {
    renderControl({ ratedCounts: NO_RATINGS() });
    openMenu();
    const r = screen.getAllByTestId('wf-win-row')[0];
    expect(r).toHaveAttribute('data-past', 'true');
    expect(r).toHaveTextContent('Sunrise');
    expect(r).toHaveTextContent('07:20');
    expect(within(r).getByTestId('wf-win-notrated')).toHaveTextContent('Not rated');
    expect(within(r).queryByTestId('wf-win-rated')).not.toBeInTheDocument();
  });

  it('carries the day in words for a screen reader (the sub-header is outside the option)', () => {
    renderControl({ ratedCounts: NO_RATINGS() });
    openMenu();
    expect(screen.getAllByRole('option')[1]).toHaveAccessibleName(/Sunset\s*Yesterday\s*17:44\s*Not rated/);
  });

  it('reads "{n} rated" from ratedCounts and "Not rated" only for a ZERO count', () => {
    renderControl({ ratedCounts: new Map([[Y_SET.id, 3], [Y_RISE.id, 0], [T_RISE.id, 0]]) });
    openMenu();
    const byId = (id) => screen.getAllByTestId('wf-win-row').find((r) => r.getAttribute('data-ev-id') === id);
    expect(within(byId(Y_SET.id)).getByTestId('wf-win-rated')).toHaveTextContent('3 rated');
    expect(within(byId(Y_RISE.id)).getByTestId('wf-win-notrated')).toBeInTheDocument();
    expect(within(byId(T_RISE.id)).getByTestId('wf-win-notrated')).toBeInTheDocument();
  });

  it('prints NOTHING in the cell for a row whose count is unknown — never a false "Not rated" (O4b)', () => {
    // Y_SET's date has not been read (or the read failed): its id is simply absent from the map.
    renderControl({ ratedCounts: new Map([[Y_RISE.id, 2]]) });
    openMenu();
    const byId = (id) => screen.getAllByTestId('wf-win-row').find((r) => r.getAttribute('data-ev-id') === id);
    const unknown = byId(Y_SET.id);
    expect(unknown).toHaveAttribute('data-past', 'true');
    expect(within(unknown).queryByTestId('wf-win-notrated')).not.toBeInTheDocument();
    expect(within(unknown).queryByTestId('wf-win-rated')).not.toBeInTheDocument();
    expect(unknown).toHaveAccessibleName(/Sunset\s*Yesterday\s*17:44$/);
    expect(within(byId(Y_RISE.id)).getByTestId('wf-win-rated')).toHaveTextContent('2 rated');
  });

  it('prints nothing on any past row when there is no ratings source at all (ratedCounts null — a rewind)', () => {
    renderControl({ ratedCounts: null });
    openMenu();
    expect(screen.queryByTestId('wf-win-notrated')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wf-win-rated')).not.toBeInTheDocument();
  });

  it('draws no count on a SERVED row even when ratedCounts holds its id (today\'s two windows are counted by the pane)', () => {
    renderControl({ ratedCounts: new Map([[TM_RISE.id, 5], [Y_RISE.id, 1]]) });
    openMenu();
    const live = screen.getAllByTestId('wf-win-row').find((r) => r.getAttribute('data-ev-id') === TM_RISE.id);
    expect(live).not.toHaveAttribute('data-past');
    expect(within(live).queryByTestId('wf-win-rated')).not.toBeInTheDocument();
  });

  it('marks the active past row selected and selecting one reports it', () => {
    const { onSelect } = renderControl({ activeIndex: 1 });
    openMenu();
    const rows = screen.getAllByTestId('wf-win-row');
    expect(rows[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(rows[0]);
    expect(onSelect).toHaveBeenCalledWith(Y_RISE);
  });

  it('draws no pick, topic or score on a past row', () => {
    renderControl({
      events: [{ ...Y_RISE, pickKind: 'best', badges: [{ type: 'KING_TIDE' }], bestRating: 5 }, T_SET],
      activeIndex: 1,
    });
    openMenu();
    const r = screen.getAllByTestId('wf-win-row')[0];
    expect(within(r).queryByTestId('wf-win-pick')).not.toBeInTheDocument();
    expect(r.textContent).not.toMatch(/best/);
  });
});

describe('today in BOTH groups (no dedupe)', () => {
  it('shows today\'s elapsed sunrise under the EARLIER sub-header and its sunset under its own Today heading', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderControl();
    openMenu();
    expect(screen.getAllByTestId('wf-win-sub').map((el) => el.textContent)).toContain('Today, Fri 16');
    const days = screen.getAllByTestId('wf-win-day').map((el) => el.textContent);
    expect(days).toEqual(['Today, Fri 16', 'Tomorrow, Sat 17']);
    // Two groups with one date must not collide on a React key.
    const keyWarnings = errors.mock.calls.filter((call) => /same key/.test(String(call[0])));
    expect(keyWarnings).toEqual([]);
    errors.mockRestore();
  });

  it('draws the same Today heading whether or not the date also heads an EARLIER sub-header (no "· today" tail)', () => {
    renderControl({ events: [T_SET, TM_RISE], activeIndex: 0, canLoadOlder: false });
    openMenu();
    expect(screen.getAllByTestId('wf-win-day').map((el) => el.textContent)).toEqual(['Today, Fri 16', 'Tomorrow, Sat 17']);
  });

  it('puts back the rule that separates the past from the future', () => {
    renderControl();
    openMenu();
    const [first, second] = screen.getAllByTestId('wf-win-day');
    expect(first).toHaveClass('wf-win-day-after-earlier');
    expect(second).not.toHaveClass('wf-win-day-after-earlier');
  });
});

describe('day headings (F5a)', () => {
  const NIGHT = row({
    id: 'astro:2026-10-15:ASTRO', kind: 'night', eventType: 'ASTRO', date: '2026-10-15', dayLabel: 'Thu 15 night',
    label: 'Thu 15 night', time: '23:10', served: false, scored: false, bestRating: null,
  });

  it('heads the night still running before dawn (dated yesterday, not past) by its date, never "Yesterday"', () => {
    renderControl({ events: [NIGHT, T_SET], activeIndex: 1, canLoadOlder: false });
    openMenu();
    expect(screen.getAllByTestId('wf-win-day').map((el) => el.textContent)).toEqual(['Thu 15', 'Today, Fri 16']);
  });

  it('names the days against the map\'s own todayStr prop, not the app clock', () => {
    setRewind('2026-01-01T09:00:00Z'); // the app clock is elsewhere
    renderControl({ events: [T_SET, TM_RISE], activeIndex: 0, canLoadOlder: false, todayStr: '2026-10-16' });
    openMenu();
    expect(screen.getAllByTestId('wf-win-day').map((el) => el.textContent)).toEqual(['Today, Fri 16', 'Tomorrow, Sat 17']);
  });
});

describe('stepping back past the oldest window fetches', () => {
  it('turns ‹ on the oldest window into the fetch, named for the day, instead of disabling it', () => {
    const { onSelect, onLoadOlderDay } = renderControl({ activeIndex: 0 });
    const prev = screen.getByTestId('wf-win-prev');
    expect(prev).toBeEnabled();
    expect(prev).toHaveAccessibleName('Load Wed 14');

    fireEvent.click(prev);

    expect(onLoadOlderDay).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('does the same on ArrowLeft', () => {
    const { onSelect, onLoadOlderDay } = renderControl({ activeIndex: 0 });
    fireEvent.keyDown(screen.getByTestId('wf-win-pill'), { key: 'ArrowLeft' });
    expect(onLoadOlderDay).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('moves focus to the pill before the fetch, so a ‹ about to be disabled does not drop it to <body>', () => {
    let focusedAtFetch = null;
    const onLoadOlderDay = vi.fn(() => { focusedAtFetch = document.activeElement; });
    renderControl({ activeIndex: 0, onLoadOlderDay });
    screen.getByTestId('wf-win-prev').focus();
    fireEvent.click(screen.getByTestId('wf-win-prev'));
    expect(focusedAtFetch).toBe(screen.getByTestId('wf-win-pill'));
  });

  it('keeps ‹ as "Previous event" and an ordinary step anywhere but the oldest window', () => {
    const { onSelect, onLoadOlderDay } = renderControl({ activeIndex: 1 });
    expect(screen.getByTestId('wf-win-prev')).toHaveAccessibleName('Previous event, past');
    fireEvent.click(screen.getByTestId('wf-win-prev'));
    expect(onSelect).toHaveBeenCalledWith(Y_RISE);
    expect(onLoadOlderDay).not.toHaveBeenCalled();
  });

  it('disables ‹ on the oldest window once nothing older can be loaded (T-4, or loaded-empty)', () => {
    const { onLoadOlderDay } = renderControl({ activeIndex: 0, canLoadOlder: false });
    const prev = screen.getByTestId('wf-win-prev');
    expect(prev).toBeDisabled();
    expect(prev).toHaveAccessibleName('Previous event');
    fireEvent.keyDown(screen.getByTestId('wf-win-pill'), { key: 'ArrowLeft' });
    expect(onLoadOlderDay).not.toHaveBeenCalled();
  });

  it('leaves › alone', () => {
    const { onSelect } = renderControl({ activeIndex: 0 });
    fireEvent.click(screen.getByTestId('wf-win-next'));
    expect(onSelect).toHaveBeenCalledWith(Y_SET);
  });
});

describe('an older day that loaded with no rows (§4 #15, amended 2026-10-17)', () => {
  const NONE = 'No stored forecast for Thu 15';
  const noneProps = { emptyOlderDayLabel: 'Thu 15' };

  it('draws a quiet, non-interactive line in the Load row\'s place, ABOVE the Load row for the next older day', () => {
    renderControl({ ...noneProps, olderDayLabel: 'Wed 14' });
    openMenu();
    const line = screen.getByTestId('wf-win-none');
    expect(line).toHaveTextContent(NONE);
    expect(line).toHaveClass('wf-win-none');
    expect(line.tagName).toBe('DIV');
    expect(line).not.toHaveAttribute('role');
    expect(within(line).queryByRole('button')).not.toBeInTheDocument();
    const load = screen.getByTestId('wf-win-load');
    expect(load).toHaveTextContent('Load Wed 14');
    expect(line.compareDocumentPosition(load) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('wf-win-earlier').compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();
    // The line is outside the listbox: it chooses no window, and the listbox admits only options.
    expect(screen.getByTestId('wf-win-listbox')).not.toContainElement(line);
  });

  it('leaves ‹ fetching the next older day, and presses on the line do nothing', () => {
    const { onLoadOlderDay } = renderControl({ ...noneProps, activeIndex: 0, olderDayLabel: 'Wed 14' });
    expect(screen.getByTestId('wf-win-prev')).toHaveAccessibleName('Load Wed 14');
    openMenu();
    fireEvent.click(screen.getByTestId('wf-win-none'));
    expect(onLoadOlderDay).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('wf-win-load'));
    expect(onLoadOlderDay).toHaveBeenCalledTimes(1);
  });

  it('is absent when the day had rows (no label)', () => {
    renderControl();
    openMenu();
    expect(screen.queryByTestId('wf-win-none')).not.toBeInTheDocument();
    expect(screen.getByTestId('wf-win-status')).toBeEmptyDOMElement();
  });

  it('stays at the T-4 floor, where no Load row follows, so the disabled ‹ is explained', () => {
    renderControl({
      ...noneProps, events: [T_SET, TM_RISE], activeIndex: 0, canLoadOlder: false, olderDayLabel: null,
    });
    expect(screen.getByTestId('wf-win-prev')).toBeDisabled();
    openMenu();
    expect(screen.getByTestId('wf-win-earlier')).toBeInTheDocument();
    expect(screen.getByTestId('wf-win-none')).toHaveTextContent(NONE);
    expect(screen.queryByTestId('wf-win-load')).not.toBeInTheDocument();
  });

  it('describes the disabled ‹ at the floor by the status line, and only then', () => {
    renderControl({
      ...noneProps, events: [T_SET, TM_RISE], activeIndex: 0, canLoadOlder: false, olderDayLabel: null,
    });
    expect(screen.getByTestId('wf-win-prev')).toHaveAccessibleDescription(NONE);
    cleanup();
    renderControl({ events: [T_SET, TM_RISE], activeIndex: 0, canLoadOlder: false, olderDayLabel: null });
    expect(screen.getByTestId('wf-win-prev')).not.toHaveAttribute('aria-describedby');
  });

  it('is announced through the one status region, which is the same element, and clears with the line', () => {
    const { rerender } = renderControl({ activeIndex: 2, olderDayLoadingLabel: 'Thu 15' });
    const status = screen.getByTestId('wf-win-status');
    expect(status).toHaveTextContent('Loading Thu 15…');

    const rerenderWith = (extra) => rerender(
      <WindowControl
        events={EVENTS}
        activeIndex={2}
        onSelect={() => {}}
        canLoadOlder
        olderDayLabel="Wed 14"
        onLoadOlderDay={() => {}}
        {...extra}
      />,
    );
    // The fetch ends with no rows: the SAME live region now says so (a region added with its text is not read).
    rerenderWith(noneProps);
    expect(screen.getByTestId('wf-win-status')).toBe(status);
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveTextContent(NONE);

    // The next day loads WITH rows: the line and the announcement go.
    rerenderWith({});
    expect(status).toBeEmptyDOMElement();
  });

  it('says Loading while a fetch is out, even if an earlier day is empty', () => {
    renderControl({ ...noneProps, activeIndex: 2, olderDayLoadingLabel: 'Wed 14' });
    expect(screen.getByTestId('wf-win-status')).toHaveTextContent('Loading Wed 14…');
  });

  it('is announced when the day is empty even with the menu closed', () => {
    renderControl({ ...noneProps, activeIndex: 2 });
    expect(screen.getByTestId('wf-win-status')).toHaveTextContent(NONE);
    expect(screen.queryByTestId('wf-win-none')).not.toBeInTheDocument();
  });

  it('the stylesheet gives it the Load row\'s sub-line voice (tabular 10px, muted ink)', () => {
    const css = readAppCss();
    const rule = css.match(/\.wf-win-none\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toMatch(/font-variant-numeric:\s*tabular-nums/);
    expect(rule).toMatch(/font-size:\s*10px/);
    expect(rule).toMatch(/color:\s*var\(--color-ink-3\)/);
    expect(rule).not.toMatch(/cursor:\s*pointer/);
  });
});

describe('while an older day is loading', () => {
  const loadingProps = { olderDayLoadingLabel: 'Wed 14' };

  it('reads "Loading Wed 14…" on the pill, which is aria-busy', () => {
    renderControl({ activeIndex: 0, ...loadingProps });
    const pill = screen.getByTestId('wf-win-pill');
    expect(pill).toHaveTextContent('Loading Wed 14…');
    expect(pill).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('wf-win-loading')).toHaveClass('wf-win-label');
    expect(screen.queryByTestId('wf-win-past')).not.toBeInTheDocument();
  });

  it('is not busy otherwise', () => {
    renderControl();
    expect(screen.getByTestId('wf-win-pill')).not.toHaveAttribute('aria-busy');
  });

  it('disables both steppers, and neither key steps or fetches again', () => {
    const { onSelect, onLoadOlderDay } = renderControl({ activeIndex: 2, ...loadingProps });
    expect(screen.getByTestId('wf-win-prev')).toBeDisabled();
    expect(screen.getByTestId('wf-win-next')).toBeDisabled();
    const pill = screen.getByTestId('wf-win-pill');
    fireEvent.keyDown(pill, { key: 'ArrowLeft' });
    fireEvent.keyDown(pill, { key: 'ArrowRight' });
    expect(onSelect).not.toHaveBeenCalled();
    expect(onLoadOlderDay).not.toHaveBeenCalled();
  });

  it('names the disabled ‹ "Previous event", not the fetch it is not offering', () => {
    renderControl({ activeIndex: 0, ...loadingProps });
    expect(screen.getByTestId('wf-win-prev')).toHaveAccessibleName('Previous event');
  });

  it('disables the Load row in an open menu', () => {
    const { onLoadOlderDay } = renderControl({ activeIndex: 2, ...loadingProps });
    openMenu();
    const load = screen.getByTestId('wf-win-load');
    expect(load).toBeDisabled();
    fireEvent.click(load);
    expect(onLoadOlderDay).not.toHaveBeenCalled();
  });

  it('announces the fetch in an always-mounted status region, and clears it when the fetch ends', () => {
    const { rerender } = renderControl({ activeIndex: 2 });
    const status = screen.getByTestId('wf-win-status');
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toBeEmptyDOMElement();

    rerender(
      <WindowControl
        events={EVENTS}
        activeIndex={2}
        onSelect={() => {}}
        canLoadOlder
        olderDayLabel="Wed 14"
        olderDayLoadingLabel="Wed 14"
        onLoadOlderDay={() => {}}
      />,
    );
    // The SAME element: a live region added together with its text is not announced.
    expect(screen.getByTestId('wf-win-status')).toBe(status);
    expect(status).toHaveTextContent('Loading Wed 14…');

    rerender(
      <WindowControl
        events={EVENTS}
        activeIndex={2}
        onSelect={() => {}}
        canLoadOlder
        olderDayLabel="Tue 13"
        onLoadOlderDay={() => {}}
      />,
    );
    expect(status).toBeEmptyDOMElement();
  });

  it('keeps the pill\'s own menu reachable (the pill is not disabled)', () => {
    renderControl({ activeIndex: 2, ...loadingProps });
    expect(screen.getByTestId('wf-win-pill')).toBeEnabled();
  });
});

describe('opening the menu keeps the window on screen in view', () => {
  // jsdom has no layout, so the offsets the scroll reads are supplied: the menu is 420px tall and the
  // active row sits below its fold (the EARLIER group above it is what pushes it there).
  const originals = {};
  let scrollTop = 0;
  const define = (prop, getter, setter) => {
    originals[prop] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop);
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, get: getter, set: setter });
  };
  // The BODY is the scroll box (`WindowMenu`: the pull-down is a non-scrolling head over it).
  const isBody = (el) => el.getAttribute('data-testid') === 'wf-win-menu-body';
  const rectOf = Element.prototype.getBoundingClientRect;

  afterEach(() => {
    for (const prop of Object.keys(originals)) {
      if (originals[prop]) Object.defineProperty(HTMLElement.prototype, prop, originals[prop]);
      else delete HTMLElement.prototype[prop];
      delete originals[prop];
    }
    Element.prototype.getBoundingClientRect = rectOf;
    scrollTop = 0;
  });

  function layout({ rowTop, rowHeight = 47, menuScrollTop = 0 }) {
    scrollTop = menuScrollTop;
    // The row's offset inside the body's content is `rowTop`, its day heading 30px above it; on screen each is that less
    // how far the body has scrolled.
    const headingTop = rowTop - 30;
    Element.prototype.getBoundingClientRect = function rect() {
      const heading = ['wf-win-day', 'wf-win-sub'].includes(this.getAttribute('data-testid'));
      let top = 0;
      if (this.getAttribute('aria-selected') === 'true') top = rowTop - scrollTop;
      else if (heading) top = headingTop - scrollTop;
      return {
        top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top,
      };
    };
    define('offsetHeight', function offsetHeight() { return this.getAttribute('aria-selected') === 'true' ? rowHeight : 0; });
    define('clientHeight', function clientHeight() { return isBody(this) ? 420 : 0; });
    define('scrollTop', function get() { return isBody(this) ? scrollTop : 0; }, function set(v) { if (isBody(this)) scrollTop = v; });
  }

  it('opens on the active day heading when the row is below the fold of the list', () => {
    layout({ rowTop: 500 });
    renderControl({ activeIndex: 3 });
    openMenu();
    expect(scrollTop).toBe(470);
  });

  it('comes back up to the active day heading from further down', () => {
    layout({ rowTop: 70, menuScrollTop: 200 });
    renderControl({ activeIndex: 3 });
    openMenu();
    expect(scrollTop).toBe(40);
  });

  it('puts the heading on top even when the active row was already in view', () => {
    layout({ rowTop: 100 });
    renderControl({ activeIndex: 3 });
    openMenu();
    expect(scrollTop).toBe(70);
  });
});

describe('the stylesheet (jsdom applies none, so the real rules are read)', () => {
  const css = readAppCss().replace(/\/\*[\s\S]*?\*\//g, '');
  const bodyOf = (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\:]/g, '\\$&');
    const match = css.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`));
    return match ? match[1] : null;
  };
  const decl = (body, prop) => {
    const m = body?.match(new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([^;]+);`));
    return m ? m[1].trim() : null;
  };

  it('.wf-win-earlier is the prototype\'s .wday.ear: 10px / 600, sentence case, space-between', () => {
    const body = bodyOf('.wf-win-earlier');
    expect(body).not.toBeNull();
    expect(decl(body, 'font-size')).toBe('var(--fs-kicker)');
    expect(decl(body, 'font-weight')).toBe('600');
    expect(decl(body, 'letter-spacing')).toBeNull();
    expect(decl(body, 'text-transform')).toBeNull();
    expect(decl(body, 'justify-content')).toBe('space-between');
  });

  it('the hint is not tracked, weight 400', () => {
    const body = bodyOf('.wf-win-earlier-hint');
    expect(decl(body, 'text-transform')).toBeNull();
    expect(decl(body, 'letter-spacing')).toBe('0');
    expect(decl(body, 'font-weight')).toBe('400');
  });

  it('.wf-win-sub is 10px / 600 in ink-2', () => {
    const body = bodyOf('.wf-win-sub');
    expect(decl(body, 'font-size')).toBe('10px');
    expect(decl(body, 'font-weight')).toBe('600');
    expect(decl(body, 'color')).toBe('var(--color-ink-2)');
  });

  it('the Load row\'s chip is teal on a 1px tide-at-35% border, its title teal', () => {
    const chip = bodyOf('.wf-win-load-chip');
    expect(decl(chip, 'color')).toBe('var(--color-tide)');
    expect(decl(chip, 'border')).toBe('1px solid color-mix(in srgb, var(--color-tide) 35%, transparent)');
    expect(decl(bodyOf('.wf-win-load-title'), 'color')).toBe('var(--color-tide)');
  });

  it('the divider under the EARLIER group out-specifies `.wf-win-day:first-child`, which would otherwise strip it', () => {
    // Every day heading is the first child of its own wrapper, so `:first-child` (a class' worth of
    // specificity) matches them all; a bare single-class selector loses to it whatever the source order.
    expect(css).toMatch(/\.wf-win-day\.wf-win-day-after-earlier\s*\{[^}]*border-top:\s*1px solid/);
    expect(css).not.toMatch(/(^|\})\s*\.wf-win-day-after-earlier\s*\{/);
  });

  it('the phone Load row\'s chip does not shrink (a long sub-line would clip it)', () => {
    expect(decl(bodyOf('.wf-map-peek-load .wf-hc-sun'), 'flex-shrink')).toBe('0');
  });

  it('a disabled Load row dims as the disabled steppers do', () => {
    expect(decl(bodyOf('.wf-win-load:disabled'), 'opacity')).toBe(decl(bodyOf('.wf-win-step:disabled'), 'opacity') === '0.35' ? '0.35' : null);
  });

  it('the Load row\'s sub-line wraps (it is wider than the menu at 320px)', () => {
    expect(decl(bodyOf('.wf-win-load-sub'), 'white-space')).toBe('normal');
  });

  it('the loading label adds colour and weight only — nothing that could move the fixed pill width', () => {
    const body = bodyOf('.wf-win-loading');
    expect(body).not.toBeNull();
    const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]).sort();
    expect(props).toEqual(['color', 'font-weight']);
  });

  it('a past row\'s time is ink-2 and "Not rated" is quieter than a real score', () => {
    expect(decl(bodyOf('.wf-win-row-pasttime'), 'color')).toBe('var(--color-ink-2)');
    expect(decl(bodyOf('.wf-win-notrated'), 'color')).toBe('var(--color-ink-a60)');
  });
});
