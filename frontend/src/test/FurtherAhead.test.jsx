import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import FurtherAhead from '../components/FurtherAhead.jsx';
import { mockOpenGuide } from './guideContextMock.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

const TODAY = '2026-08-09';

// Every row starts CLOSED unless the reader watches it (strip-back-plan.md, SB3); a session's presses would leak
// between tests, so each starts clean.
beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });

/** Presses every closed row open, as a reader would, so the panel's doors and lines are in the document. */
const openRows = () => {
  screen.getAllByTestId('coming-up-row')
    .filter((row) => row.getAttribute('aria-expanded') === 'false')
    .forEach((row) => fireEvent.click(row));
};

/** A `ComingUpEntry` as P2 actually serves one. */
const wireEntry = (over = {}) => ({
  id: 'meteor:2026-08-12:2026-08-12',
  type: 'meteor',
  startDate: '2026-08-12',
  endDate: '2026-08-12',
  kind: 'ALMANAC',
  family: 'night-sky',
  title: 'Perseids',
  superlative: null,
  metric: '~100/hr',
  prose: 'Perseids peaks, around 100 meteors an hour at best under a dark sky.',
  facts: [],
  threshold: null,
  action: { label: 'Show dark-sky spots for 12 Aug →', kind: 'dark-sky-spots', date: '2026-08-12' },
  ...over,
});

/** Renders the pane and presses every row open (the doors live in the panels). */
const COUNTS = { fixed: 2, forecast: 0, byFamily: { 'night-sky': 1, coastal: 1 } };

const ENTRIES = [
  wireEntry(),
  wireEntry({
    id: 'spring-tide:2026-08-12:2026-08-13', type: 'spring-tide', family: 'coastal',
    title: 'Spring tide run', metric: null, prose: null,
    startDate: '2026-08-12', endDate: '2026-08-13',
    action: { label: 'Show coastal spots for 12 Aug →', kind: 'coastal-spots', date: '2026-08-12' },
  }),
];

/** A supermoon: a graduating type (a lane that carries it hides its row), served in the coastal family for the chips. */
const SUPERMOON = wireEntry({
  id: 'supermoon:2026-08-12:2026-08-13', type: 'supermoon', family: 'coastal',
  title: 'Supermoon', metric: null, prose: null, startDate: '2026-08-12', endDate: '2026-08-13',
  action: { label: 'Show coastal spots for 12 Aug →', kind: 'coastal-spots', date: '2026-08-12' },
});
const MOON_ENTRIES = [ENTRIES[0], SUPERMOON];

const renderPane = (props = {}) => {
  const onRetry = vi.fn();
  const onGoToPlan = vi.fn();
  const onShowOnMap = vi.fn();
  const result = render(
    <FurtherAhead
      id="further-ahead-section"
      headingId="further-ahead-h"
      status="ready"
      events={{ entries: ENTRIES, counts: COUNTS }}
      todayStr={TODAY}
      onRetry={onRetry}
      onGoToPlan={onGoToPlan}
      onShowOnMap={onShowOnMap}
      {...props}
    />,
  );
  return { ...result, onRetry, onGoToPlan, onShowOnMap };
};

const renderOpen = (props = {}) => {
  const result = renderPane(props);
  openRows();
  return result;
};

describe('FurtherAhead — the section contract', () => {
  it('is a section labelled by its own heading, which reads "Further ahead · dates known in advance"', () => {
    renderPane();
    const section = screen.getByRole('region', { name: /Further ahead/ });
    expect(section).toHaveAttribute('id', 'further-ahead-section');
    expect(section.tagName).toBe('SECTION');
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading).toHaveAttribute('id', 'further-ahead-h');
    expect(heading).toHaveTextContent('Further ahead · dates known in advance');
    expect(section).toHaveAttribute('aria-labelledby', 'further-ahead-h');
  });

  it('is not a tab panel any more: no tabpanel role, no tab to label it', () => {
    renderPane();
    expect(screen.queryByRole('tabpanel')).toBeNull();
  });

  it('makes the heading the focus target, programmatically focusable and not in the tab order', () => {
    renderPane();
    expect(screen.getByTestId('further-ahead-heading')).toHaveAttribute('tabindex', '-1');
  });

  it('prints no header subtitle naming the horizon', () => {
    renderPane();
    expect(screen.queryByTestId('coming-up-subtitle')).toBeNull();
    expect(screen.getByTestId('further-ahead')).not.toHaveTextContent('past the four-day forecast');
  });

  it('prints no fixed / could-still-move key, in any status or after filtering', () => {
    for (const [status, events] of [
      ['ready', { entries: ENTRIES, counts: COUNTS }],
      ['idle', null],
      ['loading', null],
      ['error', null],
      ['ready', { entries: [], counts: { fixed: 0, forecast: 0, byFamily: {} } }],
    ]) {
      const { unmount } = renderPane({ status, events });
      expect(screen.queryByTestId('coming-up-legend')).toBeNull();
      expect(screen.getByTestId('further-ahead')).not.toHaveTextContent('could still move');
      unmount();
    }
    renderPane();
    const coastalChip = screen.getAllByTestId('coming-up-chip')
      .find((c) => within(c).queryByText('Coastal'));
    fireEvent.click(coastalChip);
    expect(screen.queryByTestId('coming-up-legend')).toBeNull();
  });
});

