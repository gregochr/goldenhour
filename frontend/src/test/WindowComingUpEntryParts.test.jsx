import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, within, fireEvent, cleanup } from '@testing-library/react';
import { DayChips, EntryPanel, EntryRow, RowDate } from '../components/WindowComingUpEntryParts.jsx';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

afterEach(cleanup);

const chip = (over = {}) => ({
  date: '2026-11-08',
  dow: 'Sun',
  day: '8',
  monthWord: 'Nov',
  dateLabel: 'Sun 8 Nov',
  today: false,
  gone: false,
  peak: false,
  marks: null,
  shoulder: false,
  live: true,
  ...over,
});

const entry = (over = {}) => ({
  id: 'spring-tide:2026-11-08:2026-11-10',
  type: 'spring-tide',
  title: 'Spring tide run',
  doorNoun: 'Coastal spots',
  action: { label: 'Show coastal spots →', kind: 'coastal-spots', date: '2026-11-08' },
  rail: { text: '8 Nov', from: null, to: null, isRange: false, countdown: null },
  facts: [],
  coincidence: null,
  metric: null,
  superlative: null,
  isNew: false,
  inNext4Days: false,
  interactive: true,
  dayChips: [chip()],
  ...over,
});

describe('DayChips', () => {
  it('opens the map with the picked live day and no filter for a plan entry', () => {
    const onShowOnMap = vi.fn();
    render(<DayChips entry={entry({ doorNoun: 'Spots', action: { label: 'x', kind: 'plan' } })} onShowOnMap={onShowOnMap} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show spots for Sun 8 Nov' }));
    expect(onShowOnMap).toHaveBeenCalledTimes(1);
    expect(onShowOnMap).toHaveBeenCalledWith({
      kind: 'further-ahead', filterAction: null, darkSky: false, label: 'Spring tide run · Sun 8 Nov', date: '2026-11-08',
    });
  });

  it('gives a day with no forecast yet a disabled button that opens nothing', () => {
    const onShowOnMap = vi.fn();
    render(<DayChips entry={entry({ dayChips: [chip({ live: false })] })} onShowOnMap={onShowOnMap} />);
    const dimmed = screen.getByRole('button', { name: 'Sun 8 Nov — no forecast yet' });
    expect(dimmed.disabled).toBe(true);
    fireEvent.click(dimmed);
    expect(onShowOnMap).not.toHaveBeenCalled();
  });

  it('names the group by the lead word, the bare door name for a one-day entry', () => {
    render(<DayChips entry={entry()} onShowOnMap={vi.fn()} />);
    expect(screen.getByRole('group', { name: 'Coastal spots' })).toBeInTheDocument();
  });

  it('names the group "by day" for a longer entry and draws the dimmed caption', () => {
    render(
      <DayChips
        entry={entry({ dayChips: [chip(), chip({ date: '2026-11-09', dateLabel: 'Mon 9 Nov', live: false })] })}
        onShowOnMap={vi.fn()}
      />,
    );
    expect(screen.getByRole('group', { name: 'Coastal spots by day' })).toBeInTheDocument();
    expect(screen.getByTestId('coming-up-day-chips-note').textContent).toBe('dimmed · no forecast yet');
  });

  it('draws a merged chip\'s month and each served mark in its own family', () => {
    const marks = [{ label: 'full moon', family: 'lunar' }, { label: 'peak', family: 'lunar' }];
    render(<DayChips entry={entry({ dayChips: [chip({ marks })] })} onShowOnMap={vi.fn()} />);
    const sub = screen.getByTestId('coming-up-day-chip-sub');
    expect(sub.textContent).toBe('Nov full moon peak');
    expect(within(sub).getByText('peak').getAttribute('data-family')).toBe('lunar');
  });

  it('marks the row data-marked as soon as any one chip carries marks', () => {
    render(
      <DayChips
        entry={entry({ dayChips: [chip({ marks: null }), chip({ date: '2026-11-09', marks: [] })] })}
        onShowOnMap={vi.fn()}
      />,
    );
    expect(screen.getByTestId('coming-up-day-chips').getAttribute('data-marked')).toBe('true');
  });

  it('leaves data-marked off when no chip carries marks', () => {
    render(<DayChips entry={entry()} onShowOnMap={vi.fn()} />);
    expect(screen.getByTestId('coming-up-day-chips').getAttribute('data-marked')).toBeNull();
  });

  it('draws an unmerged chip\'s third line as month and peak', () => {
    render(<DayChips entry={entry({ dayChips: [chip({ peak: true })] })} onShowOnMap={vi.fn()} />);
    expect(screen.getByTestId('coming-up-day-chip-sub').textContent).toBe('Nov · peak');
  });

  it('draws no third line for an unmerged chip with no month word and no peak', () => {
    render(<DayChips entry={entry({ dayChips: [chip({ monthWord: null })] })} onShowOnMap={vi.fn()} />);
    expect(screen.queryByTestId('coming-up-day-chip-sub')).toBeNull();
  });
});

describe('RowDate', () => {
  it('draws a single date as plain text', () => {
    render(<RowDate rail={{ text: '16 Aug', isRange: false }} />);
    expect(screen.getByTestId('coming-up-date').textContent).toBe('16 Aug');
  });

  it('draws a range with a hidden dash and a spoken "to"', () => {
    render(<RowDate rail={{ text: '16–18 Aug', from: '16', to: '18 Aug', isRange: true }} />);
    expect(screen.getByTestId('coming-up-date').textContent).toBe('16– to 18 Aug');
  });
});

describe('EntryRow', () => {
  const row = (over = {}, props = {}) => render(
    <EntryRow
      entry={entry(over)}
      panelId="p-panel"
      open={false}
      watched={false}
      onToggleOpen={vi.fn()}
      {...props}
    />,
  );

  it('controls its panel and reports its expanded state', () => {
    row({}, { open: true });
    const button = screen.getByRole('button');
    expect(button.getAttribute('aria-controls')).toBe('p-panel');
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });

  it('calls the toggle on press', () => {
    const onToggleOpen = vi.fn();
    row({}, { onToggleOpen });
    fireEvent.click(screen.getByRole('button'));
    expect(onToggleOpen).toHaveBeenCalledTimes(1);
  });

  it('says "watching," before the title of a watched entry', () => {
    row({}, { watched: true });
    expect(screen.getByTestId('coming-up-main').textContent).toBe('watching, Spring tide run');
  });

  it('draws every tag in order with a leading space each', () => {
    row({
      isNew: true, inNext4Days: true, superlative: 'Biggest of the year', lightRowsWithheld: true, metric: '4.6 m',
    });
    expect(screen.getByTestId('coming-up-tags').textContent).toBe(' New In next 4 days Biggest of the year Pro');
    expect(screen.getByTestId('coming-up-metric').textContent).toBe('4.6 m');
  });

  it('draws no tags and no metric on a plain entry', () => {
    row();
    expect(screen.getByTestId('coming-up-tags').textContent).toBe('');
    expect(screen.queryByTestId('coming-up-metric')).toBeNull();
  });
});

describe('EntryPanel door', () => {
  const panel = (over = {}, props = {}) => render(
    <EntryPanel
      entry={entry({ dayChips: null, ...over })}
      lead={null}
      delta={null}
      isTideRun={false}
      onGoToPlan={vi.fn()}
      onShowOnMap={vi.fn()}
      outsideLine={null}
      {...props}
    />,
  );

  it('sends a plan action to This week with the served date', () => {
    const onGoToPlan = vi.fn();
    panel({ action: { label: 'Open the day →', kind: 'plan', date: '2026-11-08' } }, { onGoToPlan });
    fireEvent.click(screen.getByRole('button', { name: 'Open the day →' }));
    expect(onGoToPlan).toHaveBeenCalledWith('2026-11-08');
  });

  it('sends a coastal action to the map with the seascape filter', () => {
    const onShowOnMap = vi.fn();
    panel({}, { onShowOnMap });
    fireEvent.click(screen.getByRole('button', { name: 'Show coastal spots →' }));
    expect(onShowOnMap).toHaveBeenCalledWith({
      kind: 'further-ahead', filterAction: 'SEASCAPE', label: 'Spring tide run', date: '2026-11-08',
    });
  });

  it('does nothing for an action kind it does not know', () => {
    const onShowOnMap = vi.fn();
    const onGoToPlan = vi.fn();
    panel({ action: { label: 'Odd →', kind: 'other', date: '2026-11-08' } }, { onShowOnMap, onGoToPlan });
    fireEvent.click(screen.getByRole('button', { name: 'Odd →' }));
    expect(onShowOnMap).not.toHaveBeenCalled();
    expect(onGoToPlan).not.toHaveBeenCalled();
  });

  it('draws a withheld action as a note, not a button', () => {
    panel({ actionWithheld: true, actionNote: 'Pro only' });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('coming-up-action').getAttribute('data-withheld')).toBe('true');
    expect(screen.getByTestId('coming-up-action').textContent).toBe('Pro only');
  });

  it('draws a non-interactive action as a plain label', () => {
    panel({ interactive: false });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('coming-up-action').textContent).toBe('Show coastal spots →');
  });

  it('draws the outside line when one is served', () => {
    panel({ interactive: false }, { outsideLine: 'Outside your picks' });
    expect(screen.getByTestId('coming-up-outside-line').textContent).toBe('Outside your picks');
  });
});

