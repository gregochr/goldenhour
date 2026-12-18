import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen, within,
} from '@testing-library/react';

vi.mock('../api/areasApi.js', () => ({ fetchAreaDirectory: vi.fn(), fetchAreaOutlook: vi.fn() }));
vi.mock('../api/favouritesApi.js', () => ({ fetchFavourites: vi.fn(), setFavourite: vi.fn() }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

import FurtherAhead from '../components/FurtherAhead.jsx';
import { withFavourites } from './favouritesKit.jsx';
import { labelInNameResult } from './labelInNameCheck.js';

/**
 * Fell F5h (D12): Further ahead's month bar, its family tiles, and the desktop list + detail. The default test matchMedia
 * never matches, which is the phone layout; a desktop test swaps in a matcher that answers the 1024 px query.
 */

const TODAY = '2026-08-09';
const PERSEIDS = 'meteor:2026-08-12:2026-08-12';
const SPRING = 'spring-tide:2026-08-12:2026-08-13';
const MOON = 'supermoon:2026-09-05:2026-09-05';
const ODD = 'odd:2026-10-02:2026-10-02';

const wireEntry = (over = {}) => ({
  id: PERSEIDS,
  type: 'meteor',
  startDate: '2026-08-12',
  endDate: '2026-08-12',
  kind: 'ALMANAC',
  family: 'night-sky',
  title: 'Perseids',
  superlative: null,
  metric: '~100/hr',
  prose: 'Meteors across the dark sky.',
  facts: [
    { segments: [{ text: 'peak', tone: 'base' }, { text: '02:00', tone: 'strong' }] },
    { segments: [{ text: 'moon 20% lit', tone: 'base' }] },
  ],
  threshold: null,
  action: { label: 'Show dark-sky spots for 12 Aug →', kind: 'dark-sky-spots', date: '2026-08-12' },
  ...over,
});

const ENTRIES = [
  wireEntry(),
  wireEntry({
    id: SPRING, type: 'spring-tide', family: 'coastal', title: 'Spring tide run', metric: '4.5 m', prose: 'Wide foreshore.',
    facts: [{ segments: [{ text: 'range 4.5 m', tone: 'base' }] }],
    endDate: '2026-08-13', action: { label: 'Show coastal spots for 12 Aug →', kind: 'coastal-spots', date: '2026-08-12' },
  }),
  wireEntry({
    id: MOON, type: 'supermoon', family: 'sun-moon', title: 'Supermoon', metric: null, startDate: '2026-09-05',
    endDate: '2026-09-05', prose: 'A big moon.', facts: [],
    action: { label: 'Show coastal spots for 5 Sep →', kind: 'coastal-spots', date: '2026-09-05' },
  }),
  wireEntry({
    id: ODD, type: 'odd', family: 'plasma', title: 'Something new', metric: null, startDate: '2026-10-02',
    endDate: '2026-10-02', prose: 'A family this build has not met.', facts: [],
    action: { label: 'Show coastal spots for 2 Oct →', kind: 'coastal-spots', date: '2026-10-02' },
  }),
];
const COUNTS = { fixed: 4, forecast: 0, byFamily: { 'night-sky': 1, coastal: 1, 'sun-moon': 1, plasma: 1 } };

const pane = (props = {}) => (
  <FurtherAhead
    id="further-ahead-section"
    headingId="further-ahead-h"
    status="ready"
    events={{ entries: ENTRIES, counts: COUNTS }}
    todayStr={TODAY}
    onRetry={vi.fn()}
    onGoToPlan={vi.fn()}
    onShowOnMap={vi.fn()}
    {...props}
  />
);

const originalMatchMedia = globalThis.matchMedia;
function useDesktopWidth() {
  globalThis.matchMedia = (query) => ({
    matches: query === '(min-width: 1024px)',
    media: query,
    addEventListener() {},
    removeEventListener() {},
  });
}

const rowOf = (entryId) => document.querySelector(`[data-entry-id="${entryId}"] [data-testid="coming-up-row"]`);
const entryEl = (entryId) => document.querySelector(`[data-entry-id="${entryId}"]`);

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.clearAllMocks();
});

