/**
 * The Further ahead section as one piece (`components/FurtherAhead.jsx`): which part shows in which fetch status, and
 * what it hands each part. The row-level behaviour has its own suites (FurtherAhead*.test.jsx).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { withFavourites } from './favouritesKit.jsx';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);
vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({ useWindowFirstBriefing: () => ({}) }));
const mockServed = {
  enabled: true, stale: true, lastCheckedAt: '2026-11-03T09:00:00Z', warnings: [], metOfficeUrl: 'https://example.test/', attribution: 'Met Office',
};
vi.mock('../context/WarningsContext.jsx', () => ({ useWarnings: () => mockServed }));
const sinceProps = [];
vi.mock('../components/WindowComingUpSinceLine.jsx', () => ({
  default: (props) => {
    sinceProps.push(props);
    return <div data-testid="since-stub" />;
  },
}));

import FurtherAhead, {
  FURTHER_AHEAD_FILTER_LABEL, FURTHER_AHEAD_HEADING, FURTHER_AHEAD_SUBHEADING,
} from '../components/FurtherAhead.jsx';

const TODAY = '2026-11-03';
const METEOR = {
  id: 'meteor:2026-11-17', type: 'meteor', startDate: '2026-11-17', endDate: '2026-11-17', kind: 'ALMANAC', family: 'night-sky',
  title: 'Leonids', superlative: null, metric: null, prose: null, facts: [], threshold: null,
  action: { label: 'Show dark-sky spots', kind: 'dark-sky-spots', date: '2026-11-17' },
};
const TIDE = {
  id: 'spring-tide:2026-12-04', type: 'spring-tide', startDate: '2026-12-04', endDate: '2026-12-04', kind: 'ALMANAC',
  family: 'coastal', title: 'Spring tide', superlative: null, metric: null, prose: null, facts: [], threshold: null,
  action: { label: 'Show coastal spots', kind: 'coastal-spots', date: '2026-12-04' },
};
const FEED = {
  entries: [METEOR, TIDE],
  counts: { fixed: 2, forecast: 0, byFamily: { coastal: 1, 'night-sky': 1 } },
};

const pane = (props = {}) => withFavourites(
  <FurtherAhead
    id="further-ahead"
    headingId="further-ahead-heading"
    status="ready"
    events={FEED}
    todayStr={TODAY}
    onRetry={vi.fn()}
    onGoToPlan={vi.fn()}
    onShowOnMap={vi.fn()}
    comingUpLastSeenDate={null}
    onMarkSeen={vi.fn()}
    {...props}
  />,
);

beforeEach(() => {
  sinceProps.length = 0;
  localStorage.clear();
  sessionStorage.clear();
});

describe('the section frame', () => {
  it('is a labelled section whose heading is its focus target', () => {
    render(pane());
    const section = screen.getByTestId('further-ahead');
    expect(section.tagName).toBe('SECTION');
    expect(section.id).toBe('further-ahead');
    expect(section.getAttribute('aria-labelledby')).toBe('further-ahead-heading');
    expect(section.className).toBe('wf-sec wf-further-ahead');
    expect(screen.getByTestId('further-ahead-heading').id).toBe('further-ahead-heading');
  });

  it('re-exports the heading words', () => {
    expect(FURTHER_AHEAD_HEADING).toBe('Further ahead');
    expect(FURTHER_AHEAD_SUBHEADING).toBe('dates known in advance');
    expect(FURTHER_AHEAD_FILTER_LABEL).toBe('Filter Further ahead by topic');
  });
});

describe('the pending floor attribute (index.css keeps the screen-tall floor on it alone)', () => {
  const floor = () => screen.getByTestId('further-ahead').getAttribute('data-pending');

  it.each([
    ['idle', 'true'],
    ['loading', 'true'],
    ['ready', null],
    ['error', null],
  ])('%s: data-pending is %s', (status, expected) => {
    render(pane({ status, events: status === 'ready' ? FEED : null }));
    expect(floor()).toBe(expected);
  });

  it('goes when the feed settles, and stays off when a ready feed is replaced (a background refetch stays ready)', () => {
    const { rerender } = render(pane({ status: 'loading', events: null }));
    expect(floor()).toBe('true');
    rerender(pane({ status: 'ready' }));
    expect(floor()).toBeNull();
    rerender(pane({ status: 'ready', events: { ...FEED, entries: [METEOR] } }));
    expect(floor()).toBeNull();
  });
});

describe('what shows in each fetch status', () => {
  it('draws the chips, the since-line, the stale footer and the months once ready', () => {
    const onMarkSeen = vi.fn();
    render(pane({ onMarkSeen }));
    expect(screen.getAllByTestId('coming-up-chip').map((c) => c.getAttribute('data-chip'))).toEqual(['all', 'coastal', 'night-sky']);
    expect(screen.getAllByTestId('coming-up-month').map((m) => m.getAttribute('data-first'))).toEqual(['true', null]);
    expect(screen.getAllByTestId('coming-up-list').map((l) => l.getAttribute('aria-label'))).toEqual(['Nov 2026', 'Dec 2026']);
    expect(screen.getAllByTestId('coming-up-row')).toHaveLength(2);
    expect(screen.getByTestId('warning-stale').textContent.endsWith('These may be out of date.')).toBe(true);
    const last = sinceProps[sinceProps.length - 1];
    expect(last.onMarkSeen).toBe(onMarkSeen);
    expect(last.badge).toBeNull();
    expect(last.entry).toBeNull();
  });

  it('draws no list, chips, since-line or stale footer while loading, even with a feed in hand', () => {
    render(pane({ status: 'loading' }));
    expect(screen.getByTestId('coming-up-loading').textContent).toBe('Looking ahead…');
    expect(screen.queryByTestId('coming-up-chips')).toBeNull();
    expect(screen.queryByTestId('coming-up-month')).toBeNull();
    expect(screen.queryByTestId('since-stub')).toBeNull();
    expect(screen.queryByTestId('warning-stale')).toBeNull();
  });

  it('offers a retry and no list after a failure, even with a feed in hand', () => {
    render(pane({ status: 'error' }));
    expect(screen.getByRole('button', { name: 'Try again' }).textContent).toBe('Try again');
    expect(screen.queryByTestId('coming-up-month')).toBeNull();
    expect(screen.queryByTestId('since-stub')).toBeNull();
  });

  it('draws only the heading and the empty live region while idle', () => {
    render(pane({ status: 'idle', events: null }));
    expect(screen.getByTestId('further-ahead-heading').textContent).toBe('Further ahead · dates known in advance');
    expect(screen.getByTestId('coming-up-status').textContent).toBe('');
    expect(screen.queryByTestId('coming-up-month')).toBeNull();
    expect(screen.queryByTestId('since-stub')).toBeNull();
  });

  it('says there are no dates when ready with an empty feed', () => {
    render(pane({ events: { entries: [], counts: { fixed: 0, forecast: 0, byFamily: {} } } }));
    expect(screen.getByTestId('coming-up-empty').textContent).toBe('No dates coming up in the next 90 days.');
    expect(screen.queryByTestId('coming-up-chips')).toBeNull();
  });
});