describe('EntryPanel facts and coincidence', () => {
  const panel = (over = {}, props = {}) => render(
    <EntryPanel
      entry={entry({ dayChips: null, interactive: false, ...over })}
      lead="One sentence."
      delta={null}
      isTideRun={false}
      onGoToPlan={vi.fn()}
      onShowOnMap={vi.fn()}
      outsideLine={null}
      {...props}
    />,
  );

  it('lists the delta and every fact one per line with no separator, each segment in its tone', () => {
    panel({
      facts: [
        { segments: [{ text: 'range', tone: 'base' }, { text: '4.6 m', tone: 'strong' }] },
        { segments: [{ text: 'HW 05:44', tone: 'accent' }] },
      ],
    }, { delta: '+1.9 m vs avg' });
    const lines = [...screen.getByTestId('coming-up-facts').querySelectorAll('ul > li')].map((li) => li.textContent);
    expect(lines).toEqual(['+1.9 m vs avg', 'range 4.6 m', 'HW 05:44']);
    expect(screen.getByText('4.6 m').getAttribute('data-tone')).toBe('strong');
  });

  it('draws the locked row from the wire flag alone, with no facts', () => {
    panel({ lightRowsWithheld: true });
    expect(screen.getByTestId('coming-up-tide-light-locked-pill').textContent).toBe('Pro');
  });

  it('draws the tide guide link only on a tide run', () => {
    panel({ facts: [{ segments: [{ text: 'a', tone: 'base' }] }] }, { isTideRun: true });
    expect(screen.getByRole('button', { name: 'How tide entries work' })).toBeInTheDocument();
  });

  it('draws no facts block when there is nothing to show', () => {
    panel();
    expect(screen.queryByTestId('coming-up-facts')).toBeNull();
  });

  it('draws one line per coincidence with its name and facts label', () => {
    panel({
      coincidence: [
        { family: 'lunar', name: 'Supermoon', factsLabel: 'closest of the year' },
        { family: 'coastal', name: 'King tide', factsLabel: '+2.1 m' },
      ],
    });
    const lines = screen.getAllByTestId('coming-up-coincidence-line');
    expect(lines.map((l) => within(l).getByTestId('coming-up-coincidence-facts').textContent))
      .toEqual(['closest of the year', '+2.1 m']);
    expect(within(lines[0]).getByText('Supermoon').textContent).toBe('Supermoon');
    expect(within(lines[1]).getByText('King tide').textContent).toBe('King tide');
    expect(lines[1].getAttribute('data-family')).toBe('coastal');
  });

  it('draws no coincidence block for an empty list', () => {
    panel({ coincidence: [] });
    expect(screen.queryByTestId('coming-up-coincidence')).toBeNull();
  });

  it('draws the countdown, a space and the prose in the lead', () => {
    panel({ rail: { text: '8 Nov', isRange: false, countdown: 'in 7 days' } });
    expect(screen.getByTestId('coming-up-countdown').textContent).toBe('in 7 days');
    expect(screen.getByTestId('coming-up-prose').textContent).toBe('One sentence.');
  });
});