/** jsdom never scrolls: a test of the scroll handler sets where the page is. */
function scrolledTo(y, height = 5000) {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
  Object.defineProperty(document.documentElement, 'scrollHeight', { value: height, configurable: true });
}

afterEach(() => {
  scrolledTo(0, 0);
  cleanup();
  globalThis.matchMedia = originalMatchMedia;
});

describe('the month bar', () => {
  it('draws one real button per month that holds a row, in a labelled group', () => {
    render(withFavourites(pane()));
    const bar = screen.getByRole('group', { name: 'Jump to month' });
    const chips = within(bar).getAllByRole('button');
    expect(chips.map((chip) => chip.textContent)).toEqual(['Aug', 'Sep', 'Oct']);
    // WCAG 2.5.3: the accessible name is the visible word.
    expect(chips[0]).toHaveAccessibleName('Aug');
    expect(chips[1]).toHaveAccessibleName('Sep');
    expect(chips[2]).toHaveAccessibleName('Oct');
    expect(bar.textContent).not.toMatch(/\d/);
  });

  it('passes the label-in-name check', async () => {
    render(withFavourites(pane()));
    const result = await labelInNameResult(screen.getByTestId('coming-up-month-bar'));
    expect(result.violations).toBe(0);
    expect(result.incomplete).toBe(0);
  });

  it('marks the first month current, and a tap scrolls to that month rule and marks it current', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(withFavourites(pane()));
    const chips = screen.getAllByTestId('coming-up-month-chip');
    expect(chips[0]).toHaveAttribute('aria-current', 'true');
    expect(chips[2]).not.toHaveAttribute('aria-current');
    fireEvent.click(chips[2]);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.instances[0]).toHaveAttribute('data-month-key', '2026-10');
    expect(scrollIntoView.mock.instances[0]).toHaveAttribute('data-testid', 'coming-up-month');
    expect(chips[2]).toHaveAttribute('aria-current', 'true');
    expect(chips[0]).not.toHaveAttribute('aria-current');
  });

  it('keeps the first month current at the very top of the page, whatever the rules measure', () => {
    render(withFavourites(pane()));
    const rules = screen.getAllByTestId('coming-up-month');
    rules.forEach((rule) => { rule.getBoundingClientRect = () => ({ top: -900 }); });
    const frame = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((fn) => { fn(); return 1; });
    fireEvent.scroll(window);
    frame.mockRestore();
    expect(screen.getAllByTestId('coming-up-month-chip')[0]).toHaveAttribute('aria-current', 'true');
  });

  it('follows the scroll: the last month rule at or above the pinned stack is current', () => {
    scrolledTo(600);
    render(withFavourites(pane()));
    const rules = screen.getAllByTestId('coming-up-month');
    rules[0].getBoundingClientRect = () => ({ top: -400 });
    rules[1].getBoundingClientRect = () => ({ top: -10 });
    rules[2].getBoundingClientRect = () => ({ top: 500 });
    const frame = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((fn) => { fn(); return 1; });
    fireEvent.scroll(window);
    frame.mockRestore();
    const chips = screen.getAllByTestId('coming-up-month-chip');
    expect(chips[1]).toHaveAttribute('aria-current', 'true');
    expect(chips[0]).not.toHaveAttribute('aria-current');
  });

  it('leaves the tapped month current while the page settles, then follows the scroll again', () => {
    Element.prototype.scrollIntoView = vi.fn();
    scrolledTo(600);
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    render(withFavourites(pane()));
    const rules = screen.getAllByTestId('coming-up-month');
    rules.forEach((rule, i) => { rule.getBoundingClientRect = () => ({ top: i === 0 ? -50 : 900 }); });
    const queue = [];
    const frame = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((fn) => { queue.push(fn); return queue.length; });
    const flush = () => act(() => { queue.splice(0).forEach((fn) => fn()); });
    const chips = screen.getAllByTestId('coming-up-month-chip');
    fireEvent.click(chips[2]);
    fireEvent.scroll(window);
    flush();
    expect(chips[2]).toHaveAttribute('aria-current', 'true');
    now.mockReturnValue(2000);
    fireEvent.scroll(window);
    flush();
    expect(chips[0]).toHaveAttribute('aria-current', 'true');
    frame.mockRestore();
    now.mockRestore();
  });

  it('at the very bottom of a short page the last month rule on screen is current', () => {
    scrolledTo(4300, 5000);
    Object.defineProperty(window, 'innerHeight', { value: 700, configurable: true });
    render(withFavourites(pane()));
    const rules = screen.getAllByTestId('coming-up-month');
    rules[0].getBoundingClientRect = () => ({ top: -900 });
    rules[1].getBoundingClientRect = () => ({ top: 300 });
    rules[2].getBoundingClientRect = () => ({ top: 650 });
    const frame = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((fn) => { fn(); return 1; });
    fireEvent.scroll(window);
    frame.mockRestore();
    expect(screen.getAllByTestId('coming-up-month-chip')[2]).toHaveAttribute('aria-current', 'true');
  });

  it('measures the line from the month bar\'s own bottom edge', () => {
    scrolledTo(600);
    render(withFavourites(pane()));
    screen.getByTestId('coming-up-month-bar').parentElement.getBoundingClientRect = () => ({ bottom: 140 });
    const rules = screen.getAllByTestId('coming-up-month');
    rules[0].getBoundingClientRect = () => ({ top: -300 });
    rules[1].getBoundingClientRect = () => ({ top: 135 });
    rules[2].getBoundingClientRect = () => ({ top: 142 });
    const frame = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((fn) => { fn(); return 1; });
    fireEvent.scroll(window);
    frame.mockRestore();
    expect(screen.getAllByTestId('coming-up-month-chip')[1]).toHaveAttribute('aria-current', 'true');
  });

  it('moves focus to the tapped month rule, so the next Tab enters that month', () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(withFavourites(pane()));
    const chip = screen.getAllByTestId('coming-up-month-chip')[1];
    chip.focus();
    fireEvent.click(chip);
    const rule = screen.getAllByTestId('coming-up-month')[1];
    expect(rule).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).toBe(rule);
  });

  it('reads the first month when no rule is on screen at the bottom of the page, and works without a pin or an observer', () => {
    scrolledTo(4300, 5000);
    Object.defineProperty(window, 'innerHeight', { value: 700, configurable: true });
    vi.stubGlobal('ResizeObserver', undefined);
    render(withFavourites(pane()));
    screen.getAllByTestId('coming-up-month').forEach((rule) => { rule.getBoundingClientRect = () => ({ top: 900 }); });
    const frame = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((fn) => { fn(); return 1; });
    fireEvent.scroll(window);
    expect(screen.getAllByTestId('coming-up-month-chip')[0]).toHaveAttribute('aria-current', 'true');
    // Mid-page with the pin gone, the line is the top of the page.
    scrolledTo(300, 5000);
    const firstChip = screen.getAllByTestId('coming-up-month-chip')[0];
    document.querySelector('.wf-cu-mbar-pin').remove();
    screen.getAllByTestId('coming-up-month').forEach((rule, i) => { rule.getBoundingClientRect = () => ({ top: i === 0 ? -50 : 400 }); });
    fireEvent.scroll(window);
    frame.mockRestore();
    vi.unstubAllGlobals();
    expect(firstChip).toHaveAttribute('aria-current', 'true');
  });

  it('coalesces scroll events inside one frame into one measurement', () => {
    render(withFavourites(pane()));
    const frames = [];
    const frame = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((fn) => { frames.push(fn); return frames.length; });
    fireEvent.scroll(window);
    fireEvent.scroll(window);
    expect(frames).toHaveLength(1);
    frame.mockRestore();
  });

  it('is not drawn when only one month holds a row', () => {
    render(withFavourites(pane({ events: { entries: ENTRIES.slice(0, 2), counts: COUNTS } })));
    expect(screen.queryByTestId('coming-up-month-bar')).toBeNull();
  });

  it('is not drawn while the feed is empty', () => {
    render(withFavourites(pane({ events: { entries: [], counts: COUNTS } })));
    expect(screen.queryByTestId('coming-up-month-bar')).toBeNull();
    expect(screen.queryByTestId('further-ahead-body')).toBeNull();
  });
});

