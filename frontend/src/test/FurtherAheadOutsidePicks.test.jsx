import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import FurtherAhead from '../components/FurtherAhead.jsx';
import { SubRegionStatusProvider } from '../context/SubRegionStatusContext.jsx';
import { comingUpOutsideFacts, outsideLineText } from '../utils/comingUpOutside.js';
import { isCoastalLocation, isDarkSkyLocation } from '../utils/locationPredicates.js';
import { FIRST_CHOICE, OPEN, LOCKED_FULL } from './subRegionFixtures.js';

vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn(), saveSubRegions: vi.fn() }));
import { getSubRegions } from '../api/subRegionApi.js';

let mockBriefing = {};
vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({
  useWindowFirstBriefing: () => mockBriefing,
}));

/**
 * Coming up for a Lite reader outside their picks (sub-regions-plan §11 S5b-2, items 10-12; closed-by-default rows,
 * strip-back-plan.md SB3).
 *
 * <p><b>What breaks if these fail:</b> the line says a reader has no coastal or dark-sky place when they do (or
 * stays silent when they do not), the line and the map disagree about what coastal means, the door lands inside a
 * row button or twice, the door is not on the first rendered row with a line, a closed row's door is left unexplained
 * (the door carries the line while the row is closed), the copy slips into "upgrade" or "not rated", or a Pro,
 * Admin or flag-off reader sees any of it.
 */

const TODAY = '2026-08-09';
const COAST_LINE = /None of your sub-regions are on the coast\. These days open the map with coastal spots shown outside your sub-regions\./;
const DARK_LINE = /None of your sub-regions are dark-sky sites\. These nights open the map with dark-sky spots shown outside your sub-regions\./;

const LOCATIONS = [
  { id: 1, name: 'Bamburgh', locationType: ['SEASCAPE'], bortleClass: 3 },
  { id: 2, name: 'Saltburn', locationType: ['SEASCAPE', 'LANDSCAPE'], bortleClass: 5 },
  { id: 3, name: 'Malham', locationType: ['LANDSCAPE'], bortleClass: 4 },
  { id: 4, name: 'Hardraw', locationType: ['WATERFALL'], bortleClass: null, tideType: ['HIGH'] },
  { id: 5, name: 'Whitby', locationType: ['SEASCAPE'], bortleClass: 6 },
];

const entry = (id, kind, start, over = {}) => ({
  id, type: kind === 'coastal-spots' ? 'spring-tide' : 'meteor', startDate: start, endDate: start, kind: 'ALMANAC',
  family: kind === 'coastal-spots' ? 'coastal' : 'night-sky', title: `Entry ${id}`,
  superlative: null, metric: null, prose: null, facts: [], threshold: null,
  action: { label: 'Show spots →', kind, date: start }, ...over,
});

const COUNTS = { fixed: 4, forecast: 0, byFamily: { coastal: 2, 'night-sky': 2 } };

/** Presses every closed row open: the line and the doors sit in the opened panel. */
const openRows = () => {
  screen.queryAllByTestId('coming-up-row')
    .filter((row) => row.getAttribute('aria-expanded') === 'false')
    .forEach((row) => fireEvent.click(row));
};

function renderPane(entries, {
  briefing = {}, status = OPEN, locations = LOCATIONS, open = true,
} = {}) {
  mockBriefing = { tideLocked: false, allowedLocationIds: null, ...briefing };
  getSubRegions.mockResolvedValue(status);
  const onOpen = vi.fn();
  const view = render(
    <SubRegionStatusProvider enabled={Array.isArray(mockBriefing.allowedLocationIds)} onOpen={onOpen}>
      <FurtherAhead
        id="p"
        headingId="further-ahead-h"
        status="ready"
        events={{ entries, counts: COUNTS }}
        todayStr={TODAY}
        onRetry={vi.fn()}
        onGoToPlan={vi.fn()}
        onShowOnMap={vi.fn()}
        onMarkSeen={vi.fn()}
        locations={locations}
      />
    </SubRegionStatusProvider>,
  );
  if (open) openRows();
  return { ...view, onOpen };
}

const COAST = [entry('c1', 'coastal-spots', '2026-08-12'), entry('c2', 'coastal-spots', '2026-08-20')];
const DARK = [entry('d1', 'dark-sky-spots', '2026-08-13'), entry('d2', 'dark-sky-spots', '2026-08-22')];

