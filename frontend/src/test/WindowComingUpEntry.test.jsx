import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, within, fireEvent, cleanup } from '@testing-library/react';
import WindowComingUpEntry, { tideDeltaText, entryPanelId } from '../components/WindowComingUpEntry.jsx';
import { SubRegionStatusProvider } from '../context/SubRegionStatusContext.jsx';
import { buildEntryView } from '../utils/comingUpFeed.js';
import { warning as polledWarning } from './warningsFixture.js';
import { withFavourites } from './favouritesKit.jsx';
import { labelInNameResult } from './labelInNameCheck.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);
vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn(), saveSubRegions: vi.fn() }));

afterEach(cleanup);

const ID = 'spring-tide:2026-08-16:2026-08-18';

/** A view as `buildEntryView` produces one (strip-back-plan.md SB3: one row, one panel). */
const view = (over = {}) => ({
  id: ID,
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
  detail: null,
  facts: [],
  action: { label: 'Show coastal spots for 16 Aug →', kind: 'coastal-spots', date: '2026-08-16' },
  interactive: true,
  tide: null,
  coincidence: null,
  isNew: false,
  ...over,
});

const FACTS = [
  { segments: [{ text: 'range', tone: 'base' }, { text: '4.6 m', tone: 'strong' }] },
  {
    segments: [
      { text: 'sunrise ·', tone: 'base' },
      { text: 'HW 05:44, 34m before', tone: 'accent' },
    ],
  },
];

const renderEntry = (over, props = {}) => {
  const onGoToPlan = vi.fn();
  const onShowOnMap = vi.fn();
  const result = render(
    <WindowComingUpEntry
      entry={view(over)}
      onGoToPlan={onGoToPlan}
      onShowOnMap={onShowOnMap}
      open
      {...props}
    />,
  );
  return { ...result, onGoToPlan, onShowOnMap };
};

const rowOf = () => screen.getByTestId('coming-up-row');
const panelOf = () => screen.getByTestId('coming-up-panel');

describe('tideDeltaText', () => {
  it('signs a positive delta with a plus and one decimal', () => {
    expect(tideDeltaText({ delta: 1.9 })).toBe('+1.9 m vs avg');
  });

  it('signs a negative delta with a true minus sign', () => {
    expect(tideDeltaText({ delta: -0.4 })).toBe('−0.4 m vs avg');
  });

  it('prints an exactly-average delta with no sign', () => {
    expect(tideDeltaText({ delta: 0 })).toBe('0.0 m vs avg');
  });

  it('is null for no tide, or a tide without a numeric delta', () => {
    expect(tideDeltaText(null)).toBeNull();
    expect(tideDeltaText(undefined)).toBeNull();
    expect(tideDeltaText({})).toBeNull();
    expect(tideDeltaText({ delta: '1.9' })).toBeNull();
  });
});

describe('entryPanelId', () => {
  it('makes a DOM-safe id from an entry id', () => {
    expect(entryPanelId(ID)).toBe('spring-tide-2026-08-16-2026-08-18-panel');
  });
});

describe('WindowComingUpEntry — structure', () => {
  it('is a list item holding the row button and the panel it controls', () => {
    renderEntry();
    const item = screen.getByRole('listitem');
    expect(item).toBe(screen.getByTestId('coming-up-entry'));
    expect(item).toHaveAttribute('data-entry-id', ID);
    expect(item).toHaveAttribute('data-family', 'coastal');
    expect(item).toHaveAttribute('data-type', 'spring-tide');
    expect(rowOf().tagName).toBe('BUTTON');
    expect(item.contains(panelOf())).toBe(true);
  });

  it('points the row at the panel by id, and states open or closed', () => {
    const { rerender } = renderEntry({}, { open: false });
    expect(rowOf()).toHaveAttribute('aria-controls', panelOf().id);
    expect(panelOf().id).toBe(entryPanelId(ID));
    expect(rowOf()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('coming-up-entry')).toHaveAttribute('data-open', 'false');
    rerender(<WindowComingUpEntry entry={view()} open onGoToPlan={vi.fn()} onShowOnMap={vi.fn()} />);
    expect(rowOf()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('coming-up-entry')).toHaveAttribute('data-open', 'true');
  });

  it('carries no aria-label on the row: its name is computed from its content', () => {
    renderEntry();
    expect(rowOf()).not.toHaveAttribute('aria-label');
  });

  it('is closed by default, hiding an empty panel', () => {
    render(<WindowComingUpEntry entry={view({ facts: FACTS, prose: 'Some prose.' })} onGoToPlan={vi.fn()} onShowOnMap={vi.fn()} />);
    expect(panelOf()).toHaveAttribute('hidden');
    expect(panelOf()).toBeEmptyDOMElement();
    expect(rowOf()).toHaveAttribute('aria-expanded', 'false');
  });

  it('draws content only while open: a closed row has an empty panel, an open one has it all', () => {
    const { unmount } = renderEntry({ facts: FACTS, prose: 'Some prose.' }, { open: false });
    expect(panelOf()).toBeEmptyDOMElement();
    expect(screen.queryByTestId('coming-up-facts')).toBeNull();
    expect(screen.queryByTestId('coming-up-watch')).toBeNull();
    unmount();
    renderEntry({ facts: FACTS, prose: 'Some prose.' });
    expect(panelOf()).not.toHaveAttribute('hidden');
    expect(screen.getByTestId('coming-up-facts')).toBeInTheDocument();
  });

  it('presses through onToggleOpen from the whole row', () => {
    const onToggleOpen = vi.fn();
    renderEntry({}, { open: false, onToggleOpen });
    fireEvent.click(rowOf());
    expect(onToggleOpen).toHaveBeenCalledTimes(1);
  });

  it('draws none of the retired parts: rail box, toggles, card, glyph, aside, join note', () => {
    renderEntry({ facts: FACTS, tide: { range: 5.2, delta: 1.9, phase: 'HW' } });
    [
      'coming-up-rail', 'coming-up-toggle', 'coming-up-toggle-all', 'coming-up-card', 'coming-up-glyph',
      'coming-up-aside', 'coming-up-join-note',
    ].forEach((id) => expect(screen.queryByTestId(id)).toBeNull());
  });

  it('keeps the entry\'s fresh and watched classes for the stylesheet', () => {
    renderEntry({ isForecast: true, isNew: true }, { watched: true });
    const item = screen.getByTestId('coming-up-entry');
    expect(item).toHaveClass('wf-cu-ent', 'wf-cu-ent-fresh', 'wf-cu-ent-watched');
    cleanup();
    renderEntry();
    expect(screen.getByTestId('coming-up-entry')).not.toHaveClass('wf-cu-ent-fresh', 'wf-cu-ent-watched');
  });
});

