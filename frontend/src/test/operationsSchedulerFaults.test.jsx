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
import { NIGHTLY, job, jobDetail, lastFire, pollingJob, solarJob, summaryFor, tideJob } from './schedulerFixtures.js';
import { dayData, dayJob } from './schedulerDayFixtures.js';
import { deferred, elapse, settle } from './schedulerPinsHarness.js';

vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn() }));
vi.mock('../api/schedulerApi', async () => (await import('./schedulerPinsHarness.js')).schedulerApiMock());
vi.mock('../api/modelsApi', () => ({ getAvailableModels: vi.fn() }));
vi.mock('../api/skyRatingEvalApi', () => ({ getSkyRatingEvalSchedule: vi.fn(), setSkyRatingEvalScheduled: vi.fn() }));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));

import {
  fetchJobDetail, fetchSchedulerDay, fetchSchedulerJobs, fetchSchedulerSummary, fetchSolarPreview, pauseJob,
  resumeJob, switchScheduleType, triggerJob, updateJobSchedule,
} from '../api/schedulerApi';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';

const NIGHT = job({ lastFire: lastFire({ status: 'FAILED' }) });
const TIDE = tideJob({ status: 'PAUSED', cronExpression: '0 20 * * * *' });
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

describe('which refusal is said, and where', () => {
  const refuse = async (out) => act(async () => { out.reject(new Error('no')); });

  it('is not shown on another job\'s panel, and is said in the toast while that panel is open', async () => {
    const out = deferred();
    pauseJob.mockReturnValueOnce(out.promise);
    await mount();
    await press(`scheduler-row-${NIGHTLY}`);
    await press(`pause-btn-${NIGHTLY}`);
    cleanup();
    await mount();
    await press(`scheduler-row-${TIDE.jobKey}`);

    await refuse(out);

    expect(toast()).toContain("Couldn't pause");
    expect(screen.getByTestId('scheduler-split-panel')).not.toHaveTextContent("Couldn't pause");
  });

  it('is nothing for a try that a newer one has followed', async () => {
    const slow = deferred();
    pauseJob.mockReturnValueOnce(slow.promise).mockResolvedValue({});
    await mount();
    await press(`scheduler-row-${NIGHTLY}`);
    await press(`pause-btn-${NIGHTLY}`);
    cleanup();
    await mount();
    await press(`scheduler-row-${NIGHTLY}`);
    await press(`pause-btn-${NIGHTLY}`);
    cleanup();

    await refuse(slow);
    await mount();

    expect(toast()).toBe('');
  });

  it('is kept for a schedule save that fails after the Scheduler was left', async () => {
    const out = deferred();
    updateJobSchedule.mockReturnValueOnce(out.promise);
    await mount();
    await press(`scheduler-row-${TIDE.jobKey}`);
    await press(`edit-btn-${TIDE.jobKey}`);
    fireEvent.change(screen.getByTestId(`edit-input-${TIDE.jobKey}`), { target: { value: '0 5 * * * *' } });
    await press(`save-btn-${TIDE.jobKey}`);
    cleanup();
    await refuse(out);

    await mount();
    expect(toast()).toContain(TIDE.displayName);
    await press(`scheduler-row-${TIDE.jobKey}`);
    expect(screen.getByTestId(`schedule-failure-${TIDE.jobKey}`)).toBeInTheDocument();
  });

  it('is kept for a schedule switch that fails after the Scheduler was left', async () => {
    const out = deferred();
    switchScheduleType.mockReturnValueOnce(out.promise);
    fetchSchedulerJobs.mockResolvedValue([job({ scheduleType: 'SOLAR_OFFSET', solarEvent: 'SUNRISE', solarOffsetMinutes: -30 })]);
    await mount();
    await press(`scheduler-row-${NIGHTLY}`);
    await press(`switch-btn-${NIGHTLY}`);
    await press('confirm-dialog-confirm');
    cleanup();
    await refuse(out);

    await mount();
    await press(`scheduler-row-${NIGHTLY}`);
    expect(screen.getByTestId(`schedule-failure-${NIGHTLY}`)).toHaveTextContent('Failed to switch');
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
    ['stays at its usual place with room to spare', 8, { edge: 600, span: 600 }, '200px', '20px'],
    ['keeps its width and moves left to end inside the scroller', 100, { edge: 280, span: 260 }, '200px', '76px'],
    ['may move left over the label column', 8, { edge: 95, span: 260 }, '200px', '-109px'],
    ['narrows only where the whole scroller is too small', 8, { edge: 95, span: 180 }, '172px', '-81px'],
  ])('%s', (_, x, clip, width, left) => {
    render(<DayTooltip tip={tip(x)} width={700} height={400} compact clip={clip} />);
    const box = screen.getByRole('tooltip');
    expect(box.style.getPropertyValue('--tip-w')).toBe(width);
    expect(box.style.getPropertyValue('--tip-x')).toBe(left);
  });

  it.each([
    ['on a phone goes above by the height it drew at', true, '0px'],
    ['on a wide screen keeps below by the estimate', false, '34px'],
  ])('%s', (_, compact, top) => {
    const tall = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(130);
    try {
      render(<DayTooltip tip={tip(100)} width={700} height={150} compact={compact} />);
      expect(screen.getByRole('tooltip').style.getPropertyValue('--tip-y')).toBe(top);
    } finally {
      tall.mockRestore();
    }
  });

  it('is told where the scroller cuts the picture off, and how wide it shows', async () => {
    useIsMobile.mockReturnValue(true);
    const widthOf = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(180);
    const boxOf = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
      const left = this.dataset?.testid === 'scheduler-day-scroller' ? 0 : 130;
      return { left, right: left + 180, top: 0, bottom: 0, width: 180, height: 0, x: left, y: 0 };
    });
    try {
      await mount(BARE_DAY);
      await act(async () => { screen.getByTestId(`scheduler-row-${NIGHTLY}`).focus(); });
      const box = screen.getByRole('tooltip');
      // 180 wide less the two margins; the scroller ends 50px into the plot.
      expect(box.style.getPropertyValue('--tip-w')).toBe('172px');
      expect(box.style.getPropertyValue('--tip-x')).toBe('-126px');
    } finally {
      widthOf.mockRestore();
      boxOf.mockRestore();
    }
  });
});

