import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import SchedulerView from '../components/SchedulerView.jsx';
import { setRewind } from '../utils/rewind.js';
import { NIGHTLY, job, jobDetail, lastFire, pollingJob, summaryFor, tideJob } from './schedulerFixtures.js';
import { dayData, dayJob } from './schedulerDayFixtures.js';
import {
  deferred, elapse, goToHash, resetVisibility, setVisibility, settle,
} from './schedulerPinsHarness.js';

vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn() }));
vi.mock('../api/schedulerApi', async () => (await import('./schedulerPinsHarness.js')).schedulerApiMock());
vi.mock('../api/modelsApi', () => ({ getAvailableModels: vi.fn() }));
vi.mock('../api/skyRatingEvalApi', () => ({ getSkyRatingEvalSchedule: vi.fn(), setSkyRatingEvalScheduled: vi.fn() }));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));

import {
  fetchJobDetail, fetchSchedulerDay, fetchSchedulerJobs, fetchSchedulerSummary, fetchSolarPreview, pauseJob,
  updateJobSchedule,
} from '../api/schedulerApi';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';

// The Scheduler view's own behaviour, pinned before its data and filters moved into hooks: what speaks when the
// address, the first load and the filters disagree; which answer wins; and what it asks for, in what order.

const BARE_ALL = '#manage/scheduler?view=all';
const BARE_DAY = '#manage/scheduler?view=day';
const NIGHT = job({ lastFire: lastFire({ status: 'FAILED' }) });
const TIDE = tideJob({ status: 'PAUSED' });
const POLL = pollingJob({ catalogue: { usesClaude: true, what: 'Polls the sky' } });
const JOBS = [NIGHT, TIDE, POLL];

/** Every request as it goes out, in order. */
let log = [];

function answer(jobs = JOBS) {
  const note = (name, value) => vi.fn(async () => { log.push(name); return value; });
  fetchSchedulerDay.mockImplementation(note('day', dayData({ jobs: [dayJob()] })));
  fetchSchedulerJobs.mockImplementation(note('jobs', jobs));
  fetchSchedulerSummary.mockImplementation(note('summary', summaryFor(jobs)));
  fetchSolarPreview.mockImplementation(note('preview', { jobs: [] }));
}

async function mount(hash, options = {}) {
  window.history.replaceState(null, '', hash);
  const view = render(<SchedulerView />, options);
  await settle();
  return view;
}

const byId = (id) => screen.queryByTestId(id);
const toast = () => byId('sub-region-toast')?.textContent ?? null;
const rows = () => screen.queryAllByTestId(/^scheduler-row-/).map((row) => row.dataset.testid.slice('scheduler-row-'.length));
const press = async (id) => { fireEvent.click(screen.getByTestId(id)); await settle(); };
const type = async (value) => { fireEvent.change(screen.getByTestId('scheduler-search'), { target: { value } }); await settle(); };
const panel = () => byId('scheduler-split-panel');

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-03T12:00:00Z'));
  log = [];
  window.localStorage.clear();
  window.scrollTo = vi.fn();
  setRewind(null);
  useIsMobile.mockReturnValue(false);
  useIsSplitLayout.mockReturnValue(true);
  fetchJobDetail.mockResolvedValue(jobDetail());
  answer();
});

afterEach(() => {
  cleanup();
  setRewind(null);
  resetVisibility();
  vi.useRealTimers();
});

