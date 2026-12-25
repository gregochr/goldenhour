import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import SchedulerView from '../components/SchedulerView.jsx';
import JobSchedule from '../components/scheduler/JobSchedule.jsx';
import { PREVIEW_DEBOUNCE_MS } from '../hooks/useSchedulePreview.js';
import { describeCron } from '../utils/schedulerView.js';
import { NIGHTLY, jobDetail, pollingJob, schedulePreview, solarJob, tideJob } from './schedulerFixtures.js';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';
import {
  fetchSchedulerJobs, fetchSchedulerSummary, fetchJobDetail, fetchSolarPreview, previewSchedule,
  switchScheduleType, updateJobSchedule,
} from '../api/schedulerApi';

vi.mock('../api/schedulerApi', () => ({
  fetchSchedulerDay: vi.fn(), fetchSchedulerJobs: vi.fn(), fetchSchedulerSummary: vi.fn(), fetchJobDetail: vi.fn(),
  fetchSolarPreview: vi.fn(), previewSchedule: vi.fn(), updateJobSchedule: vi.fn(), switchScheduleType: vi.fn(),
  pauseJob: vi.fn(), resumeJob: vi.fn(), triggerJob: vi.fn(),
}));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));

// Saving a schedule while the reader does something else: whose editor the answer closes, where a failure is said,
// which controls are held, and what an unchanged or blank value may send. Then the zone a cron's words are given in.

const RAW = tideJob({ cronExpression: '0 20 * * * *' });
const TIMES = tideJob({ cronExpression: '0 15 6,18 * * *', timeZone: 'Europe/London' });
const POLLING = pollingJob({ status: 'ACTIVE' });
const SOLAR = solarJob();

/** A request that waits for the test to answer it. */
function held(mock) {
  const answer = {};
  mock.mockImplementationOnce(() => new Promise((resolve, reject) => Object.assign(answer, { resolve, reject })));
  return answer;
}

const byId = (id) => screen.getByTestId(id);
const maybe = (id) => screen.queryByTestId(id);
const press = (id) => act(async () => { fireEvent.click(byId(id)); });
const enter = (id, value) => fireEvent.change(byId(id), { target: { value } });
const settle = (answer, how, value) => act(async () => { answer[how](value); });
const flush = () => act(() => vi.advanceTimersByTimeAsync(PREVIEW_DEBOUNCE_MS));
const refusal = (status, error) => Object.assign(new Error('refused'), { response: { status, data: { error } } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-03T10:00:00Z'));
  previewSchedule.mockResolvedValue(schedulePreview({ cronExpression: '0 15 7,18 * * *' }));
  updateJobSchedule.mockResolvedValue({});
  switchScheduleType.mockResolvedValue({});
});

afterEach(() => {
  vi.useRealTimers();
});

/** The four editors: the job each opens on, and how a change worth saving is made and sent. */
const EDITORS = [
  {
    name: 'raw cron', served: RAW, sent: updateJobSchedule,
    change: () => enter('edit-input-tide_refresh', '0 40 * * * *'),
  },
  {
    name: 'cron times', served: TIMES, sent: null,
    change: () => enter('cron-times-tide_refresh', '07:15, 18:15'),
  },
  {
    name: 'fixed delay', served: POLLING, sent: updateJobSchedule,
    change: () => fireEvent.click(byId('fixed-delay-aurora_polling-600000')),
  },
  {
    name: 'sun-relative', served: SOLAR, sent: switchScheduleType,
    change: () => enter(`solar-edit-${NIGHTLY}-offset`, '240'),
  },
];

/** Renders one editor, makes its change and presses Save, leaving the save unanswered. */
async function saveOut({ served, sent, change }) {
  const onInlineSave = vi.fn();
  const onEditCancel = vi.fn();
  const answer = held(sent ?? onInlineSave);
  if (sent) onInlineSave.mockImplementation((job) => sent(job.jobKey, {}));
  render(
    <JobSchedule
      job={served} editing onEditStart={vi.fn()} onEditCancel={onEditCancel} onSolarSaved={vi.fn()}
      onPartial={vi.fn()} onInlineSave={onInlineSave} onSwitch={vi.fn()}
    />,
  );
  change();
  await flush();
  const save = byId(`save-btn-${served.jobKey}`);
  save.focus();
  await press(`save-btn-${served.jobKey}`);
  return { answer, save, onEditCancel, cancel: byId(`cancel-btn-${served.jobKey}`) };
}