// The chip a reader chose is remembered (D7), so a press in one test must not open the next on it.
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); sessionStorage.clear(); });

describe('the shared predicates (item 10)', () => {
  it('coastal is SEASCAPE in locationType, never tideType', () => {
    expect(isCoastalLocation({ locationType: ['LANDSCAPE', 'SEASCAPE'] })).toBe(true);
    expect(isCoastalLocation({ locationType: ['LANDSCAPE'], tideType: ['HIGH'] })).toBe(false);
    expect(isCoastalLocation({})).toBe(false);
  });

  it('dark sky is Bortle 4 or darker, and no Bortle is not dark', () => {
    expect(isDarkSkyLocation({ bortleClass: 4 })).toBe(true);
    expect(isDarkSkyLocation({ bortleClass: 5 })).toBe(false);
    expect(isDarkSkyLocation({ bortleClass: null })).toBe(false);
  });

  it('counts the roster and the allowed places by those predicates; null when unshaped', () => {
    expect(comingUpOutsideFacts(LOCATIONS, null)).toBeNull();
    expect(comingUpOutsideFacts(LOCATIONS, undefined)).toBeNull();
    const facts = comingUpOutsideFacts(LOCATIONS, [2, 3]);
    expect(facts.coastal).toEqual({ roster: 3, allowed: 1 });
    expect(facts.darkSky).toEqual({ roster: 2, allowed: 1 });
    expect(facts.zeroPicks).toBe(false);
    expect(comingUpOutsideFacts(LOCATIONS, []).zeroPicks).toBe(true);
  });

  it('pins isDarkSkyLocation on odd Bortle values', () => {
    expect(isDarkSkyLocation({})).toBe(false);
    expect(isDarkSkyLocation({ bortleClass: undefined })).toBe(false);
    expect(isDarkSkyLocation({ bortleClass: null })).toBe(false);
    expect(isDarkSkyLocation({ bortleClass: 0 })).toBe(true);
    expect(isDarkSkyLocation({ bortleClass: '4' })).toBe(true);
    expect(isDarkSkyLocation({ bortleClass: 4 })).toBe(true);
    expect(isDarkSkyLocation({ bortleClass: 5 })).toBe(false);
  });

  it('says nothing about a roster that has not loaded', () => {
    expect(outsideLineText('coastal', comingUpOutsideFacts([], [1]))).toBeNull();
  });
});