describe('WindowComingUpEntry — the row', () => {
  it('draws a range date as from, a dash hidden from readers, and to, with a spoken "to"', () => {
    renderEntry({}, { open: false });
    const date = screen.getByTestId('coming-up-date');
    expect(date.textContent).toBe('16– to 18 Aug');
    expect(date.querySelector('[aria-hidden="true"]')).toHaveTextContent('–');
    expect(date.querySelector('.sr-only')).toHaveTextContent('to');
    expect(rowOf()).toHaveAccessibleName(/^Spring tide run,\s*16\s*to\s*18 Aug$/);
  });

  it('draws a single day as its own text, with no dash', () => {
    renderEntry({
      rail: {
        dow: 'Sun', day: '13', month: 'Dec', text: 'Sun 13 Dec', from: null, to: null, isRange: false, countdown: 'in 12 days',
      },
    }, { open: false });
    const date = screen.getByTestId('coming-up-date');
    expect(date.textContent).toBe('Sun 13 Dec');
    expect(date.querySelector('.sr-only')).toBeNull();
    expect(rowOf()).toHaveAccessibleName(/^Spring tide run,\s*Sun 13 Dec$/);
  });

  it('states the title and draws no tags, superlative or metric when there are none', () => {
    renderEntry({}, { open: false });
    expect(screen.getByTestId('coming-up-title')).toHaveTextContent('Spring tide run');
    expect(screen.getByTestId('coming-up-tags')).toBeEmptyDOMElement();
    expect(screen.queryByTestId('coming-up-superlative')).toBeNull();
    expect(screen.queryByTestId('coming-up-metric')).toBeNull();
    expect(screen.queryByTestId('coming-up-new-flag')).toBeNull();
    expect(screen.queryByTestId('coming-up-tag-next4')).toBeNull();
    expect(screen.queryByTestId('coming-up-pro-mark')).toBeNull();
  });

  it('draws the superlative, the metric, New and In next 4 days in the row', () => {
    renderEntry({
      superlative: 'biggest until November', metric: '~20/hr', isNew: true, inNext4Days: true,
    }, { open: false });
    const row = rowOf();
    expect(within(row).getByTestId('coming-up-superlative')).toHaveTextContent('biggest until November');
    expect(within(row).getByTestId('coming-up-metric')).toHaveTextContent('~20/hr');
    expect(within(row).getByTestId('coming-up-new-flag')).toHaveTextContent('New');
    expect(within(row).getByTestId('coming-up-tag-next4')).toHaveTextContent('In next 4 days');
    const title = screen.getByTestId('coming-up-title');
    expect(title.compareDocumentPosition(screen.getByTestId('coming-up-new-flag')) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();
  });

  it('draws a Pro mark in the row only when the Lite tide rows are withheld', () => {
    renderEntry({ lightRowsWithheld: true }, { open: false });
    expect(within(rowOf()).getByTestId('coming-up-pro-mark')).toHaveTextContent('Pro');
    cleanup();
    renderEntry({ lightRowsWithheld: false }, { open: false });
    expect(screen.queryByTestId('coming-up-pro-mark')).toBeNull();
  });

  it('computes one name from the visible words: title, tags, date, metric, each its own word', () => {
    renderEntry({
      superlative: 'biggest until November', metric: '4.6 m', isNew: true, inNext4Days: true, lightRowsWithheld: true,
    }, { open: false });
    // jsdom trims whitespace-only text nodes in the name; a browser keeps the single spaces the row draws.
    expect(rowOf()).toHaveAccessibleName(
      /^Spring tide run\s*New\s*In next 4 days\s*biggest until November\s*Pro,\s*16\s*to\s*18 Aug\s*4\.6 m$/,
    );
  });

  it('marks a watched entry with the bookmark and a spoken "watching," before the title', () => {
    renderEntry({}, { open: false, watched: true });
    expect(screen.getByTestId('coming-up-entry')).toHaveAttribute('data-watched', 'true');
    expect(within(rowOf()).getByTestId('bookmark-mark')).toHaveAttribute('aria-hidden', 'true');
    expect(rowOf()).toHaveAccessibleName(/^watching,\s*Spring tide run,\s*16\s*to\s*18 Aug$/);
  });

  it('draws no watched mark and no data-watched on an unwatched entry', () => {
    renderEntry({}, { open: false });
    expect(screen.getByTestId('coming-up-entry')).not.toHaveAttribute('data-watched');
    expect(screen.queryByTestId('bookmark-mark')).toBeNull();
    expect(rowOf()).not.toHaveAccessibleName(/watching/);
  });
});

describe('WindowComingUpEntry — the row, label in name (WCAG 2.5.3)', () => {
  it.each([
    ['a range, plain', {}, {}],
    ['a single day', {
      rail: {
        dow: 'Sun', day: '13', month: 'Dec', text: 'Sun 13 Dec', from: null, to: null, isRange: false, countdown: null,
      },
    }, {}],
    ['every tag and the metric', {
      superlative: 'biggest until November', metric: '4.6 m', isNew: true, inNext4Days: true, lightRowsWithheld: true,
    }, {}],
    ['a watched entry', {}, { watched: true }],
  ])('passes axe: %s', async (_name, over, props) => {
    renderEntry(over, { open: false, ...props });
    const result = await labelInNameResult(rowOf());
    expect(result.violations).toBe(0);
    expect(result.incomplete).toBe(0);
  });
});

describe('WindowComingUpEntry — the opened panel: lead', () => {
  it('opens with the countdown and the prose in one lead paragraph', () => {
    renderEntry({ prose: 'The moon’s alignment pulls the tide further out.' });
    const lead = panelOf().firstElementChild;
    expect(lead.tagName).toBe('P');
    expect(lead).toHaveClass('wf-cu-lead');
    expect(within(lead).getByTestId('coming-up-countdown')).toHaveTextContent('in 7 days');
    expect(within(lead).getByTestId('coming-up-prose')).toHaveTextContent('The moon’s alignment pulls the tide further out.');
    expect(lead.textContent).toBe('in 7 days The moon’s alignment pulls the tide further out.');
  });

  it('falls back to the served detail when there is no prose', () => {
    renderEntry({ prose: null, detail: 'Strong winds' });
    expect(screen.getByTestId('coming-up-prose')).toHaveTextContent('Strong winds');
  });

  it('prefers the prose over the detail', () => {
    renderEntry({ prose: 'The prose.', detail: 'The detail.' });
    expect(screen.getByTestId('coming-up-prose')).toHaveTextContent('The prose.');
    expect(panelOf()).not.toHaveTextContent('The detail.');
  });

  it('draws the countdown alone, with no stray space, when there is no prose or detail', () => {
    renderEntry();
    expect(screen.getByTestId('coming-up-countdown')).toHaveTextContent('in 7 days');
    expect(screen.queryByTestId('coming-up-prose')).toBeNull();
    expect(panelOf().querySelector('.wf-cu-lead').textContent).toBe('in 7 days');
  });

  it('draws the prose alone when there is nothing to count from', () => {
    renderEntry({
      rail: {
        dow: null, day: '16–18', month: 'Aug', text: '16–18 Aug', from: '16', to: '18 Aug', isRange: true, countdown: null,
      },
      prose: 'Just the prose.',
    });
    expect(screen.queryByTestId('coming-up-countdown')).toBeNull();
    expect(panelOf().querySelector('.wf-cu-lead').textContent).toBe('Just the prose.');
  });

  it('draws an empty lead when there is neither a countdown nor any words', () => {
    renderEntry({
      rail: {
        dow: null, day: '16–18', month: 'Aug', text: '16–18 Aug', from: '16', to: '18 Aug', isRange: true, countdown: null,
      },
    });
    expect(screen.queryByTestId('coming-up-countdown')).toBeNull();
    expect(screen.queryByTestId('coming-up-prose')).toBeNull();
  });
});

describe('WindowComingUpEntry — the opened panel: facts', () => {
  it('draws no facts block when there are no facts, no tide delta and nothing withheld', () => {
    renderEntry({ facts: [] });
    expect(screen.queryByTestId('coming-up-facts')).toBeNull();
    expect(screen.getByTestId('coming-up-title')).toBeInTheDocument();
  });

  it('draws one queryable fact per served fact, each kept whole, one per line with no separator', () => {
    renderEntry({ facts: FACTS });
    const facts = screen.getByTestId('coming-up-facts');
    const items = within(facts).getAllByTestId('coming-up-fact');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('range 4.6 m');
    expect(items[1]).toHaveTextContent('sunrise · HW 05:44, 34m before');
    expect(facts.querySelector('ul.wf-cu-facts-line').children).toHaveLength(2);
    expect(facts.querySelector('ul.wf-cu-facts-line').textContent).not.toMatch(/ · range|m · sunrise/);
    expect(within(facts).queryByTestId('coming-up-tide-delta')).toBeNull();
  });

  it('keeps all three tones from the served segments', () => {
    renderEntry({ facts: FACTS });
    const [one, two] = within(screen.getByTestId('coming-up-facts')).getAllByTestId('coming-up-fact');
    const tonesOf = (fact) => within(fact).getAllByText(/./).map((el) => el.getAttribute('data-tone'));
    expect(tonesOf(one)).toEqual(['base', 'strong']);
    expect(tonesOf(two)).toEqual(['base', 'accent']);
  });

  it('keeps a row\'s non-breaking spaces intact (tide-both-lights W1)', () => {
    const NB = ' ';
    renderEntry({
      facts: [{
        segments: [
          { text: `sunrise${NB}· `, tone: 'base' },
          { text: `HW${NB}07:40, 10m${NB}before`, tone: 'accent' },
          { text: `${NB}· Wed${NB}28`, tone: 'base' },
        ],
      }],
    });
    const fact = screen.getByTestId('coming-up-fact');
    expect(fact.textContent).toBe(`sunrise${NB}·  HW${NB}07:40, 10m${NB}before ${NB}· Wed${NB}28`);
  });

  it('leads the facts with the tide sparkline, then the served facts, and says the delta only once', () => {
    renderEntry({ tide: { range: 5.2, delta: 1.9, phase: 'HW' }, facts: FACTS });
    const facts = screen.getByTestId('coming-up-facts');
    const spark = within(facts).getByTestId('coming-up-tide-sparkline-label');
    expect(spark).toHaveTextContent('5.2 m +1.9 vs avg');
    expect(within(facts).queryByTestId('coming-up-tide-delta')).toBeNull();
    expect(within(facts).getAllByTestId('coming-up-fact')).toHaveLength(2);
    expect(facts.querySelector('ul.wf-cu-facts-line').children).toHaveLength(2);
    expect(spark.compareDocumentPosition(within(facts).getAllByTestId('coming-up-fact')[0]) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();
  });

  it('draws the sparkline alone, with no facts line, when the entry has no served facts', () => {
    renderEntry({ tide: { range: 3.1, delta: -0.4, phase: 'HW' } });
    expect(screen.getByTestId('coming-up-tide-sparkline')).toBeInTheDocument();
    expect(screen.getByTestId('coming-up-facts').querySelector('ul')).toBeNull();
  });

  it('keeps the `+x m vs avg` lead only where no sparkline can draw (no phase served)', () => {
    renderEntry({ tide: { range: 3.1, delta: -0.4 }, facts: FACTS });
    expect(screen.queryByTestId('coming-up-tide-sparkline')).toBeNull();
    expect(screen.getByTestId('coming-up-tide-delta')).toHaveTextContent('−0.4 m vs avg');
    cleanup();
    renderEntry({ tide: { range: 3.3, delta: 0 } });
    expect(screen.getByTestId('coming-up-tide-delta')).toHaveTextContent('0.0 m vs avg');
    expect(screen.getByTestId('coming-up-facts').querySelector('ul').textContent).toBe('0.0 m vs avg');
  });

  it('draws the tide guide link only on a tide run, and on a supermoon that absorbed one', () => {
    renderEntry({ facts: FACTS });
    expect(within(screen.getByTestId('coming-up-facts')).getByTestId('guide-link'))
      .toHaveAccessibleName('How tide entries work');
    cleanup();
    renderEntry({
      type: 'supermoon', family: 'sun-moon', facts: FACTS,
      coincidence: [{ family: 'coastal', type: 'king-tide', name: 'King tide run', factsLabel: 'x' }],
    });
    expect(screen.getByTestId('guide-link')).toBeInTheDocument();
    cleanup();
    renderEntry({
      type: 'meteor-shower', family: 'night-sky',
      facts: [{ segments: [{ text: 'radiates from the ', tone: 'base' }, { text: 'Gemini', tone: 'strong' }] }],
    });
    expect(screen.queryByTestId('guide-link')).toBeNull();
    expect(screen.getByTestId('coming-up-facts')).toHaveTextContent('radiates from the Gemini');
  });

  it('draws a supermoon with no absorbed run and no coincidence without the guide link', () => {
    renderEntry({ type: 'supermoon', family: 'sun-moon', facts: FACTS, coincidence: null });
    expect(screen.queryByTestId('guide-link')).toBeNull();
  });
});

describe('WindowComingUpEntry — the opened panel: threshold line', () => {
  it('renders the served threshold line after the coincidence lines and before the day strip', () => {
    renderEntry({
      threshold: 'The other 4 runs in this window ranged 3.6–4.3 m.',
      coincidence: [{ family: 'coastal', type: 'king-tide', name: 'King tide run', factsLabel: 'x' }],
    });
    const line = screen.getByTestId('coming-up-threshold');
    expect(line).toHaveTextContent('The other 4 runs in this window ranged 3.6–4.3 m.');
    expect(line).toHaveClass('wf-cu-threshold');
    const coin = screen.getByTestId('coming-up-coincidence');
    expect(coin.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const door = screen.getByTestId('coming-up-action');
    expect(line.compareDocumentPosition(door) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders no threshold line when the server sent none', () => {
    renderEntry({ threshold: null });
    expect(screen.queryByTestId('coming-up-threshold')).toBeNull();
  });
});

describe('WindowComingUpEntry — the opened panel: coincidence lines', () => {
  const COINCIDENCE = [
    { family: 'sun-moon', name: 'Supermoon', factsLabel: 'Mon 26 Oct · moonrise 17:22' },
  ];

  it('draws no coincidence block when the entry did not merge, or the list is empty', () => {
    renderEntry({ coincidence: null });
    expect(screen.queryByTestId('coming-up-coincidence')).toBeNull();
    cleanup();
    renderEntry({ coincidence: [] });
    expect(screen.queryByTestId('coming-up-coincidence')).toBeNull();
  });

  it('draws one paragraph per served line, never a synthesized self line', () => {
    renderEntry({
      coincidence: [...COINCIDENCE, { family: 'coastal', name: 'Spring tide', factsLabel: 'Wed 28 Oct' }],
    });
    const lines = screen.getAllByTestId('coming-up-coincidence-line');
    expect(lines).toHaveLength(2);
    lines.forEach((line) => expect(line.tagName).toBe('P'));
    expect(within(screen.getByTestId('coming-up-coincidence')).queryByText('Spring tide run')).toBeNull();
  });

  it('keys each line\'s colour on its own family and prints its served facts label verbatim', () => {
    renderEntry({ family: 'coastal', coincidence: COINCIDENCE });
    expect(screen.getByTestId('coming-up-coincidence-line')).toHaveAttribute('data-family', 'sun-moon');
    expect(screen.getByTestId('coming-up-coincidence-facts')).toHaveTextContent('Mon 26 Oct · moonrise 17:22');
  });

  it('draws the line\'s topic icon after the swatch, resolved by its family, aria-hidden', () => {
    renderEntry({ coincidence: COINCIDENCE });
    const line = screen.getByTestId('coming-up-coincidence-line');
    const swatch = line.querySelector('.wf-cu-coin-swatch');
    const glyph = within(line).getByTestId('coming-up-coincidence-glyph');
    expect(glyph.querySelector('[data-icon]')).toHaveAttribute('data-icon', 'SUPERMOON');
    expect(glyph).toHaveTextContent('');
    expect(glyph).toHaveAttribute('aria-hidden', 'true');
    expect(swatch.compareDocumentPosition(glyph) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('prefers the line\'s own type over its family', () => {
    renderEntry({
      coincidence: [{
        family: 'sun-moon', type: 'lunar-eclipse', name: 'Lunar eclipse', factsLabel: 'today',
      }],
    });
    const glyph = screen.getByTestId('coming-up-coincidence-glyph');
    expect(glyph.querySelector('[data-icon]')).toHaveAttribute('data-icon', 'LUNAR_ECLIPSE');
  });

  it('draws the row\'s own topic icon in its tile, and keeps data-family for the tint', () => {
    renderEntry({ family: 'coastal', type: 'king-tide' });
    const tile = screen.getByTestId('coming-up-tile');
    expect(tile).toHaveAttribute('data-icon', 'KING_TIDE');
    expect(tile).toHaveAttribute('data-family', 'coastal');
  });

  it('draws no glyph for a line whose family resolves to nothing', () => {
    renderEntry({ coincidence: [{ family: 'not-a-real-family', name: 'Mystery event', factsLabel: 'today' }] });
    expect(screen.queryByTestId('coming-up-coincidence-glyph')).toBeNull();
  });

  it('draws the prose and the coincidence lines together, prose first', () => {
    renderEntry({ prose: 'The tide runs further out than usual.', coincidence: COINCIDENCE });
    const prose = screen.getByTestId('coming-up-prose');
    const coin = screen.getByTestId('coming-up-coincidence');
    expect(prose.compareDocumentPosition(coin) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps the panel order: lead, facts, coincidence, door, outside line, watch', () => {
    renderEntry(
      { prose: 'Prose.', facts: FACTS, coincidence: COINCIDENCE },
      { outsideLine: 'None of your sub-regions are on the coast.' },
    );
    const ids = ['coming-up-prose', 'coming-up-facts', 'coming-up-coincidence', 'coming-up-action', 'coming-up-outside-line'];
    const nodes = ids.map((id) => screen.getByTestId(id));
    for (let i = 1; i < nodes.length; i += 1) {
      expect(nodes[i - 1].compareDocumentPosition(nodes[i]) & Node.DOCUMENT_POSITION_FOLLOWING, ids[i]).toBeTruthy();
    }
  });
});

describe('WindowComingUpEntry — the door: a single action', () => {
  it('draws a quiet button with the served label for an interactive action', () => {
    renderEntry();
    const action = screen.getByTestId('coming-up-action');
    expect(action.tagName).toBe('BUTTON');
    expect(action).toHaveTextContent('Show coastal spots for 16 Aug →');
    expect(action).not.toHaveAttribute('data-withheld');
  });

  it('sends a plan action to onGoToPlan with its date, and nowhere else', () => {
    const { onGoToPlan, onShowOnMap } = renderEntry({
      action: { label: 'See the plan for 2 Sept →', kind: 'plan', date: '2026-09-02' },
    });
    fireEvent.click(screen.getByTestId('coming-up-action'));
    expect(onGoToPlan).toHaveBeenCalledWith('2026-09-02');
    expect(onShowOnMap).not.toHaveBeenCalled();
  });

  it('sends a coastal-spots action to the map with the SEASCAPE filter', () => {
    const { onGoToPlan, onShowOnMap } = renderEntry({
      title: 'Spring tide run',
      action: { label: 'Show coastal spots for 16 Aug →', kind: 'coastal-spots', date: '2026-08-16' },
    });
    fireEvent.click(screen.getByTestId('coming-up-action'));
    expect(onShowOnMap).toHaveBeenCalledWith({
      kind: 'further-ahead', filterAction: 'SEASCAPE', label: 'Spring tide run', date: '2026-08-16',
    });
    expect(onGoToPlan).not.toHaveBeenCalled();
  });

  it('sends a dark-sky-spots action to the map with the darkSky flag', () => {
    const { onGoToPlan, onShowOnMap } = renderEntry({
      title: 'Perseids',
      action: { label: 'Show dark-sky spots →', kind: 'dark-sky-spots', date: '2026-08-16' },
    });
    fireEvent.click(screen.getByTestId('coming-up-action'));
    expect(onShowOnMap).toHaveBeenCalledWith({
      kind: 'further-ahead', darkSky: true, label: 'Perseids', date: '2026-08-16',
    });
    expect(onGoToPlan).not.toHaveBeenCalled();
  });

  it('dispatches nothing for a served kind it does not know', () => {
    const { onGoToPlan, onShowOnMap } = renderEntry({
      action: { label: 'Something served', kind: 'a-future-kind', date: '2026-08-16' },
    });
    fireEvent.click(screen.getByTestId('coming-up-action'));
    expect(onGoToPlan).not.toHaveBeenCalled();
    expect(onShowOnMap).not.toHaveBeenCalled();
  });

  it('draws a span, not a control, for an action that is not interactive, and says nothing on a click', () => {
    const { onGoToPlan, onShowOnMap } = renderEntry({
      action: { label: 'Nowhere to go', kind: null, date: '2026-08-16' },
      interactive: false,
    });
    const action = screen.getByTestId('coming-up-action');
    expect(action.tagName).toBe('SPAN');
    expect(action).toHaveTextContent('Nowhere to go');
    expect(screen.queryByTestId('coming-up-action')).not.toHaveAttribute('data-withheld');
    expect(within(panelOf()).queryByRole('button', { name: 'Nowhere to go' })).toBeNull();
    fireEvent.click(action);
    expect(onGoToPlan).not.toHaveBeenCalled();
    expect(onShowOnMap).not.toHaveBeenCalled();
  });
});

describe('WindowComingUpEntry — a map door withheld for want of a forecast (plan §11.24)', () => {
  const WITHHELD = {
    action: { label: 'Show coastal spots for 11 Oct →', kind: 'coastal-spots', date: '2026-10-11' },
    interactive: false,
    actionWithheld: true,
    actionNote: 'Coastal spots: no forecast for 11 Oct',
  };

  it('prints the reason in place of the served label, never both, and draws no button for it', () => {
    renderEntry(WITHHELD);
    const action = screen.getByTestId('coming-up-action');
    expect(action.tagName).toBe('SPAN');
    expect(action).toHaveTextContent('Coastal spots: no forecast for 11 Oct');
    expect(action).not.toHaveTextContent('Show coastal spots');
    expect(screen.queryByText(/Show coastal spots/)).toBeNull();
    expect(within(panelOf()).queryByRole('button')).toBeNull();
  });

  it('marks the action line withheld, for the stylesheet and for a reader of the DOM', () => {
    renderEntry(WITHHELD);
    const action = screen.getByTestId('coming-up-action');
    expect(action).toHaveAttribute('data-withheld', 'true');
    expect(action).toHaveClass('wf-cu-action', 'wf-cu-action-withheld');
  });

  it('dispatches nothing on a click', () => {
    const { onShowOnMap, onGoToPlan } = renderEntry(WITHHELD);
    fireEvent.click(screen.getByTestId('coming-up-action'));
    expect(onShowOnMap).not.toHaveBeenCalled();
    expect(onGoToPlan).not.toHaveBeenCalled();
  });

  it('withholds a dark-sky door the same way', () => {
    renderEntry({
      ...WITHHELD,
      action: { label: 'Show dark-sky spots for 11 Oct →', kind: 'dark-sky-spots', date: '2026-10-11' },
      actionNote: 'Dark-sky spots: no forecast for 11 Oct',
    });
    expect(screen.getByTestId('coming-up-action')).toHaveTextContent('Dark-sky spots: no forecast for 11 Oct');
  });

  it('leaves a live door as a button with the served label and no withheld marker', () => {
    renderEntry({ actionWithheld: false, actionNote: null });
    const action = screen.getByTestId('coming-up-action');
    expect(action.tagName).toBe('BUTTON');
    expect(action).not.toHaveAttribute('data-withheld');
    expect(action).not.toHaveClass('wf-cu-action-withheld');
  });
});

describe('WindowComingUpEntry — a one-day entry that has passed', () => {
  it('draws no door: no chip row, no button, no note', () => {
    renderEntry({
      doorless: true,
      interactive: false,
      dayChips: null,
      action: { label: 'Show dark-sky spots for 3 Jan →', kind: 'dark-sky-spots', date: '2027-01-03' },
    });

    expect(screen.queryByTestId('coming-up-action')).toBeNull();
    expect(screen.queryByTestId('coming-up-day-chips')).toBeNull();
    expect(screen.queryByRole('button', { name: /dark-sky/i })).toBeNull();
    expect(screen.queryByText(/Show dark-sky spots/)).toBeNull();
  });
});

describe('WindowComingUpEntry — a short run is a row of per-day doors (plan §11.25)', () => {
  /** Chips as `buildEntryView` builds them for 9–14 Oct, peaking on the 11th, viewed on the 7th with
   *  only the 9th and 10th held. */
  const chip = (date, dow, day, over = {}) => ({
    date,
    dow,
    day,
    monthWord: null,
    dateLabel: `${dow} ${day} Oct`,
    today: false,
    gone: false,
    peak: false,
    live: false,
    ...over,
  });
  const RUN_CHIPS = [
    chip('2026-10-09', 'Fri', '9', { live: true }),
    chip('2026-10-10', 'Sat', '10', { live: true }),
    chip('2026-10-11', 'Sun', '11', { peak: true }),
    chip('2026-10-12', 'Mon', '12'),
    chip('2026-10-13', 'Tue', '13'),
    chip('2026-10-14', 'Wed', '14'),
  ];
  const RUN = {
    title: 'Spring tide run',
    action: { label: 'Show coastal spots for 11 Oct →', kind: 'coastal-spots', date: '2026-10-11' },
    interactive: false,
    actionWithheld: false,
    actionNote: null,
    dayChips: RUN_CHIPS,
    doorNoun: 'Coastal spots',
  };
  const chipNamed = (name) => screen.getByRole('button', { name });

  it('puts the chips in a group named for the door, and replaces the action line entirely', () => {
    renderEntry(RUN);
    const group = screen.getByRole('group', { name: 'Coastal spots by day' });
    expect(within(group).getAllByTestId('coming-up-day-chip')).toHaveLength(6);
    expect(screen.queryByTestId('coming-up-action')).toBeNull();
    expect(screen.getByTestId('coming-up-day-chips')).toHaveTextContent('Coastal spots by day');
  });

  it('draws no chips while the row is closed', () => {
    renderEntry(RUN, { open: false });
    expect(screen.queryByTestId('coming-up-day-chips')).toBeNull();
    expect(screen.queryByTestId('coming-up-day-chip')).toBeNull();
  });

  it('names a live chip with the full fact', () => {
    renderEntry(RUN);
    expect(chipNamed('Show coastal spots for Fri 9 Oct')).toBeEnabled();
    expect(chipNamed('Show coastal spots for Sat 10 Oct')).toBeEnabled();
  });

  it('names a dimmed chip, disabled, with its reason, and marks the dimmed peak', () => {
    renderEntry(RUN);
    expect(chipNamed('Mon 12 Oct — no forecast yet')).toBeDisabled();
    const peak = chipNamed('Sun 11, peak day, Oct — no forecast yet');
    expect(peak).toBeDisabled();
    expect(peak).toHaveAttribute('data-peak', 'true');
    expect(peak).toHaveAttribute('data-live', 'false');
  });

  it('names a live peak chip with ", peak day" appended', () => {
    renderEntry({
      ...RUN,
      dayChips: RUN_CHIPS.map((c) => (c.peak ? { ...c, live: true } : c)),
    });
    const peak = chipNamed('Show coastal spots for Sun 11, peak day, Oct');
    expect(peak).toBeEnabled();
    expect(peak).toHaveAttribute('data-peak', 'true');
    expect(chipNamed('Show coastal spots for Sat 10 Oct')).toHaveAttribute('data-peak', 'false');
  });

  it('carries no range, metre or percentile wording in any chip name or any bar', () => {
    renderEntry(RUN);
    screen.getAllByTestId('coming-up-day-chip').forEach((c) => {
      expect(c.getAttribute('aria-label')).not.toMatch(/metre|percent|range/);
    });
    expect(screen.queryByTestId('coming-up-range-axis')).toBeNull();
    expect(screen.queryByTestId('coming-up-range-bar')).toBeNull();
    expect(screen.queryByTestId('coming-up-day-col')).toBeNull();
    expect(panelOf().querySelector('.wf-cu-day-col')).toBeNull();
  });

  it('reads Today in the weekday slot, and the word Today in the name, for today\'s chip', () => {
    renderEntry({
      ...RUN,
      dayChips: RUN_CHIPS.map((c) => (c.date === '2026-10-09' ? { ...c, today: true } : c)),
    });
    const today = chipNamed('Show coastal spots for Today 9 Oct');
    expect(today).toHaveTextContent('Today');
    expect(today).not.toHaveTextContent('Fri');
    expect(chipNamed('Show coastal spots for Sat 10 Oct')).toHaveTextContent('Sat');
  });

  it('draws the weekday and the day number, with a sub-line only on the peak or a new month', () => {
    renderEntry({
      ...RUN,
      dayChips: [
        chip('2026-09-30', 'Wed', '30', { live: true, dateLabel: 'Wed 30 Sept' }),
        chip('2026-10-01', 'Thu', '1', { live: true, monthWord: 'Oct', peak: true }),
        chip('2026-10-02', 'Fri', '2', { monthWord: null }),
        chip('2026-10-03', 'Sat', '3', { monthWord: 'Oct' }),
      ],
    });
    const chips = screen.getAllByTestId('coming-up-day-chip');
    expect(within(chips[0]).queryByTestId('coming-up-day-chip-sub')).toBeNull();
    expect(within(chips[2]).queryByTestId('coming-up-day-chip-sub')).toBeNull();
    expect(within(chips[1]).getByTestId('coming-up-day-chip-sub').textContent).toBe('Oct · peak');
    expect(within(chips[3]).getByTestId('coming-up-day-chip-sub').textContent).toBe('Oct');
    expect(chips[0].textContent.trim()).toBe('Wed 30');
    expect(chips[2].textContent.trim()).toBe('Fri 2');
  });

  it('gives a peak chip the word peak alone, and no month word, inside one month', () => {
    renderEntry(RUN);
    const peak = screen.getAllByTestId('coming-up-day-chip')[2];
    expect(within(peak).getByTestId('coming-up-day-chip-sub').textContent).toBe('peak');
  });

  it('sends the coastal handoff with the chip\'s own date, once', () => {
    const { onShowOnMap } = renderEntry(RUN);
    fireEvent.click(chipNamed('Show coastal spots for Fri 9 Oct'));
    expect(onShowOnMap).toHaveBeenCalledTimes(1);
    expect(onShowOnMap).toHaveBeenCalledWith({
      kind: 'further-ahead', filterAction: 'SEASCAPE', darkSky: false,
      label: 'Spring tide run · Fri 9 Oct', date: '2026-10-09',
    });
  });

  it('sends a dark-sky run\'s handoff with darkSky and no type filter, under its own names', () => {
    const { onShowOnMap } = renderEntry({
      ...RUN,
      title: 'Perseid run',
      action: { label: 'Show dark-sky spots →', kind: 'dark-sky-spots', date: '2026-10-11' },
      doorNoun: 'Dark-sky spots',
    });
    expect(screen.getByRole('group', { name: 'Dark-sky spots by day' })).toBeInTheDocument();
    fireEvent.click(chipNamed('Show dark-sky spots for Sat 10 Oct'));
    expect(onShowOnMap).toHaveBeenCalledWith({
      kind: 'further-ahead', filterAction: null, darkSky: true,
      label: 'Perseid run · Sat 10 Oct', date: '2026-10-10',
    });
  });

  it('sends an unfiltered handoff for a plan entry\'s chip, and never goes to the Plan tab', () => {
    const { onShowOnMap, onGoToPlan } = renderEntry({
      ...RUN,
      title: 'Winter solstice',
      action: { label: 'See the plan for 11 Oct →', kind: 'plan', date: '2026-10-11' },
      doorNoun: 'All spots',
    });
    expect(screen.getByRole('group', { name: 'All spots by day' })).toBeInTheDocument();
    expect(screen.queryByText(/See the plan/)).toBeNull();
    fireEvent.click(chipNamed('Show all spots for Sat 10 Oct'));
    expect(onShowOnMap).toHaveBeenCalledTimes(1);
    expect(onShowOnMap).toHaveBeenCalledWith({
      kind: 'further-ahead', filterAction: null, darkSky: false,
      label: 'Winter solstice · Sat 10 Oct', date: '2026-10-10',
    });
    expect(onGoToPlan).not.toHaveBeenCalled();
  });

  it('calls nothing when a dimmed chip is clicked, or the chip group is', () => {
    const { onShowOnMap, onGoToPlan } = renderEntry(RUN);
    fireEvent.click(chipNamed('Mon 12 Oct — no forecast yet'));
    fireEvent.click(screen.getByTestId('coming-up-day-chips'));
    expect(onShowOnMap).not.toHaveBeenCalled();
    expect(onGoToPlan).not.toHaveBeenCalled();
  });

  it('draws a chip row even when a view carries interactive:true beside its chips', () => {
    renderEntry({ ...RUN, interactive: true });
    expect(screen.getByTestId('coming-up-day-chips')).toBeInTheDocument();
    expect(screen.queryByTestId('coming-up-action')).toBeNull();
  });

  it('draws no chip row on an entry that carries no chips, and keeps its single action', () => {
    renderEntry();
    expect(screen.queryByTestId('coming-up-day-chips')).toBeNull();
    expect(screen.getByTestId('coming-up-action')).toBeInTheDocument();
  });

  describe('a one-chip row for a single-day entry (plan §11.26)', () => {
    const ONE = {
      title: 'Orionids',
      action: { label: 'Show dark-sky spots for 21 Oct →', kind: 'dark-sky-spots', date: '2026-10-21' },
      doorNoun: 'Dark-sky spots',
      dayChips: [chip('2026-10-21', 'Wed', '21', { peak: true })],
    };

    it('uses the bare door name as the lead and the group\'s name', () => {
      renderEntry(ONE);
      expect(screen.getByRole('group', { name: 'Dark-sky spots' })).toBeInTheDocument();
      expect(screen.getByTestId('coming-up-day-chips')).not.toHaveTextContent('by day');
    });

    it('draws the dimmed chip disabled with the one dimmed caption', () => {
      renderEntry(ONE);
      expect(chipNamed('Wed 21, peak day, Oct — no forecast yet')).toBeDisabled();
      expect(screen.getByTestId('coming-up-day-chips-note')).toHaveTextContent(/^dimmed · no forecast yet$/);
    });

    it('opens the map on the entry\'s date from a live chip, and draws no caption', () => {
      const { onShowOnMap } = renderEntry({
        ...ONE, dayChips: [chip('2026-10-21', 'Wed', '21', { peak: true, live: true })],
      });
      expect(screen.queryByTestId('coming-up-day-chips-note')).toBeNull();
      fireEvent.click(chipNamed('Show dark-sky spots for Wed 21, peak day, Oct'));
      expect(onShowOnMap).toHaveBeenCalledWith({
        kind: 'further-ahead', filterAction: null, darkSky: true,
        label: 'Orionids · Wed 21 Oct', date: '2026-10-21',
      });
    });

    it('draws no caption for a gone day', () => {
      renderEntry({ ...ONE, dayChips: [chip('2026-10-21', 'Wed', '21', { peak: true, gone: true })] });
      expect(chipNamed('Wed 21, peak day, Oct — gone')).toBeDisabled();
      expect(screen.queryByTestId('coming-up-day-chips-note')).toBeNull();
    });
  });

  describe('the caption', () => {
    it('says "dimmed · no forecast yet" when some future days are dimmed', () => {
      renderEntry(RUN);
      expect(screen.getByTestId('coming-up-day-chips-note')).toHaveTextContent(/^dimmed · no forecast yet$/);
    });

    it('says the same with exactly one live day of six, and when every future day is dimmed', () => {
      renderEntry({ ...RUN, dayChips: RUN_CHIPS.map((c) => ({ ...c, live: c.date === '2026-10-09' })) });
      expect(screen.getByTestId('coming-up-day-chips-note')).toHaveTextContent(/^dimmed · no forecast yet$/);
      cleanup();
      renderEntry({ ...RUN, dayChips: RUN_CHIPS.map((c) => ({ ...c, live: false })) });
      const note = screen.getByTestId('coming-up-day-chips-note');
      expect(note).toHaveTextContent(/^dimmed · no forecast yet$/);
      expect(note).not.toHaveTextContent('three days');
    });

    it('draws no caption when every day is live', () => {
      renderEntry({ ...RUN, dayChips: RUN_CHIPS.map((c) => ({ ...c, live: true })) });
      expect(screen.queryByTestId('coming-up-day-chips-note')).toBeNull();
    });

    it('does not count a gone day: a run whose only dimmed days are gone has no caption', () => {
      renderEntry({
        ...RUN,
        dayChips: RUN_CHIPS.map((c, i) => (i < 2 ? { ...c, gone: true, live: false } : { ...c, live: true })),
      });
      expect(screen.queryByTestId('coming-up-day-chips-note')).toBeNull();
    });

    it('still captions when the last future days are dimmed and the first have gone', () => {
      renderEntry({
        ...RUN,
        dayChips: RUN_CHIPS.map((c, i) => (i < 5 ? { ...c, gone: true, live: false } : c)),
      });
      expect(screen.getByTestId('coming-up-day-chips-note')).toHaveTextContent(/^dimmed · no forecast yet$/);
    });

    it('names a gone day, disabled, and keeps ", peak day" before the dash on a gone peak', () => {
      renderEntry({
        ...RUN,
        dayChips: RUN_CHIPS.map((c) => (c.date === '2026-10-09' || c.peak ? { ...c, gone: true, live: false } : c)),
      });
      expect(chipNamed('Fri 9 Oct — gone')).toBeDisabled();
      expect(chipNamed('Sun 11, peak day, Oct — gone')).toBeDisabled();
    });
  });
});

/**
 * A spring run 8-10 Nov with a near-miss shoulder day each side (7 and 11 Nov), as the server serves it:
 * `shoulder: true` on those two ranges only (tide-source-integrity-plan.md P3). The range figures are not served here,
 * but the shoulder still decides which chips exist and how they are named. These fixtures serve no range
 * figures, so the chips are unranged here (the ranged shoulder is pinned in comingUpRangeBars.test.jsx).
 */
const shoulderEntry = (over = {}) => ({
  id: 'spring-tide:2026-11-08:2026-11-10',
  type: 'spring-tide',
  startDate: '2026-11-08',
  endDate: '2026-11-10',
  kind: 'ALMANAC',
  family: 'coastal',
  title: 'Spring tide run',
  facts: [],
  action: { label: 'Show coastal spots →', kind: 'coastal-spots', date: '2026-11-09' },
  dayRanges: [
    { date: '2026-11-07', peak: false, shoulder: true },
    { date: '2026-11-08', peak: false },
    { date: '2026-11-09', peak: true },
    { date: '2026-11-10', peak: false },
    { date: '2026-11-11', peak: false, shoulder: true },
  ],
  ...over,
});

describe('shoulder days beside a tide run', () => {
  const NOV = '2026-11-01';
  const drawShoulder = (entry, today = NOV, dates = null, onShowOnMap = vi.fn()) => render(
    <WindowComingUpEntry
      entry={buildEntryView(entry, today, null, dates)}
      onGoToPlan={vi.fn()}
      onShowOnMap={onShowOnMap}
      open
    />,
  );
  const chips = () => screen.getAllByTestId('coming-up-day-chip');

  it('draws the shoulders as chips of their own, flagged data-shoulder, and the run days unflagged', () => {
    drawShoulder(shoulderEntry());
    expect(chips().map((c) => c.dataset.date)).toEqual([
      '2026-11-07', '2026-11-08', '2026-11-09', '2026-11-10', '2026-11-11',
    ]);
    expect(chips().map((c) => c.getAttribute('data-shoulder'))).toEqual(['true', null, null, null, 'true']);
    expect(chips().map((c) => c.getAttribute('data-peak'))).toEqual(['false', 'false', 'true', 'false', 'false']);
  });

  it('names a shoulder by what it is, with no range or percentile', () => {
    drawShoulder(shoulderEntry());
    expect(screen.getByRole('button', {
      name: 'Show coastal spots for Sat 7 Nov, just short of spring size',
    })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show coastal spots for Sun 8 Nov' })).toBeInTheDocument();
    chips().forEach((c) => expect(c.getAttribute('aria-label')).not.toMatch(/metre|percent/));
  });

  it('says what the outline means in the caption, only while a shoulder is shown', () => {
    drawShoulder(shoulderEntry());
    expect(screen.getByTestId('coming-up-day-chips-note').textContent).toBe('outlined · just short of spring');
    cleanup();
    // The shoulder before today is dropped, the one after stays, so the caption stays.
    drawShoulder(shoulderEntry(), '2026-11-08');
    expect(screen.getByTestId('coming-up-day-chips-note')).toBeInTheDocument();
    cleanup();
    drawShoulder(shoulderEntry({ dayRanges: shoulderEntry().dayRanges.map((r) => ({ ...r, shoulder: undefined })) }));
    expect(screen.queryByTestId('coming-up-day-chips-note')).toBeNull();
  });

  it('joins the outline caption to the dimmed one when a day is also dimmed', () => {
    drawShoulder(shoulderEntry(), NOV, ['2026-11-08', '2026-11-09', '2026-11-10', '2026-11-11']);
    expect(screen.getByTestId('coming-up-day-chips-note').textContent)
      .toBe('dimmed · no forecast yet — outlined · just short of spring');
  });

  it('keeps a dimmed shoulder dimmed in its own way: live false still applies', () => {
    drawShoulder(shoulderEntry(), NOV, ['2026-11-08', '2026-11-09', '2026-11-10']);
    expect(chips()[0]).toHaveAttribute('data-live', 'false');
    expect(chips()[0]).toHaveAttribute('data-shoulder', 'true');
    expect(screen.getByRole('button', {
      name: 'Sat 7 Nov, just short of spring size — no forecast yet',
    })).toBeDisabled();
  });

  it('keeps the full-moon mark and its colour family on a merged supermoon shoulder chip', () => {
    drawShoulder(shoulderEntry({
      title: 'Spring tide run, on a supermoon',
      dayMarks: [
        { date: '2026-11-07', label: 'full moon', family: 'sun-moon' },
        { date: '2026-11-09', label: 'peak', family: 'coastal' },
      ],
    }));
    const mark = chips()[0].querySelector('.wf-cu-day-mark');
    expect(mark.textContent).toBe('full moon');
    expect(mark).toHaveAttribute('data-family', 'sun-moon');
    expect(screen.getByRole('button', {
      name: 'Show coastal spots for Sat 7, full moon, Nov, just short of spring size',
    })).toBeInTheDocument();
  });

  it('names the shoulder in the map crumb', () => {
    const onShowOnMap = vi.fn();
    drawShoulder(shoulderEntry({
      title: 'Spring tide run, on a supermoon',
      startDate: '2026-11-07',
      dayMarks: [
        { date: '2026-11-07', label: 'full moon', family: 'sun-moon' },
        { date: '2026-11-09', label: 'peak', family: 'coastal' },
      ],
    }), NOV, null, onShowOnMap);
    expect(screen.getByTestId('coming-up-day-chips-note').textContent).toBe('outlined · just short of spring');
    fireEvent.click(chips()[0]);
    expect(onShowOnMap).toHaveBeenCalledWith(expect.objectContaining({
      date: '2026-11-07', label: 'Spring tide run, on a supermoon · Sat 7 Nov · just short of spring',
    }));
  });
});

describe('WindowComingUpEntry — a Met Office warning row', () => {
  const POLLED = polledWarning({
    warningId: 'w-yellow-wind',
    headline: 'Strong winds across the north',
    whatToExpect: ['Large waves are likely'],
    whatShouldIDo: 'Avoid exposed coasts.',
  });
  const warningView = (over = {}) => view({
    id: 'weather-warning:w-yellow-wind',
    type: 'weather-warning',
    family: 'warning',
    title: 'Yellow warning of wind',
    detail: 'Strong winds',
    warning: { ...POLLED, upgradedFrom: 'YELLOW', level: 'AMBER', updated: true },
    action: { label: 'See the plan for 15 Aug →', kind: 'plan', date: '2026-08-15' },
    ...over,
  });
  const mountWarning = (props = {}, over = {}) => {
    const onGoToPlan = vi.fn();
    const result = render(
      <WindowComingUpEntry
        entry={warningView(over)}
        onGoToPlan={onGoToPlan}
        onShowOnMap={vi.fn()}
        {...props}
      />,
    );
    return { ...result, onGoToPlan };
  };

  it('draws the chip, the raise note and the Met Office attribution while closed, and nothing of the full text', () => {
    mountWarning();
    expect(screen.getByTestId('warning-chip')).toBeInTheDocument();
    expect(screen.getByTestId('coming-up-warning-raised')).toHaveTextContent('Raised from Yellow');
    expect(screen.getByTestId('warning-attribution')).toBeInTheDocument();
    expect(screen.getByTestId('warning-source-link')).toHaveAttribute('href', expect.stringContaining('metoffice.gov.uk'));
    expect(screen.queryByTestId('window-warning-headline')).toBeNull();
    expect(screen.queryByTestId('coming-up-warning-plan-door')).toBeNull();
    expect(screen.getByTestId('coming-up-warning-panel')).toHaveAttribute('hidden');
    expect(screen.getByTestId('coming-up-warning-panel')).toBeEmptyDOMElement();
  });

  it('lets the warning own the panel the row controls, and draws no entry panel beside it', () => {
    mountWarning({ open: true });
    const panel = screen.getByTestId('coming-up-warning-panel');
    expect(rowOf()).toHaveAttribute('aria-controls', panel.id);
    expect(panel.id).toBe(entryPanelId('weather-warning:w-yellow-wind'));
    expect(screen.queryByTestId('coming-up-panel')).toBeNull();
    expect(screen.queryByTestId('coming-up-watch')).toBeNull();
    expect(screen.queryByTestId('coming-up-action')).toBeNull();
    expect(screen.queryByTestId('coming-up-day-chips')).toBeNull();
  });

  it('adds the full text and the plan door when open, and the door goes to the plan', () => {
    const { onGoToPlan } = mountWarning({ open: true });
    expect(screen.getByTestId('window-warning-headline')).toHaveTextContent('Strong winds across the north');
    expect(screen.getByTestId('window-warning-advice')).toHaveTextContent('Avoid exposed coasts.');
    expect(screen.getByTestId('window-warning-advice-link')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('coming-up-warning-plan-door'));
    expect(onGoToPlan).toHaveBeenCalledWith('2026-08-15');
    expect(screen.getAllByTestId('warning-chip')).toHaveLength(1);
  });

  it('keeps the row button the entry\'s one control: a warning press toggles through it', () => {
    const onToggleOpen = vi.fn();
    mountWarning({ onToggleOpen });
    fireEvent.click(rowOf());
    expect(onToggleOpen).toHaveBeenCalledTimes(1);
  });
});

describe('WindowComingUpEntry — the sub-regions door (S5b-2)', () => {
  const LINE = 'None of your sub-regions are on the coast. These days open the map with coastal spots shown outside your sub-regions.';
  const DOOR = { subject: 'coastal', count: 2, zeroPicks: false };

  const mountDoor = (props, over) => render(
    <SubRegionStatusProvider enabled={false} onOpen={vi.fn()}>
      <WindowComingUpEntry
        entry={view(over)}
        onGoToPlan={vi.fn()}
        onShowOnMap={vi.fn()}
        {...props}
      />
    </SubRegionStatusProvider>,
  );

  it('draws the line in the open panel, and the door outside it carrying no note of its own', () => {
    mountDoor({ open: true, outsideLine: LINE, outsideDoor: DOOR });
    const line = screen.getByTestId('coming-up-outside-line');
    expect(line).toHaveTextContent(LINE);
    expect(panelOf().contains(line)).toBe(true);
    const door = screen.getByTestId('coming-up-subregion-door');
    expect(panelOf().contains(door)).toBe(false);
    expect(screen.queryByTestId('coming-up-subregion-note')).toBeNull();
  });

  it('keeps the door on a closed row, and carries the line in its own note so it is still explained', () => {
    mountDoor({ open: false, outsideLine: LINE, outsideDoor: DOOR });
    expect(screen.queryByTestId('coming-up-outside-line')).toBeNull();
    expect(panelOf()).toBeEmptyDOMElement();
    const door = screen.getByTestId('coming-up-subregion-door');
    expect(within(door).getByTestId('coming-up-subregion-note')).toHaveTextContent(LINE);
    expect(rowOf().contains(door)).toBe(false);
  });

  it('draws neither a line nor a door when none is given', () => {
    mountDoor({ open: true });
    expect(screen.queryByTestId('coming-up-outside-line')).toBeNull();
    expect(screen.queryByTestId('coming-up-subregion-door')).toBeNull();
  });
});

describe('WindowComingUpEntry — Watch this date lives only in the open panel', () => {
  const mountWatch = (props) => render(withFavourites(
    <WindowComingUpEntry
      entry={view({
        id: 'king-tide:2026-12-03:2026-12-07', type: 'king-tide', title: 'King tide', startDate: '2026-12-03',
      })}
      onGoToPlan={vi.fn()}
      onShowOnMap={vi.fn()}
      {...props}
    />,
  ));

  it('is the last thing in an open panel', () => {
    mountWatch({ open: true });
    const watch = screen.getByTestId('coming-up-watch');
    expect(panelOf().lastElementChild).toBe(watch);
    expect(rowOf().contains(watch)).toBe(false);
  });

  it('is not drawn on a closed row', () => {
    mountWatch({ open: false });
    expect(screen.queryByTestId('coming-up-watch')).toBeNull();
  });
});