describe('the family tile', () => {
  it('draws one decorative tile per row from the served family, and an unknown family falls back', () => {
    render(withFavourites(pane()));
    const family = (id) => within(entryEl(id)).getByTestId('coming-up-tile').getAttribute('data-family');
    expect(family(PERSEIDS)).toBe('night-sky');
    expect(family(SPRING)).toBe('coastal');
    expect(family(MOON)).toBe('sun-moon');
    expect(family(ODD)).toBe('other');
    within(entryEl(ODD)).getByTestId('coming-up-tile').querySelectorAll('svg').forEach((svg) => {
      expect(svg.querySelector('rect')).not.toBeNull();
    });
    expect(within(entryEl(PERSEIDS)).getByTestId('coming-up-tile')).toHaveAttribute('aria-hidden', 'true');
  });

  it('keeps the row name free of the tile', () => {
    render(withFavourites(pane()));
    expect(rowOf(SPRING)).toHaveAccessibleName(/^Spring tide run.*,\s*12.*Aug\s*4\.5 m$/);
  });
});

describe('the phone and tablet layout (below 1024 px)', () => {
  it('stacks the list, draws no detail panel, and still opens rows in place', () => {
    render(withFavourites(pane()));
    expect(screen.getByTestId('further-ahead-body')).toHaveAttribute('data-layout', 'stack');
    expect(screen.queryByTestId('further-ahead-detail')).toBeNull();
    expect(rowOf(SPRING)).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(rowOf(SPRING));
    expect(rowOf(SPRING)).toHaveAttribute('aria-expanded', 'true');
  });

  it('draws the opened row\'s facts one per line, with no middot between them', () => {
    render(withFavourites(pane()));
    fireEvent.click(rowOf(PERSEIDS));
    const facts = within(entryEl(PERSEIDS)).getAllByTestId('coming-up-fact');
    expect(facts.map((fact) => fact.tagName)).toEqual(['LI', 'LI']);
    expect(facts.map((fact) => fact.textContent)).toEqual(['peak 02:00', 'moon 20% lit']);
    expect(entryEl(PERSEIDS).querySelector('.wf-cu-facts-line').textContent).not.toContain('·');
  });
});

