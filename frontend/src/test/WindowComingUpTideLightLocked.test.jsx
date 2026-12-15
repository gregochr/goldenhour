import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import FurtherAhead from '../components/FurtherAhead.jsx';
import WindowComingUpEntry from '../components/WindowComingUpEntry.jsx';
import { mockOpenGuide } from './guideContextMock.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

let mockTideLocked = true;
vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({
  useWindowFirstBriefing: () => ({ tideLocked: mockTideLocked }),
}));

/**
 * The Lite locked row on Coming up (coming-up-tide-light-locked-row-plan.md §4).
 *
 * <p><b>What breaks if these fail:</b> a Lite reader's tide card closes over the gap where Pro's sunrise and
 * sunset high-water rows sit and nothing says what is missing, the row promises an aligned morning a withheld
 * run may not have, the row leaks served tide, a stale session draws a silent gap, or the row becomes a
 * focusable control inside a card button.
 */

const TODAY = '2026-08-09';
const LABEL = 'High water at sunrise and sunset';
const BODY = 'Pro shows where high water falls against sunrise and sunset on this run.';

const tide = (id, start, over = {}) => ({
  id, type: 'spring-tide', startDate: start, endDate: start, kind: 'ALMANAC', family: 'coastal',
  title: `Run ${id}`, superlative: null, metric: null, prose: null,
  facts: [{ segments: [{ text: 'range', tone: 'base' }, { text: '4.6 m', tone: 'strong' }] }],
  action: { label: 'Show coastal spots →', kind: 'coastal-spots', date: start },
  ...over,
});

const COUNTS = { fixed: 3, forecast: 0, byFamily: { coastal: 3 } };

/** Rows start closed (only a watched one starts open): press every row so its panel is drawn. */
const openAllRows = () => {
  screen.getAllByTestId('coming-up-row').forEach((row) => fireEvent.click(row));
};

const renderPane = (entries) => {
  const result = renderClosedPane(entries);
  openAllRows();
  return result;
};

const renderClosedPane = (entries) => render(
  <FurtherAhead
    id="p"
    headingId="t"
    status="ready"
    events={{ entries, counts: COUNTS }}
    todayStr={TODAY}
    onRetry={vi.fn()}
    onGoToPlan={vi.fn()}
    onShowOnMap={vi.fn()}
    onMarkSeen={vi.fn()}
  />,
);

/** A view as `buildEntryView` produces one, for the entry-level cases. */
const view = (over = {}) => ({
  id: 'spring-tide:2026-08-16:2026-08-18',
  type: 'spring-tide',
  family: 'coastal',
  isForecast: false,
  rail: {
    dow: null, day: '16–18', month: 'Aug', text: '16–18 Aug', from: '16', to: '18 Aug', isRange: true, countdown: 'in 7 days',
  },
  title: 'Spring tide run',
  superlative: null,
  metric: null,
  prose: null,
  facts: [],
  action: { label: 'Show coastal spots for 16 Aug →', kind: 'coastal-spots', date: '2026-08-16' },
  interactive: false,
  tide: null,
  coincidence: null,
  isNew: false,
  ...over,
});

const renderEntry = (over, open = true) => render(
  <WindowComingUpEntry entry={view(over)} open={open} onGoToPlan={vi.fn()} onShowOnMap={vi.fn()} />,
);

beforeEach(() => {
  mockTideLocked = true;
  mockOpenGuide.mockClear();
  localStorage.clear();
  sessionStorage.clear();
});