describe('which of the failures speaks', () => {
  it.each([BARE_ALL, BARE_DAY])('a key naming no job leaves the bare address quietly (%s)', async (bare) => {
    const entries = window.history.length;
    await mount(bare.replace('scheduler?', 'scheduler/nothing?'));
    expect(window.location.hash).toBe(bare);
    expect(window.history.length).toBe(entries);
    expect(toast()).toBeNull();
    expect(byId('scheduler-error')).toBeNull();
    expect(panel()).toBeNull();
  });

  it.each([
    ['a failed first load alone says so in the banner only', BARE_DAY, BARE_DAY, null],
    ['with a job asked for on the Day tab it also says so, once, and cleans the address', '#manage/scheduler/' + NIGHTLY + '?view=day', BARE_DAY, "Couldn't load job details."],
    ['a key naming no job is treated the same', '#manage/scheduler/nothing?view=day', BARE_DAY, "Couldn't load job details."],
    ['on All jobs the address keeps the key and nothing is said', '#manage/scheduler/nothing?view=all', '#manage/scheduler/nothing?view=all', null],
  ])('%s', async (_name, from, to, said) => {
    fetchSchedulerJobs.mockRejectedValue(new Error('down'));
    await mount(from);
    expect(byId('scheduler-error')).toHaveTextContent('Failed to load scheduler jobs');
    expect(window.location.hash).toBe(to);
    expect(toast()).toBe(said);
  });

  it('says it when the reader turns to the Day tab with a key still waiting, and not again after it is shown', async () => {
    fetchSchedulerJobs.mockRejectedValue(new Error('down'));
    await mount('#manage/scheduler/nothing?view=all');
    await press('scheduler-tab-day');
    expect(toast()).toBe("Couldn't load job details.");
    expect(window.location.hash).toBe(BARE_DAY);
  });

  it('offers no chips or search on a failed or loading list, so nothing can be filtered out then', async () => {
    fetchSchedulerJobs.mockRejectedValue(new Error('down'));
    await mount('#manage/scheduler/nothing?view=all');
    expect(byId('scheduler-search')).toBeNull();
    expect(byId('scheduler-chip-all')).toBeNull();
    cleanup();
    fetchSchedulerJobs.mockReturnValue(deferred().promise);
    await mount('#manage/scheduler/nothing?view=all');
    expect(byId('scheduler-search')).toBeNull();
  });

  it('a reload that drops the open job as a search hides it leaves no extra history entry', async () => {
    await mount(BARE_ALL);
    await press(`scheduler-row-${NIGHTLY}`);
    const entries = window.history.length;
    const pending = deferred();
    fetchSchedulerJobs.mockReturnValueOnce(pending.promise);
    await elapse(30_000);
    await act(async () => {
      pending.resolve([TIDE, POLL]);
      await vi.advanceTimersByTimeAsync(0);
      fireEvent.change(screen.getByTestId('scheduler-search'), { target: { value: 'tide' } });
    });
    await settle();
    expect(panel()).toBeNull();
    expect(window.location.hash).toBe(BARE_ALL);
    expect(window.history.length).toBe(entries);
  });

  it('a row pressed after a failed load is answered each time and never opens', async () => {
    fetchSchedulerJobs.mockRejectedValue(new Error('down'));
    await mount(BARE_DAY);
    await press(`scheduler-row-${NIGHTLY}`);
    expect(toast()).toBe("Couldn't load job details.");
    expect(window.location.hash).toBe(BARE_DAY);
    await elapse(4_000);
    await press(`scheduler-row-${NIGHTLY}`);
    await elapse(4_000);
    expect(toast()).toBe("Couldn't load job details.");
    await elapse(1_000);
    expect(toast()).toBeNull();
  });

  it('a row pressed after a failed load adds no history entry', async () => {
    fetchSchedulerJobs.mockRejectedValue(new Error('down'));
    await mount(BARE_DAY);
    const entries = window.history.length;
    await press(`scheduler-row-${NIGHTLY}`);
    expect(window.history.length).toBe(entries);
  });

  it('keeps a key the address is moved to after a failed load on All jobs', async () => {
    fetchSchedulerJobs.mockRejectedValue(new Error('down'));
    await mount(BARE_ALL);
    goToHash('#manage/scheduler/nothing?view=all');
    await settle();
    expect(window.location.hash).toBe('#manage/scheduler/nothing?view=all');
  });

  it('a later read that fails keeps the rows, shows the banner and lets a row open', async () => {
    await mount(BARE_DAY);
    fetchSchedulerJobs.mockRejectedValue(new Error('down'));
    await elapse(30_000);
    expect(byId('scheduler-error')).not.toBeNull();
    await press(`scheduler-row-${NIGHTLY}`);
    expect(toast()).toBeNull();
    expect(window.location.hash).toBe(`#manage/scheduler/${NIGHTLY}?view=day`);
    expect(panel()).not.toBeNull();
  });

  it('a later good read clears the banner and opens a key that was kept', async () => {
    fetchSchedulerJobs.mockRejectedValueOnce(new Error('down'));
    await mount(`#manage/scheduler/${NIGHTLY}?view=all`);
    expect(byId('scheduler-error')).not.toBeNull();
    await elapse(30_000);
    expect(byId('scheduler-error')).toBeNull();
    expect(panel()).not.toBeNull();
    expect(rows()).toHaveLength(3);
  });

  it('a filtered-out open job closes its panel by a new entry, and a match stays open', async () => {
    await mount(BARE_ALL);
    await press(`scheduler-row-${NIGHTLY}`);
    await type('night');
    expect(panel()).not.toBeNull();
    const entries = window.history.length;
    await type('tide');
    expect(panel()).toBeNull();
    expect(window.location.hash).toBe(BARE_ALL);
    expect(window.history.length).toBe(entries + 1);
  });
});