describe('FurtherAhead — the four states', () => {
  it('renders one entry per served row, in the payload’s order', () => {
    renderPane();
    const entries = screen.getAllByTestId('coming-up-entry');
    expect(entries).toHaveLength(2);
    expect(entries[0]).toHaveTextContent('Perseids');
    expect(entries[1]).toHaveTextContent('Spring tide run');
  });

  it('says it is looking while the request is in flight', () => {
    renderPane({ status: 'loading', events: null });
    expect(screen.getByTestId('coming-up-loading')).toBeInTheDocument();
  });

  it.each(['idle', 'loading', 'error'])('holds the chip row, unannounced, while %s, so the bar does not grow later', (status) => {
    renderPane({ status, events: null });
    const reserve = screen.getByTestId('coming-up-chips-reserve');
    expect(reserve).toHaveClass('wf-cu-chips', 'invisible');
    expect(reserve).toHaveAttribute('aria-hidden', 'true');
    expect(within(screen.getByTestId('further-ahead-bar')).queryByRole('button')).toBeNull();
  });

  it('gives the held row up to the chips once listed', () => {
    renderPane();
    expect(screen.getByTestId('coming-up-chips')).toBeInTheDocument();
    expect(screen.queryByTestId('coming-up-chips-reserve')).toBeNull();
  });

  it('never claims there is nothing coming up while the request is still in flight', () => {
    renderPane({ status: 'loading', events: null });
    expect(screen.queryByTestId('coming-up-empty')).toBeNull();
    expect(screen.queryByTestId('coming-up-entry')).toBeNull();
  });

  it('says nothing is coming up only once the feed has actually answered with nothing', () => {
    renderPane({ status: 'ready', events: { entries: [], counts: { fixed: 0, forecast: 0, byFamily: {} } } });
    expect(screen.getByTestId('coming-up-empty'))
      .toHaveTextContent('No dates coming up in the next 90 days.');
  });

  it('⚠️ scopes the empty note to the DATED list — "No dates", never a bare "Nothing coming up"', () => {
    // `totalEntries` counts `events.entries` alone, while weather-driven topics (which have no row here) are shown
    // on This week's day headers, so a broader sentence would deny content the app does show. Caught by a Codex
    // review of #748, where the copy pass had dropped the scoping word.
    renderPane({
      status: 'ready',
      events: { entries: [], counts: { fixed: 0, forecast: 0, byFamily: {} } },
    });
    const empty = screen.getByTestId('coming-up-empty');
    expect(empty).toHaveTextContent('No dates coming up');
    expect(empty).not.toHaveTextContent(/nothing coming up/i);
  });

  it('renders nothing but its frame before the tab has ever been opened', () => {
    renderPane({ status: 'idle', events: null });
    expect(screen.queryByTestId('coming-up-empty')).toBeNull();
    expect(screen.queryByTestId('coming-up-loading')).toBeNull();
    expect(screen.queryByTestId('coming-up-entry')).toBeNull();
    expect(screen.queryByTestId('coming-up-chips')).toBeNull();
    expect(screen.queryByTestId('coming-up-footer')).toBeNull();
  });

  it('says the load failed, and does not pretend the sky is empty', () => {
    renderPane({ status: 'error', events: null });
    expect(screen.getByTestId('coming-up-error')).toHaveTextContent('Could not load what is coming up.');
    expect(screen.queryByTestId('coming-up-empty')).toBeNull();
  });

  it('announces the load and the failure through one always-mounted live region', () => {
    const { unmount } = renderPane({ status: 'loading', events: null });
    const live = screen.getByTestId('coming-up-status');
    expect(live).toHaveAttribute('role', 'status');
    expect(live).toHaveTextContent('Looking ahead…');
    unmount();

    renderPane({ status: 'error', events: null });
    expect(screen.getByTestId('coming-up-status')).toHaveTextContent('Could not load what is coming up.');
  });

  it('groups the entries as a list, so a screen reader gets a boundary and a count', () => {
    // Both fixture entries fall in August, so this is exactly one month section — one list.
    renderPane();
    const list = screen.getByRole('list');
    expect(list).toBe(screen.getByTestId('coming-up-list'));
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('draws no list container when there is nothing to list', () => {
    renderPane({ status: 'ready', events: { entries: [], counts: { fixed: 0, forecast: 0, byFamily: {} } } });
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('puts focus on the section heading when a retry succeeds, rather than dropping it on the body', () => {
    const { rerender, onRetry, onGoToPlan } = renderPane({ status: 'error', events: null });
    const button = screen.getByRole('button', { name: 'Try again' });
    button.focus();
    fireEvent.click(button);
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <FurtherAhead
        id="further-ahead-section"
        headingId="further-ahead-h"
        status="ready"
        events={{ entries: ENTRIES, counts: COUNTS }}
        todayStr={TODAY}
        onRetry={onRetry}
        onGoToPlan={onGoToPlan}
        onShowOnMap={vi.fn()}
      />,
    );
    expect(screen.getByTestId('further-ahead-heading')).toHaveFocus();
  });

  it('offers a retry that actually retries', () => {
    const { onRetry } = renderPane({ status: 'error', events: null });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps its heading in every state, so the pane never looks broken', () => {
    for (const status of ['idle', 'loading', 'error', 'ready']) {
      const { unmount } = renderPane({
        status,
        events: status === 'ready' ? { entries: [], counts: { fixed: 0, forecast: 0, byFamily: {} } } : null,
      });
      expect(screen.queryByTestId('coming-up-footer')).toBeNull();
      unmount();
    }
  });
});

describe('FurtherAhead — month rules', () => {
  it('renders one month rule for a feed spanning one month', () => {
    renderPane();
    expect(screen.getAllByTestId('coming-up-month')).toHaveLength(1);
    expect(screen.getByTestId('coming-up-month')).toHaveTextContent('Aug');
    expect(screen.getByTestId('coming-up-month')).toHaveTextContent('2026');
  });

  it('renders one month rule per month when the feed spans more than one', () => {
    renderPane({
      events: {
        entries: [...ENTRIES, wireEntry({
          id: 'equinox:2026-09-22:2026-09-22', type: 'equinox', family: 'sun-moon',
          title: 'Autumn equinox', metric: 'twice a year', prose: 'The sun rises due east.',
          startDate: '2026-09-22', endDate: '2026-09-22',
          action: { label: 'See the plan for 22 Sept →', kind: 'plan', date: '2026-09-22' },
        })],
        counts: { ...COUNTS, byFamily: { ...COUNTS.byFamily, 'sun-moon': 1 } },
      },
    });
    const months = screen.getAllByTestId('coming-up-month');
    expect(months.map((m) => m.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Aug'), expect.stringContaining('Sept')]),
    );
    expect(screen.getAllByRole('list')).toHaveLength(2);
  });
});

describe('FurtherAhead — filter chips (plan D6)', () => {
  it('renders a chip for every family that has entries, plus All, and none for an empty family', () => {
    renderPane();
    const chips = screen.getAllByTestId('coming-up-chip');
    expect(chips.map((c) => c.getAttribute('data-chip'))).toEqual(['all', 'coastal', 'night-sky']);
    expect(chips.map((c) => c.textContent)).toEqual([
      expect.stringContaining('All'),
      expect.stringContaining('Coastal'),
      expect.stringContaining('Night sky'),
    ]);
  });

  it('prints only the label on a chip: no count element, no digit', () => {
    renderPane();
    for (const chip of screen.getAllByTestId('coming-up-chip')) {
      expect(chip.querySelector('.wf-cu-chip-count')).toBeNull();
      expect(chip.textContent).not.toMatch(/\d/);
    }
  });

  it('puts the chips in a labelled group in the sticky bar, beside the heading and not inside it', () => {
    renderPane();
    const bar = screen.getByTestId('further-ahead-bar');
    const group = screen.getByRole('group', { name: 'Filter Further ahead by topic' });
    expect(group).toBe(screen.getByTestId('coming-up-chips'));
    expect(bar).toContainElement(group);
    expect(screen.getByTestId('further-ahead-heading')).not.toContainElement(group);
  });

  it('draws no chip until the feed is ready and has entries', () => {
    for (const [status, events] of [
      ['idle', null], ['loading', null], ['error', null],
      ['ready', { entries: [], counts: { fixed: 0, forecast: 0, byFamily: {} } }],
    ]) {
      const { unmount } = renderPane({ status, events });
      expect(screen.queryByTestId('coming-up-chips')).toBeNull();
      unmount();
    }
  });

  it('marks the All chip pressed by default, and no other', () => {
    renderPane();
    const [all, coastal] = screen.getAllByTestId('coming-up-chip');
    expect(all).toHaveAttribute('aria-pressed', 'true');
    expect(coastal).toHaveAttribute('aria-pressed', 'false');
  });

  it('filters the visible entries when a chip is pressed, flipping aria-pressed both ways', () => {
    renderPane();
    const [allChip] = screen.getAllByTestId('coming-up-chip');
    const coastalChip = screen.getAllByTestId('coming-up-chip')
      .find((c) => within(c).queryByText('Coastal'));
    fireEvent.click(coastalChip);
    const entries = screen.getAllByTestId('coming-up-entry');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toHaveTextContent('Spring tide run');
    expect(coastalChip).toHaveAttribute('aria-pressed', 'true');
    // The boundary the standards ask for: the flip away from All must also be asserted, not just
    // the flip onto the newly-pressed chip.
    expect(allChip).toHaveAttribute('aria-pressed', 'false');
  });

  it('never changes which chips are drawn when a DIFFERENT chip is selected', () => {
    renderPane();
    const before = screen.getAllByTestId('coming-up-chip').map((c) => c.textContent);
    const coastalChip = screen.getAllByTestId('coming-up-chip')
      .find((c) => within(c).queryByText('Coastal'));
    fireEvent.click(coastalChip);
    const after = screen.getAllByTestId('coming-up-chip').map((c) => c.textContent);
    expect(after).toEqual(before);
  });

  it('scrolls the section to its top when a filter is pressed, so the shorter list is not read from the middle', () => {
    const scroll = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scroll;
    try {
      renderPane();
      fireEvent.click(screen.getAllByTestId('coming-up-chip')[1]);
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll.mock.contexts[0]).toBe(screen.getByTestId('further-ahead'));
      expect(scroll).toHaveBeenCalledWith({ block: 'start' });
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('does not fail where scrollIntoView does not exist (jsdom)', () => {
    const original = Element.prototype.scrollIntoView;
    delete Element.prototype.scrollIntoView;
    try {
      renderPane();
      expect(() => fireEvent.click(screen.getAllByTestId('coming-up-chip')[1])).not.toThrow();
    } finally {
      if (original) Element.prototype.scrollIntoView = original;
    }
  });
});

describe('FurtherAhead — chips hidden at zero, and the remembered filter kept (SB3)', () => {
  const chipIds = () => screen.getAllByTestId('coming-up-chip').map((c) => c.getAttribute('data-chip'));
  const baseProps = {
    id: 'further-ahead-section', headingId: 'further-ahead-h', status: 'ready', todayStr: TODAY,
    onRetry: vi.fn(), onGoToPlan: vi.fn(), onShowOnMap: vi.fn(),
  };
  const EVENTS = { entries: MOON_ENTRIES, counts: COUNTS };
  const GRADUATED = new Set([SUPERMOON.id]);
  const chipOf = (id) => screen.getAllByTestId('coming-up-chip').find((c) => c.getAttribute('data-chip') === id);

  it('hides a family chip the served counts give 0 and keeps All', () => {
    renderPane({ events: { entries: ENTRIES, counts: { fixed: 9, forecast: 0, byFamily: { coastal: 7 } } } });
    expect(chipIds()).toEqual(['all', 'coastal']);
  });

  it('counts over what is listed once entries are taken out, so a chip never promises a row that is not there', () => {
    // The supermoon (coastal) graduates to a lane, so coastal has nothing behind it here even though the served
    // counts say 1.
    renderPane({ events: EVENTS, graduatedIds: GRADUATED });
    expect(chipIds()).toEqual(['all', 'night-sky']);
  });

  it('keeps the chip of a tide run a lane carries, since the run stays listed', () => {
    renderPane({ graduatedIds: new Set([ENTRIES[1].id]) });
    expect(chipIds()).toEqual(['all', 'coastal', 'night-sky']);
  });

  it('keeps reading the served counts when the graduated ids name nothing in the feed (no source switch)', () => {
    renderPane({
      graduatedIds: new Set(['not-in-the-feed']),
      events: { entries: ENTRIES, counts: { fixed: 9, forecast: 0, byFamily: { coastal: 7, 'night-sky': 2 } } },
    });
    expect(chipIds()).toEqual(['all', 'coastal', 'night-sky']);
  });

  it('reads the served counts when nothing has graduated: a served 0 hides the chip even if an entry exists', () => {
    renderPane({ events: { entries: ENTRIES, counts: { fixed: 2, forecast: 0, byFamily: { coastal: 1 } } } });
    expect(chipIds()).toEqual(['all', 'coastal']);
  });

  it('draws a remembered filter whose chip is hidden as All, without overwriting what is stored', () => {
    localStorage.setItem('furtherAheadFilter', 'air-dust');
    renderPane();
    expect(chipIds()).not.toContain('air-dust');
    expect(screen.getAllByTestId('coming-up-chip')[0]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByTestId('coming-up-entry')).toHaveLength(2);
    expect(localStorage.getItem('furtherAheadFilter')).toBe('air-dust');
  });

  it('brings the remembered filter back when its chip returns', () => {
    localStorage.setItem('furtherAheadFilter', 'coastal');
    const { rerender } = render(<FurtherAhead {...baseProps} events={EVENTS} graduatedIds={GRADUATED} />);
    expect(screen.getAllByTestId('coming-up-chip')[0]).toHaveAttribute('aria-pressed', 'true');
    rerender(<FurtherAhead {...baseProps} events={EVENTS} />);
    expect(chipOf('coastal')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByTestId('coming-up-entry')).toHaveLength(1);
  });

  it('moves focus to the All chip when the focused chip disappears, never to the body', () => {
    const { rerender } = render(<FurtherAhead {...baseProps} events={EVENTS} />);
    chipOf('coastal').focus();
    expect(chipOf('coastal')).toHaveFocus();
    // The coastal entry graduates, so its chip goes; the chip that held focus is removed from the page.
    rerender(<FurtherAhead {...baseProps} events={EVENTS} graduatedIds={GRADUATED} />);
    expect(chipOf('coastal')).toBeUndefined();
    expect(chipOf('all')).toHaveFocus();
  });

  it('leaves focus alone when a chip that is not the focused one disappears', () => {
    const { rerender } = render(<FurtherAhead {...baseProps} events={EVENTS} />);
    chipOf('night-sky').focus();
    rerender(<FurtherAhead {...baseProps} events={EVENTS} graduatedIds={GRADUATED} />);
    expect(chipOf('coastal')).toBeUndefined();
    expect(chipOf('night-sky')).toHaveFocus();
  });

  it('forgets the focused chip on blur, so a later disappearance moves nothing', () => {
    const { rerender } = render(<FurtherAhead {...baseProps} events={EVENTS} />);
    chipOf('coastal').focus();
    chipOf('coastal').blur();
    rerender(<FurtherAhead {...baseProps} events={EVENTS} graduatedIds={GRADUATED} />);
    expect(chipOf('all')).not.toHaveFocus();
  });
});

describe('FurtherAhead — filter chip glyphs (G4, plan §4.2)', () => {
  it('renders a glyph on every family chip, after the existing dot', () => {
    renderPane({
      events: {
        entries: ENTRIES,
        counts: { fixed: 4, forecast: 0, byFamily: { coastal: 1, 'night-sky': 1, 'sun-moon': 1, air: 1 } },
      },
    });
    const chips = screen.getAllByTestId('coming-up-chip');
    const [, coastal, nightSky, sunMoon, airDust] = chips;
    const iconOf = (chip) => within(chip).getByTestId('coming-up-chip-glyph').querySelector('[data-icon]');
    expect(iconOf(coastal)).toHaveAttribute('data-icon', 'SPRING_TIDE');
    expect(iconOf(nightSky)).toHaveAttribute('data-icon', 'METEOR');
    expect(iconOf(sunMoon)).toHaveAttribute('data-icon', 'SUPERMOON');
    expect(iconOf(airDust)).toHaveAttribute('data-icon', 'DUST');
    expect(coastal.textContent).toBe('Coastal');

    const dot = coastal.querySelector('.wf-cu-chip-dot');
    const glyph = within(coastal).getByTestId('coming-up-chip-glyph');
    expect(dot.compareDocumentPosition(glyph) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders the All chip bare — no dot, no glyph', () => {
    renderPane();
    const [all] = screen.getAllByTestId('coming-up-chip');
    expect(all.querySelector('.wf-cu-chip-dot')).toBeNull();
    expect(within(all).queryByTestId('coming-up-chip-glyph')).toBeNull();
  });

  it('hides every chip glyph from the accessibility tree', () => {
    renderPane();
    const chips = screen.getAllByTestId('coming-up-chip');
    for (const chip of chips) {
      const glyph = within(chip).queryByTestId('coming-up-chip-glyph');
      if (glyph) expect(glyph).toHaveAttribute('aria-hidden', 'true');
    }
  });
});

describe('FurtherAhead — no kind tag and no footer', () => {
  it('draws no kind tag on any entry and no footer sentence', () => {
    renderPane();
    expect(screen.queryAllByTestId('coming-up-kindtag')).toHaveLength(0);
    expect(screen.queryByTestId('coming-up-footer')).toBeNull();
    expect(screen.getByTestId('further-ahead')).not.toHaveTextContent('dates fixed in advance');
  });
});

describe('FurtherAhead — no head strip, no Open all / Close all (SB3)', () => {
  it('draws no Open all, Close all, group toggle or empty-filter note, in any state', () => {
    for (const [status, events] of [
      ['ready', { entries: ENTRIES, counts: COUNTS }],
      ['loading', null],
      ['ready', { entries: [], counts: { fixed: 0, forecast: 0, byFamily: {} } }],
    ]) {
      const { unmount } = renderPane({ status, events });
      expect(document.querySelector('.wf-cu-head')).toBeNull();
      expect(screen.queryByTestId('coming-up-toggle-all')).toBeNull();
      expect(screen.queryByTestId('coming-up-toggle')).toBeNull();
      expect(screen.queryByTestId('coming-up-filter-empty')).toBeNull();
      expect(screen.queryByText(/Open all|Close all/)).toBeNull();
      unmount();
    }
  });
});

describe('FurtherAhead — the Recurring conditions panel is gone (coming-up-glance P2)', () => {
  it('renders no .wf-cond element, even when the payload still carries conditions', () => {
    const { container } = renderPane({
      events: {
        entries: ENTRIES,
        counts: COUNTS,
        conditions: [{
          type: 'COASTAL_TIDES', name: 'Coastal tides', cadence: 'deterministic', interim: false,
          rateLabel: 'a run every 14.8 days', quantLabel: 'about one a fortnight', peak: null,
          occurrences: [],
        }],
      },
    });
    expect(container.querySelector('[class*="wf-cond"]')).toBeNull();
    expect(screen.queryByTestId('coming-up-conditions')).toBeNull();
  });
});

describe('FurtherAhead — the "Next four days" block has moved to This week (glance-topic-strip-plan.md)', () => {
  it('renders no four-days block, in any status, hot topics or not', () => {
    for (const status of ['idle', 'loading', 'error', 'ready']) {
      const { unmount } = renderPane({ status });
      expect(screen.queryByTestId('coming-up-fourdays')).toBeNull();
      expect(screen.getByTestId('further-ahead')).not.toHaveTextContent('Next four days');
      unmount();
    }
  });
});

describe('FurtherAhead — the jump\'s focus request', () => {
  it('answers a request once, even across re-renders, so the shell can focus the heading', () => {
    const onFocusHandled = vi.fn();
    const { rerender } = renderPane({ focusRequest: { seq: 1 }, onFocusHandled });
    expect(onFocusHandled).toHaveBeenCalledTimes(1);
    expect(onFocusHandled).toHaveBeenCalledWith();
    const again = (seq) => rerender(
      <FurtherAhead
        id="further-ahead-section"
        headingId="further-ahead-h"
        status="ready"
        events={{ entries: ENTRIES, counts: COUNTS }}
        todayStr={TODAY}
        onRetry={vi.fn()}
        onGoToPlan={vi.fn()}
        onShowOnMap={vi.fn()}
        focusRequest={{ seq }}
        onFocusHandled={onFocusHandled}
      />,
    );
    again(1);
    expect(onFocusHandled).toHaveBeenCalledTimes(1);
    again(2);
    expect(onFocusHandled).toHaveBeenCalledTimes(2);
  });

  it('answers even when the feed is not ready, and never touches the filter or any entry', () => {
    localStorage.setItem('furtherAheadFilter', 'night-sky');
    const onFocusHandled = vi.fn();
    renderPane({ status: 'loading', events: null, focusRequest: { seq: 1 }, onFocusHandled });
    expect(onFocusHandled).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('furtherAheadFilter')).toBe('night-sky');
  });

  it('marks the heading as the place focus falls back to when a control\'s row has gone', () => {
    renderPane();
    expect(screen.getByTestId('further-ahead-heading')).toHaveAttribute('data-focus-fallback');
  });
});

describe('FurtherAhead — the opened panel’s door fires the entry’s action', () => {
  it('invokes onGoToPlan with the action’s own date from a plan-kind door', () => {
    const { onGoToPlan } = renderPane({
      events: {
        // Over the day-chip cap: a short or one-day plan entry draws chips instead (§11.26), so
        // only a long one still has the single Plan line this test is about.
        entries: [wireEntry({
          startDate: '2026-08-12',
          endDate: '2026-12-31',
          action: { label: 'See the plan for 12 Aug →', kind: 'plan', date: '2026-08-12' },
        })],
        counts: { fixed: 1, forecast: 0, byFamily: { 'night-sky': 1 } },
      },
    });
    // The row is closed until pressed; the door is in the panel it opens.
    expect(screen.queryByTestId('coming-up-action')).toBeNull();
    fireEvent.click(screen.getByTestId('coming-up-row'));
    fireEvent.click(screen.getByTestId('coming-up-action'));
    expect(onGoToPlan).toHaveBeenCalledWith('2026-08-12');
  });
});

describe('FurtherAhead — map doors follow the reader’s forecast dates (plan §11.24)', () => {
  // Both fixtures are OVER-CAP spans (a months-long season's shape): a single-day or short entry gets
  // day chips instead (§11.25, §11.26), so only an over-cap one still takes the single, gated door.
  // Different action dates let one list split them.
  const SPLIT_ENTRIES = [
    wireEntry({
      id: 'meteor:2026-08-12:2026-09-30', startDate: '2026-08-12', endDate: '2026-09-30',
      action: { label: 'Show dark-sky spots for 12 Aug →', kind: 'dark-sky-spots', date: '2026-08-12' },
    }),
    wireEntry({
      id: 'spring-tide:2026-10-11:2026-12-31', type: 'spring-tide', family: 'coastal',
      title: 'Spring tide run', metric: null, prose: null,
      startDate: '2026-10-11', endDate: '2026-12-31',
      action: { label: 'Show coastal spots for 11 Oct →', kind: 'coastal-spots', date: '2026-10-11' },
    }),
  ];
  // One object held across every render below, so a `forecastDates` change is the ONLY thing that
  // can make the chronology recompute — a fresh `events` literal would recompute it regardless.
  const SPLIT_EVENTS = { entries: SPLIT_ENTRIES, counts: COUNTS };
  const renderSplit = (props = {}) => renderPane({ events: SPLIT_EVENTS, ...props });
  // Every row starts closed, so these tests open them as a reader would: the door lives in the panel.
  const actions = () => screen.getAllByTestId('coming-up-action');

  it('makes a button of the door whose date is listed and a plain note of the one that is not', () => {
    const { onShowOnMap } = renderSplit({ forecastDates: ['2026-08-12'] });
    openRows();
    const [perseids, spring] = actions();
    expect(perseids.tagName).toBe('BUTTON');
    expect(spring.tagName).toBe('SPAN');
    expect(spring).toHaveTextContent('Coastal spots: no forecast for 11 Oct');

    fireEvent.click(perseids);
    expect(onShowOnMap).toHaveBeenCalledWith(expect.objectContaining({ kind: 'further-ahead', date: '2026-08-12' }));
  });

  it('withholds every map door when the list is known to be empty, and draws no button', () => {
    renderSplit({ forecastDates: [] });
    openRows();
    for (const action of actions()) {
      expect(action.tagName).toBe('SPAN');
      expect(action).toHaveAttribute('data-withheld', 'true');
    }
  });

  it('leaves every map door live while the forecast dates are not known yet (none passed)', () => {
    renderSplit();
    openRows();
    expect(actions().map((a) => a.tagName)).toEqual(['BUTTON', 'BUTTON']);
    for (const action of actions()) {
      expect(action).not.toHaveAttribute('data-withheld');
    }
  });

  it('re-decides the doors when only the list changes under a mounted pane', () => {
    const { rerender, onShowOnMap, onRetry, onGoToPlan } = renderSplit({ forecastDates: [] });
    openRows();
    expect(actions().map((c) => c.tagName)).toEqual(['SPAN', 'SPAN']);
    rerender(
      <FurtherAhead
        id="further-ahead-section"
        headingId="further-ahead-h"
        status="ready"
        events={SPLIT_EVENTS}
        todayStr={TODAY}
        onRetry={onRetry}
        onGoToPlan={onGoToPlan}
        onShowOnMap={onShowOnMap}
        forecastDates={['2026-08-12', '2026-10-11']}
      />,
    );
    expect(actions().map((c) => c.tagName)).toEqual(['BUTTON', 'BUTTON']);
  });
});

describe('FurtherAhead — a run’s day chips follow the reader’s forecast dates (plan §11.25)', () => {
  const RUN_EVENTS = {
    entries: [wireEntry({
      id: 'spring-tide:2026-10-09:2026-10-14', type: 'spring-tide', family: 'coastal',
      title: 'Spring tide run', metric: null, prose: null,
      startDate: '2026-10-09', endDate: '2026-10-14',
      action: { label: 'Show coastal spots for 11 Oct →', kind: 'coastal-spots', date: '2026-10-11' },
    })],
    counts: COUNTS,
  };
  const dayChip = (label) => screen.getByRole('button', { name: label });

  it('enables the chips for held dates, dims the rest and opens the map on the chip’s date', () => {
    const { onShowOnMap } = renderOpen({
      events: RUN_EVENTS, todayStr: '2026-10-07', forecastDates: ['2026-10-09', '2026-10-10'],
    });
    expect(screen.getAllByTestId('coming-up-day-chip')).toHaveLength(6);
    expect(dayChip('Sun 11, peak day, Oct — no forecast yet')).toBeDisabled();
    fireEvent.click(dayChip('Show coastal spots for Sat 10 Oct'));
    expect(onShowOnMap).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'further-ahead', filterAction: 'SEASCAPE', date: '2026-10-10' }),
    );
  });

  it('leaves every chip live while the forecast dates are not known yet', () => {
    renderOpen({ events: RUN_EVENTS, todayStr: '2026-10-07' });
    for (const chip of screen.getAllByTestId('coming-up-day-chip')) {
      expect(chip).toBeEnabled();
    }
    expect(screen.queryByTestId('coming-up-day-chips-note')).toBeNull();
  });

  it('re-decides the chips when only the list changes under a mounted pane', () => {
    const { rerender, onShowOnMap, onRetry, onGoToPlan } = renderOpen({
      events: RUN_EVENTS, todayStr: '2026-10-07', forecastDates: [],
    });
    for (const chip of screen.getAllByTestId('coming-up-day-chip')) {
      expect(chip).toBeDisabled();
    }
    rerender(
      <FurtherAhead
        id="further-ahead-section"
        headingId="further-ahead-h"
        status="ready"
        events={RUN_EVENTS}
        todayStr="2026-10-07"
        onRetry={onRetry}
        onGoToPlan={onGoToPlan}
        onShowOnMap={onShowOnMap}
        forecastDates={['2026-10-09', '2026-10-11']}
      />,
    );
    expect(dayChip('Show coastal spots for Fri 9 Oct')).toBeEnabled();
    expect(dayChip('Show coastal spots for Sun 11, peak day, Oct')).toBeEnabled();
    expect(dayChip('Sat 10 Oct — no forecast yet')).toBeDisabled();
  });

  it('keeps an over-cap span on its single gated door — chips are for short runs only', () => {
    // 9–19 Oct is eleven days: past the cap, so the entry keeps ONE door, and the gate still applies.
    const overCap = {
      entries: [wireEntry({
        id: 'season:2026-10-09:2026-10-19', type: 'nlc', family: 'night-sky',
        title: 'Long season', metric: null, prose: null,
        startDate: '2026-10-09', endDate: '2026-10-19',
        action: { label: 'Show dark-sky spots for 14 Oct →', kind: 'dark-sky-spots', date: '2026-10-14' },
      })],
      counts: COUNTS,
    };
    const { onShowOnMap } = renderOpen({
      events: overCap, todayStr: '2026-10-07', forecastDates: ['2026-10-08'],
    });
    expect(screen.queryByTestId('coming-up-day-chips')).toBeNull();
    expect(screen.getByTestId('coming-up-action'))
      .toHaveTextContent('Dark-sky spots: no forecast for 14 Oct');
    expect(screen.getByTestId('coming-up-action').tagName).toBe('SPAN');
    fireEvent.click(screen.getByTestId('coming-up-action'));
    expect(onShowOnMap).not.toHaveBeenCalled();
  });
});

describe('FurtherAhead — a single-day map entry draws a one-box row (plan §11.26)', () => {
  const METEOR_EVENTS = {
    entries: [wireEntry({
      id: 'meteor:2026-10-21:2026-10-21', title: 'Orionids',
      startDate: '2026-10-21', endDate: '2026-10-21',
      action: { label: 'Show dark-sky spots for 21 Oct →', kind: 'dark-sky-spots', date: '2026-10-21' },
    })],
    counts: COUNTS,
  };

  it('draws the lead, one chip and the one short caption when its day has no forecast', () => {
    renderOpen({ events: METEOR_EVENTS, todayStr: '2026-10-07', forecastDates: ['2026-10-08'] });
    expect(screen.getByRole('group', { name: 'Dark-sky spots' })).toBeInTheDocument();
    expect(screen.getAllByTestId('coming-up-day-chip')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Wed 21, peak day, Oct — no forecast yet' })).toBeDisabled();
    expect(screen.getByTestId('coming-up-day-chips-note')).toHaveTextContent('dimmed · no forecast yet');
    expect(screen.queryByTestId('coming-up-action')).toBeNull();
  });

  it('opens the map on the entry’s date from its one live chip', () => {
    const { onShowOnMap } = renderOpen({
      events: METEOR_EVENTS, todayStr: '2026-10-07', forecastDates: ['2026-10-21'],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Show dark-sky spots for Wed 21, peak day, Oct' }));
    expect(onShowOnMap).toHaveBeenCalledWith({
      kind: 'further-ahead', filterAction: null, darkSky: true, label: 'Orionids · Wed 21 Oct', date: '2026-10-21',
    });
  });
});

describe('FurtherAhead — a plan entry’s chips open the map, not the Plan tab (plan §11.26)', () => {
  const SOLSTICE = {
    entries: [wireEntry({
      id: 'solstice:2026-12-18:2026-12-24', type: 'solstice', family: 'sun-moon',
      title: 'Winter solstice', metric: null, prose: null,
      startDate: '2026-12-18', endDate: '2026-12-24',
      action: { label: 'See the plan for 21 Dec →', kind: 'plan', date: '2026-12-21' },
    })],
    counts: COUNTS,
  };

  it('draws the All spots row and sends an unfiltered handoff with the chip’s date', () => {
    const { onShowOnMap, onGoToPlan } = renderOpen({
      events: SOLSTICE, todayStr: '2026-12-10', forecastDates: ['2026-12-19'],
    });
    expect(screen.getByRole('group', { name: 'All spots by day' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show all spots for Sat 19 Dec' }));
    expect(onShowOnMap).toHaveBeenCalledWith({
      kind: 'further-ahead', filterAction: null, darkSky: false,
      label: 'Winter solstice · Sat 19 Dec', date: '2026-12-19',
    });
    expect(onGoToPlan).not.toHaveBeenCalled();
    expect(screen.queryByText(/See the plan/)).toBeNull();
  });
});

describe('FurtherAhead — a single-day plan entry draws a one-box All spots row (plan §11.26)', () => {
  const ECLIPSE = {
    entries: [wireEntry({
      id: 'eclipse:2026-10-21:2026-10-21', type: 'eclipse', family: 'eclipse', title: 'Partial eclipse',
      metric: null, prose: null, startDate: '2026-10-21', endDate: '2026-10-21',
      action: { label: 'See the plan for 21 Oct →', kind: 'plan', date: '2026-10-21' },
    })],
    counts: COUNTS,
  };

  it('opens the map unfiltered on its date from the one live chip, never the Plan tab', () => {
    const { onShowOnMap, onGoToPlan } = renderOpen({
      events: ECLIPSE, todayStr: '2026-10-07', forecastDates: ['2026-10-21'],
    });
    expect(screen.getByRole('group', { name: 'All spots' })).toBeInTheDocument();
    expect(screen.queryByText(/See the plan/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all spots for Wed 21, peak day, Oct' }));
    expect(onShowOnMap).toHaveBeenCalledWith({
      kind: 'further-ahead', filterAction: null, darkSky: false,
      label: 'Partial eclipse · Wed 21 Oct', date: '2026-10-21',
    });
    expect(onGoToPlan).not.toHaveBeenCalled();
  });

  it('dims the chip with the one short caption when its day has no forecast', () => {
    renderOpen({ events: ECLIPSE, todayStr: '2026-10-07', forecastDates: ['2026-10-08'] });
    expect(screen.getByRole('button', { name: 'Wed 21, peak day, Oct — no forecast yet' })).toBeDisabled();
    expect(screen.getByTestId('coming-up-day-chips-note')).toHaveTextContent('dimmed · no forecast yet');
  });
});


describe('FurtherAhead — guide doors (G3)', () => {
  beforeEach(() => mockOpenGuide.mockClear());

  it('draws no ? for fixed / could-still-move in the entries, only the topics ? in the bar', () => {
    renderPane();
    expect(within(screen.getByTestId('further-ahead-bar')).getAllByTestId('guide-link')).toHaveLength(1);
    expect(within(screen.getByTestId('coming-up-list')).queryByTestId('guide-link')).toBeNull();
  });

  it('puts the topics ? in the bar after the chips, and it opens coming-up#topics without changing the filter', () => {
    renderPane();
    const chips = screen.getByTestId('coming-up-chips');
    const link = within(screen.getByTestId('further-ahead-bar')).getByTestId('guide-link');
    expect(link).toHaveAccessibleName('Every topic explained');
    expect(chips.nextElementSibling).toBe(link);
    expect(chips).not.toContainElement(link);
    const before = within(chips).getAllByTestId('coming-up-chip').map((c) => c.getAttribute('aria-pressed'));
    fireEvent.click(link);
    expect(mockOpenGuide).toHaveBeenCalledWith('further-ahead', 'topics', expect.any(Object));
    expect(within(chips).getAllByTestId('coming-up-chip').map((c) => c.getAttribute('aria-pressed'))).toEqual(before);
  });
});

describe('FurtherAhead — graduation: it lists what This week does not already draw as a lane (D5)', () => {
  const PERSEIDS = ENTRIES[0].id;
  const SPRING = ENTRIES[1].id;
  const MOON = SUPERMOON.id;

  it('lists every entry when no lane carries one', () => {
    renderPane();
    expect(screen.getAllByTestId('coming-up-entry')).toHaveLength(2);
  });

  it('leaves out the entries a lane carries, and keeps the lane-less ones', () => {
    renderPane({ events: { entries: MOON_ENTRIES, counts: COUNTS }, graduatedIds: new Set([MOON]) });
    expect(screen.getAllByTestId('coming-up-entry')).toHaveLength(1);
    expect(document.querySelector(`[data-entry-id="${MOON}"]`)).toBeNull();
    expect(document.querySelector(`[data-entry-id="${PERSEIDS}"]`)).not.toBeNull();
  });

  it('keeps a tide run listed even when a lane carries it (runs never graduate)', () => {
    renderPane({ graduatedIds: new Set([SPRING]) });
    expect(screen.getAllByTestId('coming-up-entry')).toHaveLength(2);
    expect(document.querySelector(`[data-entry-id="${SPRING}"]`)).not.toBeNull();
  });

  it('says so when every entry has graduated, naming no filter', () => {
    renderPane({
      events: { entries: [wireEntry(), SUPERMOON], counts: COUNTS },
      graduatedIds: new Set([PERSEIDS, MOON]),
    });
    expect(screen.getByTestId('coming-up-empty')).toBeInTheDocument();
  });
});

describe('FurtherAhead — the remembered filter (D7)', () => {
  const chip = (id) => screen.getAllByTestId('coming-up-chip').find((c) => c.getAttribute('data-chip') === id);

  it('starts on All with nothing stored', () => {
    renderPane();
    expect(chip('all')).toHaveAttribute('aria-pressed', 'true');
  });

  it('remembers the chip the reader chose, under localStorage furtherAheadFilter', () => {
    renderPane();
    fireEvent.click(chip('coastal'));
    expect(localStorage.getItem('furtherAheadFilter')).toBe('coastal');
  });

  it('opens on the remembered chip next visit', () => {
    localStorage.setItem('furtherAheadFilter', 'coastal');
    renderPane();
    expect(chip('coastal')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('all')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByTestId('coming-up-entry')).toHaveLength(1);
  });

  it('falls back to All for a stored value that is not a chip', () => {
    localStorage.setItem('furtherAheadFilter', 'tides-only');
    renderPane();
    expect(chip('all')).toHaveAttribute('aria-pressed', 'true');
  });

  it('survives a localStorage that throws, on read and on write', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    renderPane();
    expect(chip('all')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(chip('coastal'));
    expect(chip('coastal')).toHaveAttribute('aria-pressed', 'true');
    get.mockRestore();
    set.mockRestore();
  });
});

describe('FurtherAhead — the heading carries the NEW badge, aria-hidden, and tells the shell it was reached (D6)', () => {
  const ARRIVAL = wireEntry({
    id: 'supermoon:2026-09-01:2026-09-01', type: 'supermoon', family: 'sun-moon', title: 'Supermoon',
    startDate: '2026-09-01', endDate: '2026-09-01', bits: 9, enteredWindow: '2026-08-08',
  });
  const BANDS = { list: 2, announce: 6, interrupt: 11 };
  let observers;

  beforeEach(() => {
    observers = [];
    globalThis.IntersectionObserver = class {
      constructor(callback) { this.callback = callback; this.observed = []; observers.push(this); }

      observe(node) { this.observed.push(node); }

      disconnect() { this.observed = []; }
    };
  });

  afterEach(() => { delete globalThis.IntersectionObserver; });

  it('shows a count badge on the heading, hidden from assistive technology, leaving the name clean', () => {
    renderPane({
      events: { entries: [ARRIVAL], counts: COUNTS, bands: BANDS },
      comingUpLastSeenDate: '2026-08-01',
    });
    const badge = screen.getByTestId('further-ahead-heading-badge');
    expect(badge).toHaveTextContent('1');
    expect(badge).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('heading', { level: 2 })).toHaveAccessibleName('Further ahead · dates known in advance');
  });

  it('draws a diamond for an interrupt-band arrival', () => {
    renderPane({
      events: { entries: [{ ...ARRIVAL, bits: 12 }], counts: COUNTS, bands: BANDS },
      comingUpLastSeenDate: '2026-08-01',
    });
    expect(screen.getByTestId('further-ahead-heading-badge')).toHaveTextContent('◆');
  });

  it('draws no badge when nothing is new', () => {
    renderPane({ events: { entries: [ARRIVAL], counts: COUNTS, bands: BANDS }, comingUpLastSeenDate: '2026-08-09' });
    expect(screen.queryByTestId('further-ahead-heading-badge')).toBeNull();
  });

  it('calls onHeadingSeen when the heading intersects the viewport, and not before', () => {
    const onHeadingSeen = vi.fn();
    renderPane({ onHeadingSeen });
    expect(observers).toHaveLength(1);
    expect(observers[0].observed).toEqual([screen.getByTestId('further-ahead-heading')]);
    expect(onHeadingSeen).not.toHaveBeenCalled();

    observers[0].callback([{ isIntersecting: false }]);
    expect(onHeadingSeen).not.toHaveBeenCalled();
    observers[0].callback([{ isIntersecting: true }]);
    expect(onHeadingSeen).toHaveBeenCalledTimes(1);
  });

  it('observes nothing without an onHeadingSeen, and nothing in a browser with no IntersectionObserver', () => {
    renderPane();
    expect(observers).toHaveLength(0);
    delete globalThis.IntersectionObserver;
    expect(() => renderPane({ onHeadingSeen: vi.fn() })).not.toThrow();
  });
});