describe('the desktop layout (1024 px and wider)', () => {
  beforeEach(useDesktopWidth);

  it('draws the list and a detail panel side by side, selecting the first row on arrival', () => {
    render(withFavourites(pane()));
    expect(screen.getByTestId('further-ahead-body')).toHaveAttribute('data-layout', 'split');
    expect(entryEl(PERSEIDS)).toHaveAttribute('data-selected', 'true');
    expect(rowOf(PERSEIDS)).toHaveAttribute('aria-current', 'true');
    const detail = screen.getByRole('region', { name: 'Perseids' });
    expect(detail).toBe(screen.getByTestId('further-ahead-detail'));
    expect(detail.tagName).toBe('SECTION');
    expect(detail).not.toHaveAttribute('role', 'dialog');
    expect(within(detail).getByRole('heading', { level: 3, name: 'Perseids' })).toBeInTheDocument();
    expect(within(detail).getByTestId('further-ahead-detail-metric')).toHaveTextContent('~100/hr');
    expect(within(detail).getByText('Meteors across the dark sky.')).toBeInTheDocument();
  });

  it('selects the first WATCHED row on arrival, else the first', () => {
    render(withFavourites(pane(), { dates: ['spring-tide:2026-08-12'] }));
    expect(entryEl(SPRING)).toHaveAttribute('data-selected', 'true');
    expect(screen.getByRole('region', { name: 'Spring tide run' })).toBeInTheDocument();
    expect(entryEl(PERSEIDS)).not.toHaveAttribute('data-selected');
  });

  it('draws one-line rows (tile, title, date, figure) that open nothing in place', () => {
    render(withFavourites(pane()));
    const row = rowOf(SPRING);
    expect(row).not.toHaveAttribute('aria-expanded');
    expect(within(row).getByTestId('coming-up-tile')).toBeInTheDocument();
    expect(within(row).getByTestId('coming-up-title')).toHaveTextContent('Spring tide run');
    expect(within(row).getByTestId('coming-up-date')).toBeInTheDocument();
    expect(within(row).getByTestId('coming-up-metric')).toHaveTextContent('4.5 m');
    expect(within(entryEl(SPRING)).queryByTestId('coming-up-panel')).toBeNull();
    expect(row.textContent).not.toContain('·');
  });

  it('selecting a row swaps the detail and moves no focus', () => {
    render(withFavourites(pane()));
    const trigger = rowOf(MOON);
    trigger.focus();
    fireEvent.click(trigger);
    expect(screen.getByRole('region', { name: 'Supermoon' })).toBeInTheDocument();
    expect(entryEl(MOON)).toHaveAttribute('data-selected', 'true');
    expect(entryEl(PERSEIDS)).not.toHaveAttribute('data-selected');
    expect(document.activeElement).toBe(trigger);
    // The detail holds what an opened phone row holds, once.
    expect(screen.getAllByTestId('coming-up-panel')).toHaveLength(1);
  });

  it('keeps the reader\'s pick while that row is drawn, and falls back when a filter hides it', () => {
    render(withFavourites(pane()));
    fireEvent.click(rowOf(MOON));
    expect(screen.getByRole('region', { name: 'Supermoon' })).toBeInTheDocument();
    fireEvent.click(screen.getAllByTestId('coming-up-chip').find((chip) => chip.getAttribute('data-chip') === 'coastal'));
    expect(screen.queryByRole('region', { name: 'Supermoon' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Spring tide run' })).toBeInTheDocument();
  });

  it('draws the month bar at the top of the list column', () => {
    render(withFavourites(pane()));
    const column = screen.getByTestId('further-ahead-body').firstElementChild;
    expect(column.firstElementChild.firstElementChild).toBe(screen.getByTestId('coming-up-month-bar'));
  });

  it('draws the facts one per line in the detail, with no middot between them', () => {
    render(withFavourites(pane()));
    const facts = within(screen.getByTestId('further-ahead-detail')).getAllByTestId('coming-up-fact');
    expect(facts.map((fact) => fact.textContent)).toEqual(['peak 02:00', 'moon 20% lit']);
    expect(screen.getByTestId('further-ahead-detail').querySelector('.wf-cu-facts-line').textContent).not.toContain('·');
  });

  it('names the detail panel region from the title and passes the label-in-name check on the list', async () => {
    render(withFavourites(pane()));
    const result = await labelInNameResult(rowOf(PERSEIDS));
    expect(result.violations).toBe(0);
    expect(result.incomplete).toBe(0);
  });

  it('marks a row New in its title line, and leaves the others plain', () => {
    const fresh = ENTRIES.map((entry) => ({ ...entry, enteredWindow: entry.id === SPRING ? '2026-08-08' : '2026-07-01' }));
    render(withFavourites(pane({ events: { entries: fresh, counts: COUNTS }, comingUpLastSeenDate: '2026-08-01' })));
    expect(within(rowOf(SPRING)).getByTestId('coming-up-new-flag')).toHaveTextContent('New');
    expect(within(rowOf(PERSEIDS)).queryByTestId('coming-up-new-flag')).toBeNull();
  });

  it('draws a detail with no figure and no prose for a sparse entry, and a tide delta where no sparkline can draw', () => {
    const sparse = ENTRIES.map((entry) => (entry.id === MOON
      ? { ...entry, prose: null, detail: 'Served detail.', tide: { range: 4.1, delta: 0.6 } } : entry));
    render(withFavourites(pane({ events: { entries: sparse, counts: COUNTS } })));
    fireEvent.click(rowOf(MOON));
    const detail = screen.getByRole('region', { name: 'Supermoon' });
    expect(within(detail).queryByTestId('further-ahead-detail-metric')).toBeNull();
    expect(within(detail).getByText('Served detail.')).toBeInTheDocument();
    expect(within(detail).getByTestId('coming-up-tide-delta')).toHaveTextContent('+0.6 m vs avg');
  });

  it('puts a "Go to details" control after the selected row only, which focuses the detail heading', () => {
    render(withFavourites(pane()));
    const skips = screen.getAllByTestId('further-ahead-skip');
    expect(skips).toHaveLength(1);
    expect(entryEl(PERSEIDS).contains(skips[0])).toBe(true);
    expect(skips[0]).toHaveAccessibleName('Go to details for Perseids');
    expect(rowOf(PERSEIDS).nextElementSibling).toBe(skips[0]);
    fireEvent.click(skips[0]);
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 3, name: 'Perseids' }));
    // Selecting another row moves the control and moves no focus.
    fireEvent.click(rowOf(SPRING));
    expect(screen.getAllByTestId('further-ahead-skip')).toHaveLength(1);
    expect(entryEl(SPRING).contains(screen.getByTestId('further-ahead-skip'))).toBe(true);
  });

  it('keeps the Pro mark on a Lite row whose tide light rows are withheld', () => {
    const lite = ENTRIES.map((entry) => (entry.id === SPRING ? { ...entry, lightRowsWithheld: true } : entry));
    render(withFavourites(pane({ events: { entries: lite, counts: COUNTS } })));
    expect(within(rowOf(SPRING)).getByTestId('coming-up-pro-mark')).toHaveTextContent('Pro');
    expect(within(rowOf(PERSEIDS)).queryByTestId('coming-up-pro-mark')).toBeNull();
  });

  it('hands focus to the new detail heading when the selected entry is removed under focus', () => {
    const { rerender } = render(withFavourites(pane()));
    fireEvent.click(rowOf(SPRING));
    const toggleOrTitle = screen.getByRole('region', { name: 'Spring tide run' }).querySelector('button, h3');
    toggleOrTitle.focus();
    expect(document.activeElement).toBe(toggleOrTitle);
    rerender(withFavourites(pane({ events: { entries: ENTRIES.filter((entry) => entry.id !== SPRING), counts: COUNTS } })));
    expect(document.activeElement).toBe(screen.getByTestId('further-ahead-detail-title'));
    expect(document.activeElement).not.toBe(document.body);
  });

  it('does not steal focus the reader moved off the list', () => {
    const { rerender } = render(withFavourites(pane()));
    rowOf(SPRING).focus();
    rowOf(SPRING).blur();
    rerender(withFavourites(pane({ events: { entries: ENTRIES.filter((entry) => entry.id !== SPRING), counts: COUNTS } })));
    expect(document.activeElement).toBe(document.body);
  });

  it('draws no detail panel when there is nothing to select', () => {
    render(withFavourites(pane({ events: { entries: [], counts: COUNTS } })));
    expect(screen.queryByTestId('further-ahead-detail')).toBeNull();
  });
});