describe.each(EDITORS)('the $name editor while its save is out', (editor) => {
  it('keeps focus on Save, held rather than disabled, and after the failure too', async () => {
    const { answer, save } = await saveOut(editor);

    expect(save).not.toBeDisabled();
    expect(save).toHaveAttribute('aria-disabled', 'true');
    expect(save).toHaveFocus();

    await settle(answer, 'reject', new Error('boom'));
    expect(save).toHaveFocus();
    expect(save).not.toHaveAttribute('aria-disabled');
  });

  it('holds Cancel until the answer', async () => {
    const { answer, cancel, onEditCancel } = await saveOut(editor);

    fireEvent.click(cancel);
    expect(cancel).toHaveAttribute('aria-disabled', 'true');
    expect(onEditCancel).not.toHaveBeenCalled();

    await settle(answer, 'reject', new Error('boom'));
    fireEvent.click(cancel);
    expect(onEditCancel).toHaveBeenCalledTimes(1);
  });
});

it('holds the raw cron field while its save is out', async () => {
  await saveOut(EDITORS[0]);

  expect(byId('edit-input-tide_refresh')).toBeDisabled();
});

/** The raw editor alone, for what Save may send. */
function openRaw() {
  const onInlineSave = vi.fn().mockResolvedValue(undefined);
  render(
    <JobSchedule
      job={RAW} editing onEditStart={vi.fn()} onEditCancel={vi.fn()} onSolarSaved={vi.fn()}
      onPartial={vi.fn()} onInlineSave={onInlineSave} onSwitch={vi.fn()}
    />,
  );
  return onInlineSave;
}

describe('the raw cron field\'s Save', () => {
  it.each(['0 20 * * * *', '  0 20 * * * *  '])('is off for the stored cron (%j) and sends nothing', async (value) => {
    const onInlineSave = openRaw();
    enter('edit-input-tide_refresh', value);
    await press('save-btn-tide_refresh');

    expect(byId('save-btn-tide_refresh')).toBeDisabled();
    expect(onInlineSave).not.toHaveBeenCalled();
    expect(maybe('edit-blank-tide_refresh')).not.toBeInTheDocument();
  });

  it.each(['', '   '])('is off for a blank field (%j), says why, and sends nothing', async (value) => {
    const onInlineSave = openRaw();
    enter('edit-input-tide_refresh', value);
    await press('save-btn-tide_refresh');

    expect(byId('save-btn-tide_refresh')).toBeDisabled();
    expect(onInlineSave).not.toHaveBeenCalled();
    expect(byId('edit-blank-tide_refresh')).toHaveTextContent('Enter a cron expression; it cannot be blank.');
    expect(byId('edit-input-tide_refresh')).toHaveAttribute('aria-invalid', 'true');
    expect(byId('edit-input-tide_refresh')).toHaveAccessibleDescription('Enter a cron expression; it cannot be blank.');
  });
});

describe('the delay editor and a refused delay', () => {
  it.each([
    [400, 'A delay cannot be longer than 7 days.', 'A delay cannot be longer than 7 days.'],
    [500, 'Internal Server Error', "Couldn't save Aurora Polling's schedule."],
  ])('after a %i shows the right sentence', async (status, error, shown) => {
    const { answer } = await saveOut(EDITORS[2]);
    await settle(answer, 'reject', refusal(status, error));

    expect(byId('inline-edit-error-aurora_polling').textContent).toBe(shown);
  });
});

/** The whole screen on the All jobs tab, with a raw cron job, a fixed-delay job and a sun-relative one. */
async function openScreen() {
  window.location.hash = '#manage/scheduler';
  window.localStorage.setItem('photocast.scheduler.view', 'all');
  useIsSplitLayout.mockReturnValue(true);
  fetchSchedulerJobs.mockResolvedValue([RAW, POLLING, SOLAR]);
  fetchSchedulerSummary.mockResolvedValue(null);
  fetchJobDetail.mockResolvedValue(jobDetail());
  fetchSolarPreview.mockRejectedValue(new Error('not under test'));
  render(<SchedulerView />);
  await act(async () => {});
}

async function edit(jobKey) {
  await press(`scheduler-row-${jobKey}`);
  await press(`edit-btn-${jobKey}`);
}