describe('Coming up — the line under the door row (item 11)', () => {
  it('shows the coastal line when no allowed place is coastal, and the dark-sky line likewise', async () => {
    renderPane([...COAST, ...DARK], { briefing: { allowedLocationIds: [4] } });
    const lines = screen.getAllByTestId('coming-up-outside-line');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toHaveTextContent(/None of your sub-regions are on the coast. This day opens the map with coastal spots shown outside your sub-regions./);
    expect(lines[2]).toHaveTextContent(/None of your sub-regions are dark-sky sites. This night opens/);
  });

  it('shows no coastal line when an allowed place is coastal, and no dark-sky line when one is dark', () => {
    renderPane([...COAST, ...DARK], { briefing: { allowedLocationIds: [1] } });
    expect(screen.queryByText(COAST_LINE)).toBeNull();
    expect(screen.queryByText(DARK_LINE)).toBeNull();
    expect(screen.queryAllByTestId('coming-up-outside-line')).toHaveLength(0);
  });

  it('keeps the two subjects independent', () => {
    // Malham is dark (Bortle 4) but not coastal.
    renderPane([...COAST, ...DARK], { briefing: { allowedLocationIds: [3] } });
    const lines = screen.getAllByTestId('coming-up-outside-line');
    expect(lines).toHaveLength(2);
    lines.forEach((l) => expect(l).toHaveTextContent(/None of your sub-regions are on the coast\./));
  });

  it('says to choose sub-regions when the reader holds none, for both subjects', () => {
    renderPane([COAST[0], DARK[0]], { briefing: { allowedLocationIds: [] }, status: FIRST_CHOICE });
    const lines = screen.getAllByTestId('coming-up-outside-line');
    expect(lines[0]).toHaveTextContent('Choose your sub-regions in Settings to see ratings at coastal spots.');
    expect(lines[1]).toHaveTextContent('Choose your sub-regions in Settings to see ratings at dark-sky spots.');
  });

  it('keeps the chips live under the line, and the line is inside the opened panel, after the chips', () => {
    renderPane([COAST[0]], { briefing: { allowedLocationIds: [3] } });
    const panel = screen.getByTestId('coming-up-panel');
    const chips = within(panel).getByTestId('coming-up-day-chips');
    const line = within(panel).getByTestId('coming-up-outside-line');
    expect(chips.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(chips).getByTestId('coming-up-day-chip')).toBeEnabled();
    expect(line).toHaveTextContent(/This day opens/);
  });

  it('keeps the single map door live under the line for a run over the chip cap', () => {
    renderPane([entry('c1', 'coastal-spots', '2026-08-12', { endDate: '2026-09-30' })], {
      briefing: { allowedLocationIds: [3] },
    });
    const panel = screen.getByTestId('coming-up-panel');
    const action = within(panel).getByTestId('coming-up-action');
    expect(action.tagName).toBe('BUTTON');
    const line = within(panel).getByTestId('coming-up-outside-line');
    expect(line).toHaveTextContent(COAST_LINE);
    expect(action.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps the line out of a closed row: it is inside the panel, which is not drawn until the row opens', () => {
    renderPane([COAST[0]], { briefing: { allowedLocationIds: [3] }, open: false });
    expect(screen.queryByTestId('coming-up-outside-line')).toBeNull();
    fireEvent.click(screen.getByTestId('coming-up-row'));
    expect(screen.getByTestId('coming-up-outside-line')).toHaveTextContent(/This day opens/);
  });

  it('draws no line on an entry with no coastal or dark-sky door', () => {
    renderPane([entry('p1', 'plan', '2026-08-12')], { briefing: { allowedLocationIds: [3] } });
    expect(screen.queryByTestId('coming-up-outside-line')).toBeNull();
    expect(screen.queryByTestId('coming-up-subregion-door')).toBeNull();
  });

  it('never says upgrade, not rated or not scored', () => {
    renderPane([...COAST, ...DARK], { briefing: { allowedLocationIds: [3] } });
    expect(screen.getByTestId('further-ahead').textContent).not.toMatch(/upgrade|not rated|not scored/i);
  });
});

describe('Coming up — the sub-regions door (item 12)', () => {
  it('draws exactly one door, a sibling after the first entry\'s panel, with the S4 status line and action', async () => {
    renderPane([...COAST, ...DARK], { briefing: { allowedLocationIds: [3] } });
    expect(screen.getAllByTestId('coming-up-subregion-door')).toHaveLength(1);
    const rows = screen.getAllByTestId('coming-up-entry');
    const door = within(rows[0]).getByTestId('coming-up-subregion-door');
    const panel = within(rows[0]).getByTestId('coming-up-panel');
    expect(door.previousElementSibling).toBe(panel);
    expect(panel.contains(door)).toBe(false);
    expect(within(rows[0]).getByTestId('coming-up-row').contains(door)).toBe(false);
    expect(await within(door).findByTestId('coming-up-subregion-status-line')).toBeInTheDocument();
    expect(within(door).getByTestId('coming-up-subregion-action')).toHaveTextContent('Change your sub-regions');
    expect(within(rows[1]).queryByTestId('coming-up-subregion-door')).toBeNull();
  });

  it('keeps the one door visible when its row is closed, and carries the line in its own note', () => {
    renderPane([entry('c1', 'coastal-spots', '2026-11-20', { endDate: '2026-12-30' })], {
      briefing: { allowedLocationIds: [3] }, open: false,
    });
    expect(screen.getByTestId('coming-up-entry')).toHaveAttribute('data-open', 'false');
    const door = screen.getByTestId('coming-up-subregion-door');
    expect(within(door).getByTestId('coming-up-subregion-note')).toHaveTextContent(COAST_LINE);
    expect(screen.queryByTestId('coming-up-outside-line')).toBeNull();
  });

  it('drops the door\'s note once the row is opened, because the opened panel carries the line itself', () => {
    renderPane([entry('c1', 'coastal-spots', '2026-08-12', { endDate: '2026-09-30' })], {
      briefing: { allowedLocationIds: [3] }, open: false,
    });
    expect(screen.getByTestId('coming-up-subregion-note')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('coming-up-row'));
    expect(screen.queryByTestId('coming-up-subregion-note')).toBeNull();
    expect(screen.getByTestId('coming-up-outside-line')).toHaveTextContent(COAST_LINE);
    expect(screen.getByTestId('coming-up-subregion-door')).toBeInTheDocument();
  });

  it('puts the door outside the row button for an over-cap entry', () => {
    renderPane([entry('c1', 'coastal-spots', '2026-08-12', { endDate: '2026-09-30' })], {
      briefing: { allowedLocationIds: [3] },
    });
    const row = screen.getByTestId('coming-up-row');
    const door = screen.getByTestId('coming-up-subregion-door');
    expect(row.tagName).toBe('BUTTON');
    expect(row.contains(door)).toBe(false);
    expect(door.parentElement).toBe(screen.getByTestId('coming-up-entry'));
  });

  it('puts the door on the first row with an outside line, even one carrying the locked tide row', () => {
    // The old rule skipped a row holding the Lite locked tide row; it is gone.
    const entries = [
      entry('c1', 'coastal-spots', '2026-08-12', { lightRowsWithheld: true }),
      entry('c2', 'coastal-spots', '2026-08-20'),
    ];
    renderPane(entries, { briefing: { tideLocked: true, allowedLocationIds: [3] } });
    const rows = screen.getAllByTestId('coming-up-entry');
    expect(within(rows[0]).getByTestId('coming-up-tide-light-locked')).toBeInTheDocument();
    expect(within(rows[0]).getByTestId('coming-up-subregion-door')).toBeInTheDocument();
    expect(within(rows[1]).queryByTestId('coming-up-subregion-door')).toBeNull();
    expect(screen.getAllByTestId('coming-up-subregion-door')).toHaveLength(1);
    // Both rows carry the line.
    expect(within(rows[0]).getByTestId('coming-up-outside-line')).toBeInTheDocument();
    expect(within(rows[1]).getByTestId('coming-up-outside-line')).toBeInTheDocument();
  });

  it('shows the Pro mark on a closed row that holds the locked tide row, and the door beside it', () => {
    renderPane([entry('c1', 'coastal-spots', '2026-08-12', { lightRowsWithheld: true })], {
      briefing: { tideLocked: true, allowedLocationIds: [3] }, open: false,
    });
    expect(within(screen.getByTestId('coming-up-row')).getByTestId('coming-up-pro-mark')).toHaveTextContent('Pro');
    expect(screen.getByTestId('coming-up-subregion-door')).toBeInTheDocument();
  });

  it('puts the door on the first RENDERED row with a line under an active filter chip', () => {
    const entries = [
      entry('n1', 'dark-sky-spots', '2026-08-11'),
      entry('c1', 'coastal-spots', '2026-08-12', { lightRowsWithheld: true }),
      entry('c2', 'coastal-spots', '2026-08-20', { lightRowsWithheld: true }),
    ];
    renderPane(entries, { briefing: { tideLocked: true, allowedLocationIds: [4] } });
    // Unfiltered, the dark-sky row is first and holds the door.
    expect(within(screen.getAllByTestId('coming-up-entry')[0]).getByTestId('coming-up-subregion-door')).toBeInTheDocument();
    const coastalChip = screen.getAllByTestId('coming-up-chip')
      .find((chip) => /coastal/i.test(chip.textContent));
    fireEvent.click(coastalChip);
    const rows = screen.getAllByTestId('coming-up-entry');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByTestId('coming-up-subregion-door')).toBeInTheDocument();
    expect(within(rows[1]).queryByTestId('coming-up-subregion-door')).toBeNull();
  });

  it('names the coastal door with the roster count', () => {
    renderPane(COAST, { briefing: { allowedLocationIds: [3] } });
    const trigger = screen.getByTestId('coming-up-subregions-coast-upsell-trigger');
    expect(trigger).toHaveTextContent('Coastal spots everywhere');
    expect(within(trigger).getByText('Pro')).toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.getByTestId('coming-up-subregions-coast-upsell-heading')).toHaveTextContent('Coastal spots everywhere');
    expect(screen.getByTestId('coming-up-subregions-coast-upsell-body')).toHaveTextContent(
      'Pro rates all 3 coastal spots, Berwick to Bridlington, on every morning and evening of the run.',
    );
  });

  it('names the dark-sky door with the roster count', () => {
    renderPane(DARK, { briefing: { allowedLocationIds: [2] } });
    const trigger = screen.getByTestId('coming-up-subregions-darksky-upsell-trigger');
    expect(trigger).toHaveTextContent('Dark-sky spots everywhere');
    fireEvent.click(trigger);
    expect(screen.getByTestId('coming-up-subregions-darksky-upsell-body')).toHaveTextContent(
      'Pro rates all 2 dark-sky spots, in every sub-region, on every night of the run.',
    );
  });

  it('uses the singular for a roster of one', () => {
    renderPane(COAST, {
      briefing: { allowedLocationIds: [3] },
      locations: [LOCATIONS[0], LOCATIONS[2]],
    });
    fireEvent.click(screen.getByTestId('coming-up-subregions-coast-upsell-trigger'));
    const body = screen.getByTestId('coming-up-subregions-coast-upsell-body');
    expect(body).toHaveTextContent('Pro rates the coastal spot on every morning and evening of the run.');
    expect(body.textContent).not.toMatch(/1 coastal spots/);
  });

  it('opens a non-modal dialog with no link, no upgrade, and Escape closes the door only', () => {
    renderPane(COAST, { briefing: { allowedLocationIds: [3] } });
    const trigger = screen.getByTestId('coming-up-subregions-coast-upsell-trigger');
    fireEvent.click(trigger);
    const pop = screen.getByTestId('coming-up-subregions-coast-upsell-popover');
    expect(pop).toHaveAttribute('role', 'dialog');
    expect(pop).not.toHaveAttribute('aria-modal');
    expect(pop.querySelector('a')).toBeNull();
    expect(pop.textContent).not.toMatch(/upgrade/i);
    const outer = vi.fn();
    document.addEventListener('keydown', outer);
    fireEvent.keyDown(pop, { key: 'Escape' });
    document.removeEventListener('keydown', outer);
    expect(outer).not.toHaveBeenCalled();
    expect(screen.queryByTestId('coming-up-subregions-coast-upsell-popover')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(screen.getByTestId('further-ahead')).toBeInTheDocument();
  });

  it('opens Settings through the status provider, and opens no dialog of its own', async () => {
    const { onOpen } = renderPane(COAST, { briefing: { allowedLocationIds: [3] } });
    const action = await screen.findByTestId('coming-up-subregion-action');
    expect(screen.queryAllByRole('dialog')).toHaveLength(0);
    fireEvent.click(action);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByRole('dialog')).toHaveLength(0);
  });

  it('offers no change button at the limit, only the line that says when', async () => {
    renderPane(COAST, { briefing: { allowedLocationIds: [3] }, status: LOCKED_FULL });
    expect(await screen.findByTestId('coming-up-subregion-status-line')).toHaveTextContent(/25 November/);
    expect(screen.queryByTestId('coming-up-subregion-action')).toBeNull();
  });

  it('gives a reader with no picks the Choose button only', async () => {
    renderPane([...COAST, ...DARK], { briefing: { allowedLocationIds: [] }, status: FIRST_CHOICE });
    const door = await screen.findByTestId('coming-up-subregion-door');
    expect(await within(door).findByTestId('coming-up-subregion-action')).toHaveTextContent('Choose your sub-regions');
    expect(within(door).queryByTestId('coming-up-subregion-status-line')).toBeNull();
    expect(screen.queryByTestId('coming-up-subregions-coast-upsell-door')).toBeNull();
    expect(screen.getAllByTestId('coming-up-subregion-door')).toHaveLength(1);
  });
});

