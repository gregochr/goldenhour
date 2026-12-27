/**
 * The Further ahead section's presentational parts (`components/FurtherAheadParts.jsx`): the bar and its chips, the
 * live region, the stale footer, the month groups and the unlisted rows. Every expectation is a literal.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);
const entryProps = [];
vi.mock('../components/WindowComingUpEntry.jsx', () => ({
  default: (props) => {
    entryProps.push(props);
    return <div data-testid="entry-stub" data-entry-id={props.entry.id} />;
  },
}));

import {
  FURTHER_AHEAD_FILTER_LABEL, FURTHER_AHEAD_HEADING, FURTHER_AHEAD_SUBHEADING, FilterChips, FurtherAheadBar,
  MonthGroup, StaleWarningFooter, StatusNotes, renderFeedEntry,
} from '../components/FurtherAheadParts.jsx';

const CHIPS = [
  { id: 'all', label: 'All', count: 3 },
  { id: 'coastal', label: 'Coastal', count: 2 },
  { id: 'air-dust', label: 'Air & dust', count: 1 },
];

const chipProps = (over = {}) => ({
  visibleChips: CHIPS,
  activeFilter: 'all',
  allChipRef: { current: null },
  onChipFocus: vi.fn(),
  onChipBlur: vi.fn(),
  onChoose: vi.fn(),
  ...over,
});

beforeEach(() => { entryProps.length = 0; });

describe('the heading words', () => {
  it('keeps the section name, its subheading and the chip group label', () => {
    expect(FURTHER_AHEAD_HEADING).toBe('Further ahead');
    expect(FURTHER_AHEAD_SUBHEADING).toBe('dates known in advance');
    expect(FURTHER_AHEAD_FILTER_LABEL).toBe('Filter Further ahead by topic');
  });
});

describe('FilterChips', () => {
  it('draws a labelled group with one toggle per chip, in order', () => {
    render(<FilterChips {...chipProps()} />);
    const group = screen.getByTestId('coming-up-chips');
    expect(group.getAttribute('role')).toBe('group');
    expect(group.getAttribute('aria-label')).toBe('Filter Further ahead by topic');
    const buttons = within(group).getAllByTestId('coming-up-chip');
    expect(buttons.map((b) => b.getAttribute('data-chip'))).toEqual(['all', 'coastal', 'air-dust']);
    expect(buttons.map((b) => b.textContent)).toEqual(['All', 'Coastal', 'Air & dust']);
  });

  it('presses exactly the active chip', () => {
    render(<FilterChips {...chipProps({ activeFilter: 'coastal' })} />);
    const pressed = screen.getAllByTestId('coming-up-chip').map((b) => b.getAttribute('aria-pressed'));
    expect(pressed).toEqual(['false', 'true', 'false']);
  });

  it('gives every chip but All its dot and glyph, hidden from assistive tech', () => {
    render(<FilterChips {...chipProps()} />);
    const [all, coastal, airDust] = screen.getAllByTestId('coming-up-chip');
    // The dot is a decorative span with no test id (and the DOM may not gain one), so it is found by its class.
    expect(all.querySelector('.wf-cu-chip-dot')).toBeNull();
    expect(within(all).queryByTestId('coming-up-chip-glyph')).toBeNull();
    expect(coastal.querySelector('.wf-cu-chip-dot').getAttribute('aria-hidden')).toBe('true');
    const glyph = within(coastal).getByTestId('coming-up-chip-glyph');
    expect(glyph.getAttribute('aria-hidden')).toBe('true');
    expect(glyph.textContent).toBe('');
    expect(glyph.querySelector('[data-icon]').getAttribute('data-icon')).toBe('SPRING_TIDE');
    expect(within(airDust).getByTestId('coming-up-chip-glyph').querySelector('[data-icon]').getAttribute('data-icon')).toBe('DUST');
  });

  it('draws no glyph for a chip that has none, but still its dot', () => {
    render(<FilterChips {...chipProps({ visibleChips: [{ id: 'mystery', label: 'Mystery', count: 1 }] })} />);
    const chip = screen.getByTestId('coming-up-chip');
    // The dot has no test id, so it is found by its class.
    expect(chip.querySelector('.wf-cu-chip-dot')).not.toBeNull();
    expect(within(chip).queryByTestId('coming-up-chip-glyph')).toBeNull();
  });

  it('hands the All chip the ref and no other chip', () => {
    const props = chipProps();
    render(<FilterChips {...props} />);
    expect(props.allChipRef.current).toBe(screen.getAllByTestId('coming-up-chip')[0]);
  });

  it('reports focus, blur and press with the chip id', () => {
    const props = chipProps();
    render(<FilterChips {...props} />);
    const coastal = screen.getAllByTestId('coming-up-chip')[1];
    fireEvent.focus(coastal);
    fireEvent.blur(coastal);
    fireEvent.click(coastal);
    expect(props.onChipFocus).toHaveBeenCalledExactlyOnceWith('coastal');
    expect(props.onChipBlur).toHaveBeenCalledExactlyOnceWith('coastal');
    expect(props.onChoose).toHaveBeenCalledExactlyOnceWith('coastal');
  });

  it('puts the topics door beside the chips', () => {
    render(<FilterChips {...chipProps()} />);
    expect(screen.getByRole('button', { name: 'Every topic explained' }).textContent).toBe('?');
  });
});

describe('FurtherAheadBar', () => {
  const barProps = (over = {}) => ({
    headingId: 'fa-h', setHeadingNode: vi.fn(), badge: null, showChips: false, chips: chipProps(), ...over,
  });

  it('draws the heading as the section focus target, with its words and no badge', () => {
    render(<FurtherAheadBar {...barProps()} />);
    const heading = screen.getByTestId('further-ahead-heading');
    expect(heading.tagName).toBe('H2');
    expect(heading.id).toBe('fa-h');
    expect(heading.getAttribute('tabindex')).toBe('-1');
    expect(heading.getAttribute('data-focus-fallback')).toBe('further-ahead');
    expect(heading.textContent).toBe('Further ahead · dates known in advance');
    expect(screen.queryByTestId('further-ahead-heading-badge')).toBeNull();
  });

  it('hands the heading node to the ref callback', () => {
    const props = barProps();
    render(<FurtherAheadBar {...props} />);
    expect(props.setHeadingNode).toHaveBeenCalledWith(screen.getByTestId('further-ahead-heading'));
  });

  it('shows the count in the badge for an announce band', () => {
    render(<FurtherAheadBar {...barProps({ badge: { band: 'announce', count: 4 } })} />);
    const badge = screen.getByTestId('further-ahead-heading-badge');
    expect(badge.textContent).toBe('4');
    expect(badge.className).toBe('wf-jump-badge');
    expect(badge.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows a diamond in the rare style for an interrupt band', () => {
    render(<FurtherAheadBar {...barProps({ badge: { band: 'interrupt', count: 4 } })} />);
    const badge = screen.getByTestId('further-ahead-heading-badge');
    expect(badge.textContent).toBe('◆');
    expect(badge.className).toBe('wf-jump-badge wf-jump-badge-rare');
  });

  it('draws the chips and the topics door only when asked to', () => {
    const { rerender } = render(<FurtherAheadBar {...barProps()} />);
    expect(screen.queryByTestId('coming-up-chips')).toBeNull();
    rerender(<FurtherAheadBar {...barProps({ showChips: true })} />);
    expect(screen.getAllByTestId('coming-up-chip')).toHaveLength(3);
    expect(screen.getByTestId('further-ahead-bar').className).toBe('wf-sec-bar wf-sec-bar-ahead');
  });
});

describe('StatusNotes', () => {
  const notes = (over = {}) => ({
    status: 'ready', retryRef: { current: null }, onRetry: vi.fn(), showEmpty: false, ...over,
  });

  it('keeps one always-mounted live region, empty when there is nothing to say', () => {
    render(<StatusNotes {...notes()} />);
    const region = screen.getByTestId('coming-up-status');
    expect(region.getAttribute('role')).toBe('status');
    expect(region.textContent).toBe('');
  });

  it('says it is looking ahead while loading', () => {
    render(<StatusNotes {...notes({ status: 'loading' })} />);
    expect(screen.getByTestId('coming-up-loading').textContent).toBe('Looking ahead…');
  });

  it('offers a retry after a failure, wired to the handler and the ref', () => {
    const props = notes({ status: 'error' });
    render(<StatusNotes {...props} />);
    expect(screen.getByTestId('coming-up-error').textContent).toBe('Could not load what is coming up. Try again');
    const retry = screen.getByRole('button', { name: 'Try again' });
    expect(props.retryRef.current).toBe(retry);
    fireEvent.click(retry);
    expect(props.onRetry).toHaveBeenCalledTimes(1);
  });

  it('says there are no dates, scoped to the dated list, over the almanac horizon', () => {
    render(<StatusNotes {...notes({ showEmpty: true })} />);
    expect(screen.getByTestId('coming-up-empty').textContent).toBe('No dates coming up in the next 90 days.');
  });
});

describe('StaleWarningFooter', () => {
  const SERVED = {
    enabled: true, stale: true, lastCheckedAt: '2026-11-03T09:00:00Z', attribution: 'Met Office', metOfficeUrl: 'https://example.test/',
  };

  it('says the warnings may be out of date once ready, enabled and stale', () => {
    render(<StaleWarningFooter status="ready" served={SERVED} />);
    expect(screen.getByTestId('warning-stale').textContent.endsWith('These may be out of date.')).toBe(true);
  });

  it('draws nothing before the feed is ready', () => {
    const { container } = render(<StaleWarningFooter status="loading" served={SERVED} />);
    expect(container.innerHTML).toBe('');
  });

  it('draws nothing while the feature is off', () => {
    const { container } = render(<StaleWarningFooter status="ready" served={{ ...SERVED, enabled: false }} />);
    expect(container.innerHTML).toBe('');
  });

  it('draws nothing when the warnings are fresh', () => {
    const { container } = render(<StaleWarningFooter status="ready" served={{ ...SERVED, stale: false }} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('MonthGroup and the unlisted row', () => {
  const GROUP = {
    key: '2026-12',
    monthLabel: 'DEC',
    year: '2026',
    items: [
      { type: 'entry', view: { id: 'e1' } },
      {
        type: 'unlisted',
        row: { key: 'equinox:2026-12-21', title: 'Equinox', name: 'Equinox · 21 Dec', dateText: 'Mon 21 Dec' },
      },
    ],
  };
  const FEED = {
    outsideByEntry: { byId: new Map(), doorId: null },
    outsideFacts: null,
    watchedKeysOf: () => [],
    entryOpen: () => false,
    setOpenFor: vi.fn(),
    oweFocus: vi.fn(),
    onGoToPlan: vi.fn(),
    onShowOnMap: vi.fn(),
    locations: undefined,
    warningMapDoor: undefined,
    todayStr: '2026-11-03',
  };

  it('draws the month rule, marking the first month, over one labelled list', () => {
    render(<MonthGroup group={GROUP} first feed={FEED} onStopUnlisted={vi.fn()} />);
    const rule = screen.getByTestId('coming-up-month');
    expect(rule.getAttribute('data-first')).toBe('true');
    expect(within(rule).getByText('DEC').textContent).toBe('DEC');
    expect(within(rule).getByText('2026').textContent).toBe('2026');
    // The rule line is a decorative span with no test id, so it is found by its class.
    expect(rule.querySelector('.wf-cu-month-rule').getAttribute('aria-hidden')).toBe('true');
    const list = screen.getByTestId('coming-up-list');
    expect(list.getAttribute('role')).toBe('list');
    expect(list.getAttribute('aria-label')).toBe('DEC 2026');
  });

  it('leaves a later month without the first marker', () => {
    render(<MonthGroup group={GROUP} first={false} feed={FEED} onStopUnlisted={vi.fn()} />);
    expect(screen.getByTestId('coming-up-month').hasAttribute('data-first')).toBe(false);
  });

  it('draws an entry row and an unlisted row in served order', () => {
    render(<MonthGroup group={GROUP} first feed={FEED} onStopUnlisted={vi.fn()} />);
    const list = screen.getByTestId('coming-up-list');
    expect([...list.children].map((c) => c.getAttribute('data-testid'))).toEqual(['entry-stub', 'watching-unlisted']);
  });

  it('words the unlisted row for a reader and for a screen reader', () => {
    render(<MonthGroup group={GROUP} first feed={FEED} onStopUnlisted={vi.fn()} />);
    const row = screen.getByTestId('watching-unlisted');
    expect(row.getAttribute('role')).toBe('listitem');
    expect(row.getAttribute('data-watch-key')).toBe('equinox:2026-12-21');
    expect(within(row).getByText('Mon 21 Dec').textContent).toBe('Mon 21 Dec');
    expect(row.textContent).toBe('Mon 21 Dec, watching, Equinox · , no longer listedStop watching Equinox · 21 Dec');
    expect(screen.getByTestId('watching-unlisted-stop').textContent).toBe('Stop watching Equinox · 21 Dec');
  });

  it('stops the watch with the whole row when Stop watching is pressed', () => {
    const onStop = vi.fn();
    render(<MonthGroup group={GROUP} first feed={FEED} onStopUnlisted={onStop} />);
    fireEvent.click(screen.getByTestId('watching-unlisted-stop'));
    expect(onStop).toHaveBeenCalledExactlyOnceWith(GROUP.items[1].row);
  });
});

describe('renderFeedEntry', () => {
  const ENTRY = { id: 'e1', dayChips: [{}] };
  const baseFeed = (over = {}) => ({
    outsideByEntry: { byId: new Map(), doorId: null },
    outsideFacts: null,
    watchedKeysOf: () => [],
    entryOpen: () => false,
    setOpenFor: vi.fn(),
    oweFocus: vi.fn(),
    onGoToPlan: vi.fn(),
    onShowOnMap: vi.fn(),
    locations: [{ id: 1 }],
    warningMapDoor: vi.fn(),
    todayStr: '2026-11-03',
    ...over,
  });

  it('forwards the entry, its open and watch state and the doors', () => {
    const feed = baseFeed({ entryOpen: () => true, watchedKeysOf: () => ['meteor:2026-11-17'] });
    render(renderFeedEntry(ENTRY, feed));
    const props = entryProps[0];
    expect(props.entry).toBe(ENTRY);
    expect(props.open).toBe(true);
    expect(props.watched).toBe(true);
    expect(props.watchedKeys).toEqual(['meteor:2026-11-17']);
    expect(props.onGoToPlan).toBe(feed.onGoToPlan);
    expect(props.onShowOnMap).toBe(feed.onShowOnMap);
    expect(props.locations).toBe(feed.locations);
    expect(props.onShowWarningOnMap).toBe(feed.warningMapDoor);
    expect(props.todayStr).toBe('2026-11-03');
    expect(props.outsideLine).toBeNull();
    expect(props.outsideDoor).toBeNull();
  });

  it('reports an unwatched, closed row as such', () => {
    render(renderFeedEntry(ENTRY, baseFeed()));
    expect(entryProps[0].open).toBe(false);
    expect(entryProps[0].watched).toBe(false);
  });

  it('flips the row by its own open state when the toggle is pressed', () => {
    const closed = baseFeed();
    render(renderFeedEntry(ENTRY, closed));
    entryProps[0].onToggleOpen();
    expect(closed.setOpenFor).toHaveBeenCalledExactlyOnceWith('e1', true);
    const open = baseFeed({ entryOpen: () => true });
    render(renderFeedEntry(ENTRY, open));
    entryProps[1].onToggleOpen();
    expect(open.setOpenFor).toHaveBeenCalledExactlyOnceWith('e1', false);
  });

  it('keeps the panel as it is and owes focus to the entry when the Watch control flips the default', () => {
    const feed = baseFeed({ entryOpen: () => true });
    render(renderFeedEntry(ENTRY, feed));
    entryProps[0].onWatchChange();
    expect(feed.setOpenFor).toHaveBeenCalledExactlyOnceWith('e1', true);
    expect(feed.oweFocus).toHaveBeenCalledExactlyOnceWith({ watchedEntryId: 'e1' });
  });

  it('gives the outside line, and the door on the entry that carries it', () => {
    const feed = baseFeed({
      outsideByEntry: { byId: new Map([['e1', { subject: 'coastal', text: 'A line.' }]]), doorId: 'e1' },
      outsideFacts: { zeroPicks: true, coastal: { roster: 5 } },
    });
    render(renderFeedEntry(ENTRY, feed));
    expect(entryProps[0].outsideLine).toBe('A line.');
    expect(entryProps[0].outsideDoor).toEqual({ subject: 'coastal', count: 5, zeroPicks: true });
  });

  it('gives the line but not the door to a later entry', () => {
    const feed = baseFeed({
      outsideByEntry: { byId: new Map([['e1', { subject: 'coastal', text: 'A line.' }]]), doorId: 'other' },
      outsideFacts: { zeroPicks: false, coastal: { roster: 5 } },
    });
    render(renderFeedEntry(ENTRY, feed));
    expect(entryProps[0].outsideLine).toBe('A line.');
    expect(entryProps[0].outsideDoor).toBeNull();
  });
});