/** Job A's editor, changed and sent, then job B's opened and typed in while A's answer is still out. */
async function saveThenMoveOn(editor) {
  await openScreen();
  const answer = held(editor.sent);
  await edit(editor.served.jobKey);
  editor.change();
  await press(`save-btn-${editor.served.jobKey}`);
  await edit('tide_refresh');
  enter('edit-input-tide_refresh', '0 50 * * * *');
  return answer;
}

const OTHER_JOBS = [['fixed delay', EDITORS[2]], ['sun-relative', EDITORS[3]]];

describe.each(OTHER_JOBS)('a %s save answered after another job\'s editor was opened', (_name, editor) => {
  const { jobKey, displayName } = editor.served;
  const failure = `Couldn't save ${displayName}'s schedule.`;
  const failed = editor.sent === switchScheduleType ? `Failed to update ${jobKey}.` : failure;

  it('leaves that editor open with what was typed', async () => {
    const answer = await saveThenMoveOn(editor);
    await settle(answer, 'resolve', {});

    expect(byId('edit-input-tide_refresh')).toHaveValue('0 50 * * * *');
  });

  it('says its failure with its own job, not on the other', async () => {
    const answer = await saveThenMoveOn(editor);
    await settle(answer, 'reject', new Error('boom'));

    expect(screen.queryByText(failed)).not.toBeInTheDocument();
    expect(byId('edit-input-tide_refresh')).toHaveValue('0 50 * * * *');

    await press(`scheduler-row-${jobKey}`);
    expect(byId(`schedule-failure-${jobKey}`)).toHaveTextContent(failed);

    await press(`edit-btn-${jobKey}`);
    expect(maybe(`schedule-failure-${jobKey}`)).not.toBeInTheDocument();
  });
});

describe('a save that fails with its editor still open', () => {
  it('is said once', async () => {
    await openScreen();
    updateJobSchedule.mockRejectedValue(new Error('boom'));
    await edit('aurora_polling');
    EDITORS[2].change();
    await press('save-btn-aurora_polling');

    expect(screen.getAllByText("Couldn't save Aurora Polling's schedule.")).toHaveLength(1);
  });

  it('keeps the editor and the panel open through Escape while the save is out', async () => {
    await openScreen();
    const answer = held(updateJobSchedule);
    await edit('aurora_polling');
    EDITORS[2].change();
    await press('save-btn-aurora_polling');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(byId('fixed-delay-edit-aurora_polling')).toBeInTheDocument();
    expect(byId('scheduler-panel')).toBeInTheDocument();

    await settle(answer, 'reject', new Error('boom'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(maybe('fixed-delay-edit-aurora_polling')).not.toBeInTheDocument();
  });
});

// The clocks go forward at 01:00 UTC on 29 March 2026 and back at 01:00 UTC on 25 October 2026. A cron kept in UTC is
// read at its next fire, and the zone is that instant's, whatever the zone is at the moment of reading.
describe('a UTC cron\'s words at the clock changes', () => {
  it.each([
    ['2026-03-28T05:00:00Z', 'Daily at 06:15 GMT'],
    ['2026-03-28T07:00:00Z', 'Daily at 07:15 BST'],
    ['2026-03-29T00:59:00Z', 'Daily at 07:15 BST'],
    ['2026-03-29T01:01:00Z', 'Daily at 07:15 BST'],
    ['2026-10-24T05:00:00Z', 'Daily at 07:15 BST'],
    ['2026-10-24T07:00:00Z', 'Daily at 06:15 GMT'],
    ['2026-10-25T00:59:00Z', 'Daily at 06:15 GMT'],
    ['2026-10-25T01:01:00Z', 'Daily at 06:15 GMT'],
  ])('06:15 UTC read at %s is "%s"', (now, words) => {
    vi.setSystemTime(new Date(now));
    expect(describeCron('0 15 6 * * *')).toBe(words);
  });

  it('gives each time its own zone when the next fires fall either side of a change', () => {
    vi.setSystemTime(new Date('2026-10-24T23:00:00Z'));
    expect(describeCron('0 15 0,6 * * *')).toBe('Daily at 01:15 BST, 06:15 GMT');
  });

  it('reads a weekly job at its next day, past the change', () => {
    vi.setSystemTime(new Date('2026-10-22T12:00:00Z'));
    expect(describeCron('0 15 6 * * SUN')).toBe('Every Sunday at 06:15 GMT');
  });
});