describe('Coming up — the Lite locked tide-light row', () => {
  it('draws the row inside the facts block, after the last fact, with the exact words', () => {
    renderPane([tide('a', '2026-08-12', { lightRowsWithheld: true })]);
    const facts = screen.getByTestId('coming-up-facts');
    const row = within(facts).getByTestId('coming-up-tide-light-locked');
    const fact = within(facts).getByTestId('coming-up-fact');
    expect(fact.compareDocumentPosition(row)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(row.parentElement).toBe(facts);
    expect(within(row).getByTestId('coming-up-tide-light-locked-label')).toHaveTextContent(LABEL);
    expect(within(row).getByTestId('coming-up-tide-light-locked-pill')).toHaveTextContent('Pro');
    expect(within(row).getByTestId('coming-up-tide-light-locked-body')).toHaveTextContent(BODY);
    expect(within(row).getByTestId('wf-cu-locked-sketch')).toHaveAttribute('aria-hidden', 'true');
  });

  it('is static: no role, tabindex, title or link, and its one control is the guide door (G3)', () => {
    renderPane([tide('a', '2026-08-12', { lightRowsWithheld: true })]);
    const row = screen.getByTestId('coming-up-tide-light-locked');
    expect(row).not.toHaveAttribute('role');
    expect(row).not.toHaveAttribute('tabindex');
    expect(row).not.toHaveAttribute('title');
    // Was: no button at all. G3 adds "What does this do?"; it is the only focusable thing in the row.
    expect(within(row).getAllByRole('button').map((b) => b.getAttribute('data-testid'))).toEqual(['guide-why']);
    expect(within(row).queryByRole('link')).toBeNull();
    expect(within(row).getByTestId('wf-cu-locked-sketch')).toHaveAttribute('focusable', 'false');
    expect(row).not.toHaveTextContent(/upgrade/i);
  });

  it('draws the row on EVERY flagged card, not only the first', () => {
    renderPane([
      tide('a', '2026-08-12', { lightRowsWithheld: true }),
      tide('b', '2026-08-20', { lightRowsWithheld: true }),
    ]);
    const rows = screen.getAllByTestId('coming-up-entry');
    expect(within(rows[0]).getByTestId('coming-up-tide-light-locked')).toBeInTheDocument();
    expect(within(rows[1]).getByTestId('coming-up-tide-light-locked')).toBeInTheDocument();
  });

  it('draws no row on an unflagged tide card', () => {
    renderPane([tide('a', '2026-08-12'), tide('b', '2026-08-20', { lightRowsWithheld: true })]);
    const rows = screen.getAllByTestId('coming-up-entry');
    expect(within(rows[0]).queryByTestId('coming-up-tide-light-locked')).toBeNull();
    expect(within(rows[1]).getByTestId('coming-up-tide-light-locked')).toBeInTheDocument();
  });

  it('draws no row when the flag is absent, as on a Pro or Admin body', () => {
    mockTideLocked = false;
    renderPane([tide('a', '2026-08-12'), tide('b', '2026-08-20')]);
    expect(screen.queryByTestId('coming-up-tide-light-locked')).toBeNull();
  });

  it('draws the row from the wire flag alone, even when the client still thinks the reader is Pro', () => {
    // A demoted Pro session: the server sends a Lite body, the client role is stale.
    mockTideLocked = false;
    renderPane([tide('a', '2026-08-12', { lightRowsWithheld: true })]);
    expect(screen.getByTestId('coming-up-tide-light-locked')).toHaveTextContent(LABEL);
  });

  it('draws the row on a supermoon-hosted merged card, whatever its family', () => {
    renderPane([tide('a', '2026-08-12', {
      type: 'supermoon', family: 'sun-moon', lightRowsWithheld: true,
      coincidence: [{ family: 'coastal', name: 'Spring tide', factsLabel: 'Wed 12 Aug' }],
    })]);
    expect(screen.getByTestId('coming-up-entry')).toHaveAttribute('data-family', 'sun-moon');
    expect(screen.getByTestId('coming-up-tide-light-locked')).toHaveTextContent(LABEL);
  });

  it('keeps the neutral sentence on a miss-only card, which may have no aligned morning at all', () => {
    // Both event rows were misses and were withheld; nothing is left but the flag.
    renderPane([tide('a', '2026-08-12', { facts: [], lightRowsWithheld: true })]);
    const body = screen.getByTestId('coming-up-tide-light-locked-body');
    expect(body).toHaveTextContent(BODY);
    expect(body).not.toHaveTextContent(/which morning|which evening/i);
  });

  it('never draws a tide-light door, whatever the role', () => {
    renderPane([tide('a', '2026-08-12', { lightRowsWithheld: true })]);
    expect(screen.queryByTestId('coming-up-tide-light-upsell-door')).toBeNull();
    expect(screen.queryByTestId('coming-up-tide-light-upsell-trigger')).toBeNull();
  });

  it('never draws a tide-light door for a Pro-looking client either', () => {
    mockTideLocked = false;
    renderPane([tide('b', '2026-08-20', { lightRowsWithheld: true })]);
    expect(screen.queryByTestId('coming-up-tide-light-upsell-door')).toBeNull();
  });
});

describe('WindowComingUpEntry — the locked row in isolation', () => {
  it('renders the facts block for a flagged entry with no tide and no facts left', () => {
    renderEntry({ lightRowsWithheld: true });
    const facts = screen.getByTestId('coming-up-facts');
    expect(within(facts).getByTestId('coming-up-tide-light-locked')).toHaveTextContent(LABEL);
    expect(within(facts).queryByTestId('coming-up-fact')).toBeNull();
  });

  it('renders no facts block for an unflagged entry with no tide and no facts', () => {
    renderEntry({ lightRowsWithheld: false });
    expect(screen.queryByTestId('coming-up-facts')).toBeNull();
  });

  it('is a direct child of the facts block beside the tide sparkline and a single fact, so the scoped CSS applies', () => {
    renderEntry({
      tide: { range: 4.1, delta: 0.6, phase: 'HW' },
      facts: [{ segments: [{ text: 'range', tone: 'base' }, { text: '4.1 m', tone: 'strong' }] }],
      lightRowsWithheld: true,
    });
    const facts = screen.getByTestId('coming-up-facts');
    const row = within(facts).getByTestId('coming-up-tide-light-locked');
    // The CSS hangs on `.wf-cu-facts > .wf-cu-locked`; jsdom cannot lay it out.
    expect(row).toHaveClass('wf-cu-locked');
    expect(row.parentElement).toBe(facts);
    expect(within(facts).getByTestId('coming-up-tide-sparkline-label')).toHaveTextContent('4.1 m +0.6 vs avg');
  });

  it('draws the row beside the row button, never inside it, and keeps its words apart in the text', () => {
    renderEntry({
      tide: { range: 4.1, delta: 0.6, phase: 'HW' },
      lightRowsWithheld: true,
    });
    const button = screen.getByTestId('coming-up-row');
    const row = screen.getByTestId('coming-up-tide-light-locked');
    expect(button.contains(row)).toBe(false);
    expect(screen.getByTestId('coming-up-panel').contains(row)).toBe(true);
    expect(row.textContent).toContain(`${LABEL} Pro`);
    expect(row.textContent).toContain(BODY);
  });

  it('tells a closed row that Pro is inside: a Pro mark in the row button, no locked row until it opens', () => {
    renderEntry({ lightRowsWithheld: true }, false);
    const button = screen.getByTestId('coming-up-row');
    expect(within(button).getByTestId('coming-up-pro-mark')).toHaveTextContent('Pro');
    expect(screen.queryByTestId('coming-up-tide-light-locked')).toBeNull();
    expect(screen.getByTestId('coming-up-panel')).toBeEmptyDOMElement();
  });

  it('draws no Pro mark on a row whose rows are not withheld', () => {
    renderEntry({ lightRowsWithheld: false }, false);
    expect(screen.queryByTestId('coming-up-pro-mark')).toBeNull();
  });

  it('draws an identical sketch for different tide data and carries none of the fixture digits', () => {
    const first = renderEntry({ tide: { range: 4.1, delta: 0.6, phase: 'HW' }, lightRowsWithheld: true });
    const sketchA = within(first.container).getByTestId('wf-cu-locked-sketch').outerHTML;
    first.unmount();
    const second = renderEntry({ tide: { range: 7.9, delta: -1.3, phase: 'LW' }, lightRowsWithheld: true });
    const sketchB = within(second.container).getByTestId('wf-cu-locked-sketch').outerHTML;
    expect(sketchB).toBe(sketchA);
    expect(sketchA).not.toContain('4.1');
    expect(sketchA).not.toContain('7.9');
  });
});

describe('WindowComingUpEntry — guide doors on a tide run (G3)', () => {
  it('draws "What does this do?" in the locked row, and a press opens coming-up#tides without touching the card', () => {
    const onGoToPlan = vi.fn();
    const onShowOnMap = vi.fn();
    render(<WindowComingUpEntry entry={view({ lightRowsWithheld: true })} open onGoToPlan={onGoToPlan} onShowOnMap={onShowOnMap} />);
    const why = within(screen.getByTestId('coming-up-tide-light-locked')).getByTestId('guide-why');
    fireEvent.click(why);
    expect(mockOpenGuide).toHaveBeenCalledWith('further-ahead', 'tides', expect.any(Object));
    expect(onGoToPlan).not.toHaveBeenCalled();
    expect(onShowOnMap).not.toHaveBeenCalled();
  });

  it('draws the locked-row link only for a Lite body (the wire flag), never on an unflagged run', () => {
    renderEntry({ lightRowsWithheld: false, facts: [{ segments: [{ text: 'range', tone: 'base' }] }] });
    expect(screen.queryByTestId('guide-why')).toBeNull();
  });

  it('draws a ? in the facts block of a tide run only, opening coming-up#tides', () => {
    const { unmount } = renderEntry({ facts: [{ segments: [{ text: 'range', tone: 'base' }] }] });
    const link = within(screen.getByTestId('coming-up-facts')).getByTestId('guide-link');
    expect(link).toHaveAccessibleName('How tide entries work');
    fireEvent.click(link);
    expect(mockOpenGuide).toHaveBeenCalledWith('further-ahead', 'tides', expect.any(Object));
    unmount();
    renderEntry({
      type: 'meteor-shower',
      family: 'night-sky',
      facts: [{ segments: [{ text: 'radiates', tone: 'base' }] }],
    });
    expect(screen.queryByTestId('guide-link')).toBeNull();
  });

  it('draws no door while the row is closed (the panel is empty)', () => {
    renderEntry({
      lightRowsWithheld: true,
      facts: [{ segments: [{ text: 'range', tone: 'base' }] }],
    }, false);
    expect(screen.queryByTestId('guide-link')).toBeNull();
    expect(screen.queryByTestId('guide-why')).toBeNull();
  });
});
