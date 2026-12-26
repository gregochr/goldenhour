import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import AllJobsTab from '../components/scheduler/AllJobsTab.jsx';
import { job, solarJob, summaryFor, tideJob } from './schedulerFixtures.js';

// The All jobs tab on its own: the search box keeps focus while its text changes, and which chip is lit.

const JOBS = [job(), solarJob({ jobKey: 'solar', displayName: 'Sun job' }), tideJob()];
const NONE = { type: 'all', status: null, claude: false, failed: false };
const tab = (props) => (
  <AllJobsTab
    allJobs={JOBS} jobs={JOBS} summary={summaryFor(JOBS)} loading={false} search="" onSearch={() => {}} filters={NONE}
    onType={() => {}} onStatus={() => {}} onFlag={() => {}} onAll={() => {}} onSelect={() => {}} {...props}
  />
);

describe('AllJobsTab', () => {
  it('keeps the same search box, focused, while typing narrows the list to nothing', () => {
    const view = render(tab({}));
    const box = screen.getByTestId('scheduler-search');
    box.focus();
    view.rerender(tab({ search: 'zzz', jobs: [] }));
    expect(screen.getByTestId('scheduler-search')).toBe(box);
    expect(box).toHaveFocus();
    expect(screen.getByTestId('scheduler-empty')).toHaveTextContent('No jobs match these filters.');
  });

  it('keeps the box and its focus when the load error appears and goes', () => {
    const view = render(tab({}));
    const box = screen.getByTestId('scheduler-search');
    box.focus();
    view.rerender(tab({ error: 'Failed' }));
    view.rerender(tab({}));
    expect(screen.getByTestId('scheduler-search')).toBe(box);
    expect(box).toHaveFocus();
  });

  it('draws no tools while loading or with no jobs at all', () => {
    const view = render(tab({ loading: true }));
    expect(screen.queryByTestId('scheduler-tools')).not.toBeInTheDocument();
    view.rerender(tab({ allJobs: [], jobs: [] }));
    expect(screen.queryByTestId('scheduler-tools')).not.toBeInTheDocument();
  });

  it.each([
    ['nothing', {}, 'true'],
    ['a type', { type: 'CRON' }, 'false'],
    ['a status', { status: 'PAUSED' }, 'false'],
    ['Uses Claude', { claude: true }, 'false'],
    ['Last run failed', { failed: true }, 'false'],
  ])('lights All only when nothing is on (%s)', (_name, on, lit) => {
    render(tab({ filters: { ...NONE, ...on } }));
    expect(screen.getByTestId('scheduler-chip-all')).toHaveAttribute('aria-pressed', lit);
  });

  it('gives each chip its own press', () => {
    const [onType, onStatus, onFlag, onAll, onSearch] = [vi.fn(), vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    render(tab({ onType, onStatus, onFlag, onAll, onSearch }));
    ['all', 'solar-offset', 'cron', 'fixed-delay', 'paused', 'disabled-by-config', 'claude', 'failed'].forEach((id) => {
      fireEvent.click(screen.getByTestId(`scheduler-chip-${id}`));
    });
    fireEvent.change(screen.getByTestId('scheduler-search'), { target: { value: 'tide' } });
    expect(onAll).toHaveBeenCalledTimes(1);
    expect(onType.mock.calls).toEqual([['SOLAR_OFFSET'], ['CRON'], ['FIXED_DELAY']]);
    expect(onStatus.mock.calls).toEqual([['PAUSED'], ['DISABLED_BY_CONFIG']]);
    expect(onFlag.mock.calls).toEqual([['claude'], ['failed']]);
    expect(onSearch).toHaveBeenCalledWith('tide');
  });
});

describe('AllJobsTab: the chips', () => {
  it('counts the failed last runs on their own chip', () => {
    render(tab({ summary: summaryFor(JOBS, { usesClaude: 2, lastFireFailed: 1 }) }));
    expect(screen.getByTestId('scheduler-chip-failed')).toHaveTextContent('Last run failed1');
    expect(screen.getByTestId('scheduler-chip-claude')).toHaveTextContent('Uses Claude2');
  });

  it('presses only the type chip that is chosen', () => {
    render(tab({ filters: { ...NONE, type: 'CRON' } }));
    expect(screen.getByTestId('scheduler-chip-cron')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('scheduler-chip-solar-offset')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('scheduler-chip-fixed-delay')).toHaveAttribute('aria-pressed', 'false');
  });
});