describe('one numbering rule for Scheduler refusals', () => {
  const refuse = async (out, err = new Error('no')) => act(async () => { out.reject(err); });
  const held = (api) => { const out = deferred(); api.mockReturnValueOnce(out.promise); return out; };
  const back = async (key) => { cleanup(); await mount(); await press(`scheduler-row-${key}`); };
  const save = async (value) => {
    await press(`edit-btn-${TIDE.jobKey}`);
    fireEvent.change(screen.getByTestId(`edit-input-${TIDE.jobKey}`), { target: { value } });
    await press(`save-btn-${TIDE.jobKey}`);
  };

  it('keeps a refused Run now through a Pause pressed after it', async () => {
    const run = held(triggerJob);
    pauseJob.mockResolvedValue({});
    await mount();
    await press(`scheduler-row-${NIGHTLY}`);
    await press(`trigger-btn-${NIGHTLY}`);
    await press(`pause-btn-${NIGHTLY}`);
    cleanup();
    await refuse(run);

    await mount();

    expect(toast()).toContain(`Couldn't start ${NIGHT.displayName}.`);
    await press(`scheduler-row-${NIGHTLY}`);
    expect(screen.getByTestId('scheduler-split-panel')).toHaveTextContent(`Couldn't start ${NIGHT.displayName}.`);
  });

  it('says refusals of a job whose panel is not the open one, adding the second to the first', async () => {
    const [first, second] = [held(pauseJob), held(resumeJob)];
    await mount();
    await press(`scheduler-row-${NIGHTLY}`);
    await press(`pause-btn-${NIGHTLY}`);
    await press(`scheduler-row-${TIDE.jobKey}`);
    await press(`resume-btn-${TIDE.jobKey}`);
    await press(`scheduler-row-${NIGHTLY}`);
    await refuse(second);
    await press(`scheduler-row-${TIDE.jobKey}`);

    await refuse(first);

    expect(toast()).toBe(`Couldn't resume ${TIDE.displayName}. Couldn't pause ${NIGHT.displayName}.`);
  });

  it('does not join a refusal onto a saved message', async () => {
    const out = held(pauseJob);
    await mount();
    await press(`scheduler-row-${TIDE.jobKey}`);
    await save('0 5 * * * *');
    expect(toast()).toContain('Saved.');
    await press(`scheduler-row-${NIGHTLY}`);
    await press(`pause-btn-${NIGHTLY}`);
    await press(`scheduler-row-${TIDE.jobKey}`);

    await refuse(out);

    expect(toast()).toBe(`Couldn't pause ${NIGHT.displayName}.`);
  });

  it('names the job of a kept save failure whose words do not', async () => {
    const polling = pollingJob({ status: 'ACTIVE' });
    fetchSchedulerJobs.mockResolvedValue([polling]);
    fetchSchedulerSummary.mockResolvedValue(summaryFor([polling]));
    const out = held(updateJobSchedule);
    await mount();
    await press(`scheduler-row-${polling.jobKey}`);
    await press(`edit-btn-${polling.jobKey}`);
    await press(`fixed-delay-${polling.jobKey}-600000`);
    await press(`save-btn-${polling.jobKey}`);
    cleanup();
    await refuse(out, { response: { status: 400, data: { error: 'Too often.' } } });

    await mount();

    expect(toast()).toBe(`${polling.displayName}: Too often.`);
  });

  it('keeps a save\'s failure when the editor was only opened again', async () => {
    const out = held(updateJobSchedule);
    await mount();
    await press(`scheduler-row-${TIDE.jobKey}`);
    await save('0 5 * * * *');
    // Escape with a save out closes the panel; the editor is then opened and nothing saved.
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    await press(`scheduler-row-${TIDE.jobKey}`);
    await press(`edit-btn-${TIDE.jobKey}`);
    cleanup();
    await refuse(out);

    await back(TIDE.jobKey);

    expect(screen.getByTestId(`schedule-failure-${TIDE.jobKey}`)).toBeInTheDocument();
  });

  it('drops an older save\'s failure once Save has been pressed again', async () => {
    const older = held(updateJobSchedule);
    updateJobSchedule.mockReturnValue(deferred().promise);
    await mount();
    await press(`scheduler-row-${TIDE.jobKey}`);
    await save('0 5 * * * *');
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    await press(`scheduler-row-${TIDE.jobKey}`);
    await save('0 6 * * * *');

    await refuse(older);
    await back(TIDE.jobKey);

    expect(screen.queryByTestId(`schedule-failure-${TIDE.jobKey}`)).toBeNull();
    expect(toast()).toBe('');
  });

  const leavePanelAndReturn = async () => {
    fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    await press(`scheduler-row-${TIDE.jobKey}`);
  };

  it('says a save\'s failure in its own open panel and not in the toast', async () => {
    const out = held(updateJobSchedule);
    await mount();
    await press(`scheduler-row-${TIDE.jobKey}`);
    await save('0 5 * * * *');
    await leavePanelAndReturn();

    await refuse(out);

    expect(screen.getByTestId(`schedule-failure-${TIDE.jobKey}`)).toBeInTheDocument();
    expect(toast()).toBe('');
    await press(`edit-btn-${TIDE.jobKey}`);
    expect(screen.queryByTestId(`schedule-failure-${TIDE.jobKey}`)).toBeNull();
  });

  it('says nothing of an older save that fails on the screen after Save was pressed again', async () => {
    const older = held(updateJobSchedule);
    updateJobSchedule.mockReturnValue(deferred().promise);
    await mount();
    await press(`scheduler-row-${TIDE.jobKey}`);
    await save('0 5 * * * *');
    await leavePanelAndReturn();
    await save('0 6 * * * *');
    await leavePanelAndReturn();

    await refuse(older);

    expect(screen.queryByTestId(`schedule-failure-${TIDE.jobKey}`)).toBeNull();
    expect(toast()).toBe('');
  });

  it('keeps a sun-relative save\'s failure for the Scheduler come back to', async () => {
    const solar = solarJob();
    fetchSchedulerJobs.mockResolvedValue([solar]);
    fetchSchedulerSummary.mockResolvedValue(summaryFor([solar]));
    const out = held(switchScheduleType);
    await mount();
    await press(`scheduler-row-${solar.jobKey}`);
    await press(`edit-btn-${solar.jobKey}`);
    fireEvent.change(screen.getByTestId(`solar-edit-${solar.jobKey}-offset`), { target: { value: '240' } });
    await press(`save-btn-${solar.jobKey}`);
    cleanup();
    await refuse(out);

    await mount();

    expect(toast()).toContain(solar.displayName);
  });

  it('keeps a refused Pause through a schedule save of the same job', async () => {
    const out = held(resumeJob);
    updateJobSchedule.mockReturnValue(deferred().promise);
    await mount();
    await press(`scheduler-row-${TIDE.jobKey}`);
    await press(`resume-btn-${TIDE.jobKey}`);
    await save('0 5 * * * *');
    cleanup();
    await refuse(out);

    await mount();

    expect(toast()).toBe(`Couldn't resume ${TIDE.displayName}.`);
  });
});