describe('Coming up — residuals and filters', () => {
  it('does not let an untyped allowed place suppress the coastal line', () => {
    const untyped = { id: 9, name: 'Nowhere', locationType: [], bortleClass: 6 };
    renderPane([COAST[0]], { briefing: { allowedLocationIds: [9] }, locations: [...LOCATIONS, untyped] });
    expect(screen.getByTestId('coming-up-outside-line')).toHaveTextContent(/are on the coast/);
  });

  it('draws one door on a mixed tab, on the first entry, with that entry subject', () => {
    renderPane([...COAST, ...DARK], { briefing: { allowedLocationIds: [4] } });
    const doors = screen.getAllByTestId('coming-up-subregion-door');
    expect(doors).toHaveLength(1);
    expect(doors[0]).toHaveAttribute('data-subject', 'coastal');
    expect(within(screen.getAllByTestId('coming-up-entry')[0]).getByTestId('coming-up-subregion-door')).toBe(doors[0]);
  });

  it('moves the door to the first visible entry when the filter changes', () => {
    renderPane([...COAST, ...DARK], { briefing: { allowedLocationIds: [4] } });
    fireEvent.click(screen.getByRole('button', { name: /Night sky/ }));
    const doors = screen.getAllByTestId('coming-up-subregion-door');
    expect(doors).toHaveLength(1);
    expect(doors[0]).toHaveAttribute('data-subject', 'darkSky');
    expect(screen.getAllByTestId('coming-up-entry')[0]).toContainElement(doors[0]);
  });

  it('draws no line on a withheld, chipless door', () => {
    mockBriefing = { tideLocked: false, allowedLocationIds: [4] };
    getSubRegions.mockResolvedValue(OPEN);
    render(
      <SubRegionStatusProvider enabled onOpen={vi.fn()}>
        <FurtherAhead
          id="p" headingId="further-ahead-h" status="ready" todayStr={TODAY} locations={LOCATIONS}
          events={{ entries: [entry('c1', 'coastal-spots', '2026-08-12', { endDate: '2026-09-30' })], counts: COUNTS }}
          forecastDates={[]}
          onRetry={vi.fn()} onGoToPlan={vi.fn()} onShowOnMap={vi.fn()} onMarkSeen={vi.fn()}
        />
      </SubRegionStatusProvider>,
    );
    openRows();
    expect(screen.getByTestId('coming-up-action')).toHaveAttribute('data-withheld', 'true');
    expect(screen.queryByTestId('coming-up-outside-line')).toBeNull();
  });

  it('draws no empty door row when there is nothing to put in it', () => {
    mockBriefing = { tideLocked: false, allowedLocationIds: [] };
    getSubRegions.mockResolvedValue(FIRST_CHOICE);
    render(
      <SubRegionStatusProvider enabled>
        <FurtherAhead
          id="p" headingId="further-ahead-h" status="ready" todayStr={TODAY} locations={LOCATIONS}
          events={{ entries: [COAST[0]], counts: COUNTS }}
          onRetry={vi.fn()} onGoToPlan={vi.fn()} onShowOnMap={vi.fn()} onMarkSeen={vi.fn()}
        />
      </SubRegionStatusProvider>,
    );
    // Closed, the door is the only place the line can sit, so it draws with the note alone.
    expect(screen.getByTestId('coming-up-subregion-note')).toBeInTheDocument();
    openRows();
    expect(screen.getByTestId('coming-up-outside-line')).toBeInTheDocument();
    expect(screen.queryByTestId('coming-up-subregion-door')).toBeNull();
  });
});

describe('Coming up — unshaped bodies are unchanged', () => {
  it.each([
    ['Pro, Admin or flag off (allowedLocationIds null)', null],
    ['no list served at all', undefined],
  ])('draws no line and no door for %s', (_name, allowedLocationIds) => {
    const { container } = renderPane([...COAST, ...DARK], { briefing: { allowedLocationIds } });
    expect(screen.queryByTestId('coming-up-outside-line')).toBeNull();
    expect(screen.queryByTestId('coming-up-subregion-door')).toBeNull();
    expect(container.querySelector('.wf-cu-outside, .wf-cu-subregion-door')).toBeNull();
    expect(getSubRegions).not.toHaveBeenCalled();
  });

  it('renders the same markup with or without the roster for an unshaped body', () => {
    const norm = (html) => html.replace(/_r_[0-9a-z]+_/g, '_id_');
    const a = norm(renderPane([...COAST, ...DARK]).container.innerHTML);
    document.body.innerHTML = '';
    const b = norm(renderPane([...COAST, ...DARK], { locations: undefined }).container.innerHTML);
    expect(b).toBe(a);
  });
});
