/**
 * Faults fixed on Operations → Scheduler: a row tooltip cut off on a phone, a refused change nobody was told of once
 * the screen had been left, and lists with no Retry after a failed load.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import SchedulerView from '../components/SchedulerView.jsx';
import DayTooltip from '../components/scheduler/day/DayTooltip.jsx';
import { setRewind } from '../utils/rewind.js';
import { forgetSchedulerRefusals } from '../utils/schedulerRefusals.js';
import { NIGHTLY, job, jobDetail, lastFire, summaryFor, tideJob } from './schedulerFixtures.js';
import { dayData, dayJob } from './schedulerDayFixtures.js';
import { deferred, elapse, settle } from './schedulerPinsHarness.js';

vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn() }));
vi.mock('../api/schedulerApi', async () => (await import('./schedulerPinsHarness.js')).schedulerApiMock());
vi.mock('../api/modelsApi', () => ({ getAvailableModels: vi.fn() }));
vi.mock('../api/skyRatingEvalApi', () => ({ getSkyRatingEvalSchedule: vi.fn(), setSkyRatingEvalScheduled: vi.fn() }));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));

import {
  fetchJobDetail, fetchSchedulerDay, fetchSchedulerJobs, fetchSchedulerSummary, fetchSolarPreview, pauseJob,
  resumeJob, triggerJob,
} from '../api/schedulerApi';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';

const NIGHT = job({ lastFire: lastFire({ status: 'FAILED' }) });
const TIDE = tideJob({ status: 'PAUSED' });
const JOBS = [NIGHT, TIDE];
const BARE_ALL = '#manage/scheduler?view=all';
const BARE_DAY = '#manage/scheduler?view=day';

async function mount(hash = BARE_ALL) {
  window.history.replaceState(null, '', hash);
  render(<SchedulerView />);
  await settle();
}

const byId = (id) => screen.queryByTestId(id);
const toast = () => byId('sub-region-toast')?.textContent ?? '';
const press = async (id) => { fireEvent.click(screen.getByTestId(id)); await settle(); };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-03T12:00:00Z'));
  forgetSchedulerRefusals();
  window.localStorage.clear();
  window.scrollTo = vi.fn();
  setRewind(null);
  useIsMobile.mockReturnValue(false);
  useIsSplitLayout.mockReturnValue(true);
  fetchJobDetail.mockResolvedValue(jobDetail());
  fetchSchedulerDay.mockResolvedValue(dayData({ jobs: [dayJob()] }));
  fetchSchedulerJobs.mockResolvedValue(JOBS);
  fetchSchedulerSummary.mockResolvedValue(summaryFor(JOBS));
  fetchSolarPreview.mockResolvedValue({ jobs: [] });
});

afterEach(() => {
  cleanup();
  setRewind(null);
  vi.useRealTimers();
});

const ACTIONS = [
  ['pause', NIGHTLY, `pause-btn-${NIGHTLY}`, pauseJob, `Couldn't pause ${NIGHT.displayName}.`],
  ['resume', TIDE.jobKey, `resume-btn-${TIDE.jobKey}`, resumeJob, `Couldn't resume ${TIDE.displayName}.`],
  ['run now', NIGHTLY, `trigger-btn-${NIGHTLY}`, triggerJob, `${NIGHT.displayName} is already running.`],
];

describe('a change refused after the Scheduler was left', () => {
  const refuseAway = async (key, button, api) => {
    const out = deferred();
    api.mockReturnValueOnce(out.promise).mockResolvedValue({});
    await mount();
    await press(`scheduler-row-${key}`);
    await press(button);
    cleanup();
    await act(async () => { out.reject({ response: { status: 409 } }); });
  };

  it.each(ACTIONS)('is said on return and kept in the job\'s panel: %s', async (_, key, button, api, words) => {
    await refuseAway(key, button, api);

    await mount();
    expect(toast()).toContain(words.replace(/\.$/, ''));
    await elapse(6_000);
    await press(`scheduler-row-${key}`);
    expect(screen.getByTestId('scheduler-split-panel')).toHaveTextContent(words.replace(/\.$/, ''));
  });

  it('is said once, and gone when the act is tried again', async () => {
    await refuseAway(NIGHTLY, `pause-btn-${NIGHTLY}`, pauseJob);
    await mount();
    cleanup();
    await mount();
    expect(toast()).toBe('');
    await press(`scheduler-row-${NIGHTLY}`);
    await press(`pause-btn-${NIGHTLY}`);
    expect(screen.getByTestId('scheduler-split-panel')).not.toHaveTextContent("Couldn't pause");
  });

  it('is shown on a Scheduler that was already back when it answered', async () => {
    const out = deferred();
    pauseJob.mockReturnValueOnce(out.promise);
    await mount();
    await press(`scheduler-row-${NIGHTLY}`);
    await press(`pause-btn-${NIGHTLY}`);
    cleanup();
    await mount();
    await act(async () => { out.reject(new Error('no')); });
    expect(toast()).toContain("Couldn't pause");
  });
});

describe('a list that could not load', () => {
  it.each([
    ['the jobs on All jobs', BARE_ALL, fetchSchedulerJobs, 'scheduler-error', JOBS],
    ['the jobs on the day picture', BARE_DAY, fetchSchedulerJobs, 'scheduler-error', JOBS],
    ['the day', BARE_DAY, fetchSchedulerDay, 'scheduler-day-error', dayData({ jobs: [dayJob()] })],
  ])('has a Retry that reads %s again and keeps focus on the screen', async (_, hash, api, testId, good) => {
    api.mockRejectedValueOnce(new Error('down'));
    await mount(hash);
    const retry = screen.getByRole('button', { name: 'Retry' });
    expect(byId(testId)).toBeInTheDocument();
    const calls = api.mock.calls.length;
    api.mockResolvedValue(good);
    retry.focus();
    fireEvent.click(retry);
    await settle();

    expect(api.mock.calls.length).toBe(calls + 1);
    expect(byId(testId)).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('scheduler-heading'));
  });
});

describe('the tooltip on a phone', () => {
  const tip = (x) => ({ id: 'row', x, y: 20, content: { name: 'Nightly forecast' } });

  it.each([
    ['has its usual width with room to spare', 8, 600, '200px', '20px'],
    ['narrows to the room before the scroller\'s edge', 100, 280, '164px', '112px'],
    ['stops at 120px and moves left to stay inside', 200, 300, '120px', '176px'],
  ])('%s', (_, x, edge, width, left) => {
    render(<DayTooltip tip={tip(x)} width={700} height={400} compact edge={edge} />);
    const box = screen.getByRole('tooltip');
    expect(box.style.getPropertyValue('--tip-w')).toBe(width);
    expect(box.style.getPropertyValue('--tip-x')).toBe(left);
  });

  it.each([
    ['narrowed, goes above by the height it drew at', 280, '0px'],
    ['at its usual width, keeps below by the estimate', 600, '34px'],
  ])('%s', (_, edge, top) => {
    const tall = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(130);
    try {
      render(<DayTooltip tip={tip(100)} width={700} height={150} compact edge={edge} />);
      expect(screen.getByRole('tooltip').style.getPropertyValue('--tip-y')).toBe(top);
    } finally {
      tall.mockRestore();
    }
  });

  it('is told where the scroller cuts the picture off', async () => {
    useIsMobile.mockReturnValue(true);
    const widthOf = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
    const boxOf = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
      const left = this.dataset?.testid === 'scheduler-day-scroller' ? 0 : 130;
      return { left, right: left + 300, top: 0, bottom: 0, width: 300, height: 0, x: left, y: 0 };
    });
    try {
      await mount(BARE_DAY);
      await act(async () => { screen.getByTestId(`scheduler-row-${NIGHTLY}`).focus(); });
      // The scroller ends 170px into the plot: 170 - 4 - (8 + 12).
      expect(screen.getByRole('tooltip').style.getPropertyValue('--tip-w')).toBe('146px');
    } finally {
      widthOf.mockRestore();
      boxOf.mockRestore();
    }
  });
});