describe('the filters', () => {
  it.each([
    [[], '', ['near_term_batch_evaluation', 'tide_refresh', 'aurora_polling']],
    [['cron'], '', ['near_term_batch_evaluation', 'tide_refresh']],
    [['fixed-delay'], '', ['aurora_polling']],
    [['paused'], '', ['tide_refresh']],
    [['claude'], '', ['aurora_polling']],
    [['failed'], '', ['near_term_batch_evaluation']],
    [['cron', 'paused'], '', ['tide_refresh']],
    [['cron', 'failed'], 'night', ['near_term_batch_evaluation']],
    [['cron', 'claude'], '', []],
    [[], 'aurora', ['aurora_polling']],
    [['cron', 'cron'], '', ['near_term_batch_evaluation', 'tide_refresh', 'aurora_polling']],
    [['claude', 'claude'], '', ['near_term_batch_evaluation', 'tide_refresh', 'aurora_polling']],
  ])('chips %j with search "%s" show %j', async (chips, search, expected) => {
    await mount(BARE_ALL);
    for (const chip of chips) await press(`scheduler-chip-${chip}`);
    if (search) await type(search);
    expect(rows().sort()).toEqual([...expected].sort());
  });

  it('All clears the chips but not the search, and clearing the search restores the rest', async () => {
    await mount(BARE_ALL);
    await press('scheduler-chip-claude');
    await press('scheduler-chip-cron');
    await type('tide');
    await press('scheduler-chip-all');
    expect(rows()).toEqual(['tide_refresh']);
    await press('scheduler-search-clear');
    expect(rows()).toHaveLength(3);
  });

  it.each(['paused', 'claude', 'failed', 'fixed-delay'])('the %s chip closes the open job it hides', async (chip) => {
    await mount(BARE_ALL);
    await press(chip === 'failed' ? 'scheduler-row-tide_refresh' : `scheduler-row-${NIGHTLY}`);
    await press(`scheduler-chip-${chip}`);
    expect(panel()).toBeNull();
  });

  it('keeps the filters over a tab change', async () => {
    await mount(BARE_ALL);
    await press('scheduler-chip-paused');
    await type('tide');
    await press('scheduler-tab-day');
    await press('scheduler-tab-all');
    expect(screen.getByTestId('scheduler-search')).toHaveValue('tide');
    expect(rows()).toEqual(['tide_refresh']);
  });
});