describe('focus kept when the node under it goes (Fell F5h)', () => {
  let listeners;
  const setDesktop = (matches) => {
    globalThis.matchMedia = (query) => ({
      matches: matches && query === '(min-width: 1024px)',
      media: query,
      addEventListener: (type, handler) => listeners.push(handler),
      removeEventListener: (type, handler) => { listeners = listeners.filter((h) => h !== handler); },
    });
  };
  beforeEach(() => { listeners = []; });

  it('puts focus on that entry\'s row in the other layout when the breakpoint flips under an opened phone row', () => {
    setDesktop(false);
    render(withFavourites(pane()));
    const phoneRow = within(entryEl(SPRING)).getByTestId('coming-up-row');
    fireEvent.click(phoneRow);
    phoneRow.focus();
    expect(document.activeElement).toBe(phoneRow);
    setDesktop(true);
    act(() => listeners.forEach((handler) => handler({ matches: true })));
    const deskRow = within(entryEl(SPRING)).getByTestId('coming-up-row');
    expect(deskRow).toHaveClass('wf-cu-drow');
    expect(document.activeElement).toBe(deskRow);
  });

  it('falls back to the new detail heading when the focused list row\'s entry is gone, and to nothing when nothing is left', () => {
    setDesktop(true);
    const { rerender } = render(withFavourites(pane()));
    within(entryEl(SPRING)).getByTestId('coming-up-row').focus();
    rerender(withFavourites(pane({ events: { entries: ENTRIES.filter((entry) => entry.id !== SPRING), counts: COUNTS } })));
    expect(document.activeElement).toBe(screen.getByTestId('further-ahead-detail-title'));
    within(entryEl(PERSEIDS)).getByTestId('coming-up-row').focus();
    rerender(withFavourites(pane({ events: { entries: [], counts: COUNTS } })));
    expect(document.activeElement).toBe(document.body);
  });
});
