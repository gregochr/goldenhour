import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  CallsOutSection, ClaudeCostSection, ConnectedJobsSection, LastRunSection, TechnicalSection,
} from '../components/scheduler/JobPanelSections.jsx';
import { catalogue, job, jobDetail, lastFire, lastRunCycle, solarJob, tideJob } from './schedulerFixtures.js';

// The job panel's sections rendered on their own: the words of the typical duration and of the Claude cost, and the
// routes elsewhere.

const lastLine = () => screen.getByTestId('scheduler-panel-last-line');

describe('LastRunSection', () => {
  it('links a job run to the Runs job panel and a cycle to the cycle panel', () => {
    const { rerender } = render(<LastRunSection job={tideJob({ lastRun: { ...lastRunCycle(), kind: 'JOB', id: 7 } })} detail={null} />);
    expect(screen.getByTestId('scheduler-panel-open-run')).toHaveAttribute('href', '#manage/runs/job/7');
    rerender(<LastRunSection job={solarJob({ lastRun: lastRunCycle() })} detail={null} />);
    expect(screen.getByTestId('scheduler-panel-open-run')).toHaveAttribute('href', '#manage/runs/cycle/412');
  });

  it('words a job\'s typical duration by how it was measured, and a cycle\'s always as a cycle', () => {
    const fire = lastFire();
    const { rerender } = render(<LastRunSection job={tideJob({ lastFire: fire })} detail={jobDetail({ typicalDurationBasis: 'fires' })} />);
    expect(lastLine()).toHaveTextContent('typically 1h 30m');
    expect(lastLine()).not.toHaveTextContent('a cycle');
    rerender(<LastRunSection job={tideJob({ lastFire: fire })} detail={jobDetail({ typicalDurationBasis: 'runs' })} />);
    expect(lastLine()).toHaveTextContent('a cycle typically takes');
    rerender(<LastRunSection job={job({ lastFire: fire })} detail={jobDetail({ typicalDurationBasis: 'fires' })} />);
    expect(lastLine()).toHaveTextContent('a cycle typically takes');
    rerender(<LastRunSection job={tideJob({ lastFire: fire })} detail={jobDetail({ typicalDurationSeconds: null })} />);
    expect(lastLine()).not.toHaveTextContent('typically');
  });
});

describe('ClaudeCostSection', () => {
  const show = (props) => (
    <ClaudeCostSection catalogue={catalogue({ usesClaude: true })} detail={jobDetail()} loading={false} error={false} {...props} />
  );
  const cost = (claudeCost30d) => jobDetail({ claudeCost30d });

  it('keeps one paragraph node from loading to the no-runs answer', () => {
    const { rerender } = render(show({ loading: true, detail: null }));
    const node = screen.getByTestId('scheduler-panel-cost-loading');
    rerender(show({ detail: cost({ gbp: 0, runs: 0, complete: true }) }));
    expect(screen.getByTestId('scheduler-panel-cost-no-runs')).toBe(node);
  });

  it('says why there is no figure, or that none is available', () => {
    const { rerender } = render(show({ detail: cost({ gbp: null, reason: 'Still counting.' }) }));
    expect(screen.getByTestId('scheduler-panel-cost-unavailable')).toHaveTextContent('Still counting.');
    rerender(show({ detail: cost({ gbp: null, reason: null }) }));
    expect(screen.getByTestId('scheduler-panel-cost-unavailable')).toHaveTextContent('No cost figure is available for this job.');
    rerender(show({ detail: cost(null) }));
    expect(screen.getByTestId('scheduler-panel-cost-unavailable')).toHaveTextContent('No cost figure is available for this job.');
  });

  it('writes the notes in order and leaves out an unknown include', () => {
    render(show({ detail: cost({ gbp: 3, runs: 2, perRun: null, complete: false, includes: ['batches', 'mystery', 'askReady'], inclManual: true }) }));
    expect(screen.getByTestId('scheduler-panel-cost-figure')).toHaveTextContent('£3.00 over the last 30 days');
    expect(screen.getByTestId('scheduler-panel-cost-figure')).not.toHaveTextContent('a run');
    expect(screen.getByTestId('scheduler-panel-cost-notes')).toHaveTextContent(
      "Some costs are still unknown, so this is a floor. Counts the batches and Ask's ready answers. Includes manual runs.",
    );
  });

  it('draws no notes line with nothing to note, and reads a missing includes as none', () => {
    render(show({ detail: cost({ gbp: 3, runs: 2, perRun: 1.5, complete: true }) }));
    expect(screen.getByTestId('scheduler-panel-cost-figure')).toHaveTextContent('about £1.50 a run');
    expect(screen.queryByTestId('scheduler-panel-cost-notes')).not.toBeInTheDocument();
  });

  it('says a database-only job calls no Claude, and who a poller is counted against', () => {
    const { rerender } = render(<ClaudeCostSection catalogue={{ usesClaude: false }} detail={null} loading={false} error={false} />);
    expect(screen.getByTestId('scheduler-panel-cost-none')).not.toHaveTextContent('batch costs');
    rerender(<ClaudeCostSection catalogue={{ usesClaude: false, collectsResultsFrom: ['x'] }} detail={null} loading={false} error={false} />);
    expect(screen.getByTestId('scheduler-panel-cost-none')).toHaveTextContent('batch costs are counted');
  });
});

describe('ConnectedJobsSection', () => {
  it('draws nothing for a catalogue with no edge lists', () => {
    const { container } = render(<ConnectedJobsSection catalogue={{}} jobs={[]} onSelectJob={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('TechnicalSection and CallsOutSection', () => {
  it('lists the key, then the config and the text only when served', () => {
    const { rerender } = render(<TechnicalSection job={job({ configSource: 'x.enabled' })} />);
    expect(screen.getByTestId('scheduler-technical-config')).toHaveTextContent('x.enabled');
    rerender(<TechnicalSection job={job({ description: null })} />);
    expect(screen.queryByTestId('scheduler-technical-config')).not.toBeInTheDocument();
    expect(screen.queryByTestId('scheduler-technical-description')).not.toBeInTheDocument();
  });

  it('gilds only the Anthropic chip', () => {
    render(<CallsOutSection services={['Anthropic API', 'Open-Meteo']} />);
    const [gold, quiet] = screen.getByTestId('scheduler-panel-services-list').children;
    expect(gold).toHaveClass('text-skyeval-version');
    expect(quiet).toHaveClass('text-ink-2');
  });
});

describe('the values that are zero', () => {
  it('still shows a run that costs nothing to the penny', () => {
    render(
      <ClaudeCostSection
        catalogue={catalogue({ usesClaude: true })} loading={false} error={false}
        detail={jobDetail({ claudeCost30d: { gbp: 0, runs: 3, perRun: 0, complete: true, includes: [], inclManual: false, reason: null } })}
      />,
    );
    expect(screen.getByTestId('scheduler-panel-cost-figure')).toHaveTextContent('about £0.00 a run');
  });

  it('words a typical duration under a second', () => {
    render(<LastRunSection job={tideJob({ lastFire: lastFire() })} detail={jobDetail({ typicalDurationSeconds: 0, typicalDurationBasis: 'fires' })} />);
    expect(screen.getByTestId('scheduler-panel-last-line')).toHaveTextContent('typically 0s');
  });
});