describe('what it asks, and in what order', () => {
  it('asks day, jobs, summary, preview on the Day tab, and jobs, summary, preview on All jobs', async () => {
    await mount(BARE_DAY);
    expect(log).toEqual(['day', 'jobs', 'summary', 'preview']);
    cleanup();
    log = [];
    await mount(BARE_ALL);
    expect(log).toEqual(['jobs', 'summary', 'preview']);
  });

  it('re-reads jobs, summary and the day after a pause, and not the preview', async () => {
    pauseJob.mockResolvedValue({});
    await mount(`#manage/scheduler/${NIGHTLY}?view=day`);
    log = [];
    await press(`pause-btn-${NIGHTLY}`);
    expect(log).toEqual(['jobs', 'summary', 'day']);
    cleanup();
    await mount(`#manage/scheduler/${NIGHTLY}?view=all`);
    log = [];
    await press(`pause-btn-${NIGHTLY}`);
    expect(log).toEqual(['jobs', 'summary']);
  });

  it('polls all three every 30 seconds, skips ticks while its pane is hidden and leaves no timer behind', async () => {
    window.history.replaceState(null, '', BARE_ALL);
    const { unmount, rerender } = render(<div><SchedulerView /></div>);
    await settle();
    log = [];
    await elapse(60_000);
    expect(log).toEqual(['jobs', 'summary', 'preview', 'jobs', 'summary', 'preview']);
    rerender(<div hidden><SchedulerView /></div>);
    log = [];
    await elapse(90_000);
    expect(log).toEqual([]);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reads once on a first load even while the pane is hidden', async () => {
    window.history.replaceState(null, '', BARE_ALL);
    render(<div hidden><SchedulerView /></div>);
    await settle();
    expect(log).toEqual(['jobs', 'summary', 'preview']);
  });

  it('stops while the page is hidden and reads once on the return, keeping one timer', async () => {
    await mount(BARE_ALL);
    log = [];
    setVisibility('hidden');
    await elapse(3 * 3_600_000);
    expect(log).toEqual([]);
    setVisibility('visible');
    await settle();
    expect(log).toEqual(['jobs', 'summary', 'preview']);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('asks again under Rewind just the same', async () => {
    setRewind('2026-10-01T08:00:00');
    await mount(BARE_ALL);
    log = [];
    await elapse(30_000);
    expect(log).toEqual(['jobs', 'summary', 'preview']);
  });

  it('under StrictMode asks twice and keeps one poll', async () => {
    await mount(BARE_ALL, { wrapper: StrictMode });
    expect(log).toEqual(['jobs', 'summary', 'preview', 'jobs', 'summary', 'preview']);
    expect(vi.getTimerCount()).toBe(1);
  });
});

describe('the save toast', () => {
  const HOURLY = tideJob({ cronExpression: '0 20 * * * *' });

  async function saveCron() {
    updateJobSchedule.mockResolvedValue({});
    answer([HOURLY]);
    await mount('#manage/scheduler/tide_refresh?view=all');
    await press('edit-btn-tide_refresh');
    fireEvent.change(screen.getByTestId('edit-input-tide_refresh'), { target: { value: '0 40 * * * *' } });
  }

  it('quotes the next fire from the list as re-read', async () => {
    await saveCron();
    answer([tideJob({ cronExpression: '0 40 * * * *', nextFireTime: '2026-11-04T03:00:00Z' })]);
    await press('save-btn-tide_refresh');
    expect(toast()).toBe('Tide Refresh: Saved. Next fire Tomorrow 03:00.');
  });

  it('says only that it saved when the re-read fails', async () => {
    await saveCron();
    fetchSchedulerJobs.mockRejectedValue(new Error('down'));
    await press('save-btn-tide_refresh');
    expect(toast()).toBe('Tide Refresh: Saved.');
  });
});

describe('answers out of order, and late ones', () => {
  const meta = () => byId('scheduler-meta')?.textContent;

  it('keeps the newest list, summary and preview over an older answer', async () => {
    const old = { jobs: deferred(), summary: deferred(), preview: deferred() };
    fetchSchedulerJobs.mockReturnValueOnce(old.jobs.promise);
    fetchSchedulerSummary.mockReturnValueOnce(old.summary.promise);
    fetchSolarPreview.mockReturnValueOnce(old.preview.promise);
    await mount(`#manage/scheduler/${NIGHTLY}?view=all`);
    await elapse(30_000);
    expect(rows()).toHaveLength(3);
    await act(async () => {
      old.jobs.resolve([POLL]);
      old.summary.resolve(summaryFor([POLL]));
      old.preview.reject(new Error('late'));
    });
    await settle();
    expect(rows()).toHaveLength(3);
    expect(meta()).toContain('3 jobs');
    expect(panel()).not.toBeNull();
    expect(screen.queryByText(/couldn.t load the/i)).toBeNull();
  });

  it('ignores an older failure of the list after a newer answer, and stays loading for the newer one', async () => {
    const older = deferred();
    const newer = deferred();
    fetchSchedulerJobs.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    await mount(BARE_ALL);
    await elapse(30_000);
    await act(async () => { older.reject(new Error('old')); });
    expect(byId('scheduler-error')).toBeNull();
    expect(screen.getByText('Loading scheduler jobs…')).toBeInTheDocument();
    await act(async () => { newer.resolve(JOBS); });
    expect(rows()).toHaveLength(3);
  });

  it('shows the header from the summary alone when the list fails', async () => {
    fetchSchedulerJobs.mockRejectedValue(new Error('down'));
    await mount(BARE_ALL);
    expect(meta()).toContain('3 jobs');
    expect(screen.getByTestId('scheduler-tab-all')).toHaveTextContent('3');
  });

  it('shows no count beside All jobs until the jobs have loaded', async () => {
    const pending = deferred();
    fetchSchedulerJobs.mockReturnValue(pending.promise);
    fetchSchedulerSummary.mockResolvedValue(undefined);
    await mount(BARE_ALL);
    expect(screen.getByTestId('scheduler-tab-all')).toHaveTextContent(/^All jobs$/);
    await act(async () => { pending.resolve(JOBS); });
    expect(screen.getByTestId('scheduler-tab-all')).toHaveTextContent(/^All jobs\s*3$/);
  });

  it('keeps the last summary when a later one fails', async () => {
    fetchSchedulerSummary.mockResolvedValue(summaryFor(JOBS, { total: 9 }));
    await mount(BARE_ALL);
    fetchSchedulerSummary.mockRejectedValue(new Error('down'));
    await elapse(30_000);
    expect(meta()).toContain('9 jobs');
  });

  it('counts the header from the list when the summary is empty', async () => {
    fetchSchedulerSummary.mockResolvedValue(undefined);
    await mount(BARE_ALL);
    expect(meta()).toContain('3 jobs');
    expect(meta()).toContain('1 paused');
    expect(screen.getByTestId('scheduler-tab-all')).toHaveTextContent('3');
  });

  it('does nothing with answers that arrive after it has gone', async () => {
    const pending = deferred();
    fetchSchedulerJobs.mockReturnValue(pending.promise);
    fetchSchedulerSummary.mockReturnValue(pending.promise);
    fetchSolarPreview.mockReturnValue(pending.promise);
    const { unmount } = await mount(BARE_ALL);
    unmount();
    await act(async () => { pending.resolve([]); });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the panel over reloads', () => {
  it('keeps the same panel and title nodes, and focus, across a poll', async () => {
    await mount(`#manage/scheduler/${NIGHTLY}?view=all`);
    const aside = panel();
    const title = aside.querySelector('[data-panel-title]');
    expect(title).toHaveFocus();
    await elapse(60_000);
    expect(panel()).toBe(aside);
    expect(panel().querySelector('[data-panel-title]')).toBe(title);
    expect(title).toHaveFocus();
  });

  it('closes by replacing the entry when a reload removes the open job, and gives focus to the search box', async () => {
    await mount(BARE_ALL);
    await press(`scheduler-row-${NIGHTLY}`);
    const entries = window.history.length;
    answer([TIDE, POLL]);
    await elapse(30_000);
    expect(panel()).toBeNull();
    expect(window.location.hash).toBe(BARE_ALL);
    expect(window.history.length).toBe(entries);
    expect(screen.getByTestId('scheduler-search')).toHaveFocus();
  });

  it.each([
    ['two panes', true, false],
    ['one pane', false, false],
    ['a phone', false, true],
  ])('focuses the title on open and the row on close (%s)', async (_name, split, mobile) => {
    useIsSplitLayout.mockReturnValue(split);
    useIsMobile.mockReturnValue(mobile);
    await mount(BARE_ALL);
    await press(`scheduler-row-${NIGHTLY}`);
    expect(panel().querySelector('[data-panel-title]')).toHaveFocus();
    expect(window.scrollTo).toHaveBeenCalledTimes(mobile ? 1 : 0);
    act(() => { document.activeElement.blur(); });
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    expect(panel()).toBeNull();
    expect(screen.getByTestId(`scheduler-row-${NIGHTLY}`)).toHaveFocus();
  });
});

describe('the tab and the day in the address', () => {
  it('follows Back and Forward between the tabs and the day label, on this tab only', async () => {
    await mount(BARE_DAY);
    goToHash('#manage/scheduler?view=all&date=2026-11-05');
    await settle();
    expect(screen.getByTestId('scheduler-tab-all')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('scheduler-tab-day')).toHaveTextContent('Thu 5 Nov');
    goToHash('#manage/runs?view=day');
    await settle();
    expect(screen.getByTestId('scheduler-tab-all')).toHaveAttribute('aria-selected', 'true');
    goToHash('#manage/scheduler?view=day&date=2026-12-30');
    await settle();
    expect(screen.getByTestId('scheduler-tab-day')).toHaveTextContent('Today');
  });
});
