import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, screen, fireEvent, act } from '@testing-library/react';
import SchedulerView from '../components/SchedulerView.jsx';
import JobSchedule from '../components/scheduler/JobSchedule.jsx';
import EditorFooter from '../components/scheduler/EditorFooter.jsx';
import { EditActions } from '../components/SolarScheduleControlsParts.jsx';
import useScheduleFailures from '../hooks/useScheduleFailures.js';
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
const TIMES = tideJob({
  jobKey: 'tide_times', displayName: 'Tide Times', cronExpression: '0 15 6,18 * * *', timeZone: 'Europe/London',
});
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
    change: () => enter('cron-times-tide_times', '07:15, 18:15'),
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

/** One job's Schedule section with its editor open; {@code leave} closes the editor, as switching job does. */
function renderEditor(served, { onInlineSave = vi.fn().mockResolvedValue(undefined), strict = false } = {}) {
  const calls = { onInlineSave, onEditCancel: vi.fn(), onLateFailure: vi.fn() };
  const element = (editing) => {
    const section = (
      <JobSchedule
        job={served} editing={editing} onEditStart={vi.fn()} onSolarSaved={vi.fn()} onPartial={vi.fn()}
        onSwitch={vi.fn()} {...calls}
      />
    );
    return strict ? <StrictMode>{section}</StrictMode> : section;
  };
  const view = render(element(true));
  return { ...calls, leave: () => view.rerender(element(false)) };
}

/** Renders one editor, makes its change and presses Save, leaving the save unanswered. */
async function saveOut({ served, sent, change }, options = {}) {
  const onInlineSave = vi.fn();
  const answer = held(sent ?? onInlineSave);
  if (sent) onInlineSave.mockImplementation((job) => sent(job.jobKey, {}));
  const view = renderEditor(served, { ...options, onInlineSave });
  change();
  await flush();
  const save = byId(`save-btn-${served.jobKey}`);
  save.focus();
  await press(`save-btn-${served.jobKey}`);
  return { ...view, answer, save, cancel: byId(`cancel-btn-${served.jobKey}`) };
}

const failureWords = ({ served, sent }) => (sent === switchScheduleType
  ? `Failed to update ${served.jobKey}.` : `Couldn't save ${served.displayName}'s schedule.`);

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

  it('says Saving… in a status that was already there, until the answer', async () => {
    const { answer } = await saveOut(editor);
    const status = byId(`saving-${editor.served.jobKey}`);

    expect(status).toHaveAttribute('role', 'status');
    expect(status.textContent).toBe('Saving…');
    await settle(answer, 'reject', new Error('boom'));
    expect(status.textContent).toBe('');
  });

  it('hands a failure up once the reader has left it', async () => {
    const { answer, leave, onLateFailure } = await saveOut(editor);
    leave();
    await settle(answer, 'reject', new Error('boom'));

    expect(onLateFailure.mock.calls).toEqual([[failureWords(editor)]]);
  });

  it('keeps a failure to itself while it is open, remounted effects and all', async () => {
    const { answer, onLateFailure } = await saveOut(editor, { strict: true });
    await settle(answer, 'reject', new Error('boom'));

    expect(onLateFailure).not.toHaveBeenCalled();
  });
});

describe('a late answer of another kind', () => {
  it('hands up the server\'s refusal of a cron it was asked to check again', async () => {
    previewSchedule.mockReset().mockRejectedValueOnce(new Error('down'));
    const again = held(previewSchedule);
    const { leave, onLateFailure, onInlineSave } = renderEditor(TIMES);
    EDITORS[1].change();
    await flush();
    await press('save-btn-tide_times');
    leave();
    await settle(again, 'resolve', schedulePreview({ valid: false, error: 'Times must share a minute.' }));

    expect(onLateFailure.mock.calls).toEqual([['Times must share a minute.']]);
    expect(onInlineSave).not.toHaveBeenCalled();
  });

  it('says the fallback cron was saved when only the sun-relative rule failed', async () => {
    const answer = held(switchScheduleType);
    const { leave, onLateFailure } = renderEditor(SOLAR);
    enter(`solar-edit-${NIGHTLY}-cron`, '0 0 7 * * *');
    EDITORS[3].change();
    await press(`save-btn-${NIGHTLY}`);
    leave();
    await settle(answer, 'reject', new Error('boom'));

    expect(onLateFailure.mock.calls).toEqual([[
      `The fallback cron was saved, but the sun-relative rule was not: Failed to update ${NIGHTLY}.`,
    ]]);
  });
});

describe.each([['EditorFooter', EditorFooter], ['EditActions', EditActions]])('%s', (_name, Footer) => {
  it('keeps Save focusable if it becomes unsaveable while the save is out', () => {
    render(<Footer jobKey="x" saveDisabled saving onSave={vi.fn()} onCancel={vi.fn()} />);

    expect(byId('save-btn-x')).not.toBeDisabled();
    expect(byId('save-btn-x')).toHaveAttribute('aria-disabled', 'true');
  });
});

it('holds the raw cron field while its save is out', async () => {
  await saveOut(EDITORS[0]);

  expect(byId('edit-input-tide_refresh')).toBeDisabled();
});

const BLANK = 'Enter a cron expression; it cannot be blank.';

describe('the raw cron field\'s Save', () => {
  it.each([
    ['0 20 * * * *', ''], ['  0 20 * * * *  ', ''], ['', BLANK], ['   ', BLANK],
  ])('is off for %j, sends nothing, and gives its reason "%s"', async (value, reason) => {
    const { onInlineSave } = renderEditor(RAW);
    enter('edit-input-tide_refresh', value);
    await press('save-btn-tide_refresh');

    expect(byId('save-btn-tide_refresh')).toBeDisabled();
    expect(onInlineSave).not.toHaveBeenCalled();
    expect(byId('edit-input-tide_refresh')).toHaveAccessibleDescription(reason);
    expect(byId('edit-input-tide_refresh')).toHaveAttribute('aria-invalid', String(reason !== ''));
  });
});

describe('a cron stored with a space at either end', () => {
  it.each([
    ['raw field', tideJob({ cronExpression: ' 0 20 * * * * ' }), 'tide_refresh'],
    ['sun-relative fallback', solarJob({ cronExpression: ' 0 0 1 * * * ' }), NIGHTLY],
  ])('leaves the %s with nothing to save', (_name, served, jobKey) => {
    renderEditor(served);

    expect(byId(`save-btn-${jobKey}`)).toBeDisabled();
  });
});

describe('what a refused save says', () => {
  it.each([
    ['raw cron', EDITORS[0]], ['cron times', EDITORS[1]],
  ])('keeps the plain sentence for the %s editor, whatever the server wrote', async (_name, editor) => {
    const { answer } = await saveOut(editor);
    await settle(answer, 'reject', refusal(400, 'Invalid cron expression.'));

    expect(byId(`inline-edit-error-${editor.served.jobKey}`).textContent).toBe(failureWords(editor));
  });

  it('keeps the plain sentence for a delay refused with no body', async () => {
    const { answer } = await saveOut(EDITORS[2]);
    await settle(answer, 'reject', Object.assign(new Error('refused'), { response: { status: 400 } }));

    expect(byId('inline-edit-error-aurora_polling').textContent).toBe(failureWords(EDITORS[2]));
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
  fetchSchedulerJobs.mockResolvedValue([RAW, TIMES, POLLING, SOLAR]);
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

    // Said in the toast, which names its job, and nowhere in the other job's panel.
    expect(byId('sub-region-toast')).toHaveTextContent(failed);
    expect(maybe(`schedule-failure-${jobKey}`)).not.toBeInTheDocument();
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
});

const escape = () => act(async () => { fireEvent.keyDown(document, { key: 'Escape' }); });

describe.each(EDITORS)('Escape while the $name save is out', (editor) => {
  it('closes the panel, and the failure is then said in the toast with the job\'s name', async () => {
    const { jobKey, displayName } = editor.served;
    await openScreen();
    const answer = held(editor.sent ?? updateJobSchedule);
    await edit(jobKey);
    editor.change();
    await flush();
    await press(`save-btn-${jobKey}`);
    await escape();

    expect(maybe('scheduler-panel')).not.toBeInTheDocument();
    await settle(answer, 'reject', new Error('boom'));
    expect(byId('sub-region-toast')).toHaveTextContent(displayName);
    expect(byId('sub-region-toast')).toHaveTextContent(failureWords(editor));
  });
});

/** Saves the raw job's cron, leaving the answer out, then closes the panel. */
async function saveRawAndClose(cron = '0 40 * * * *') {
  const answer = held(updateJobSchedule);
  await edit('tide_refresh');
  enter('edit-input-tide_refresh', cron);
  await press('save-btn-tide_refresh');
  await escape();
  return answer;
}

describe('the same job saved, left and opened again', () => {
  it('keeps what is typed when the first save answers', async () => {
    await openScreen();
    const first = await saveRawAndClose();
    await edit('tide_refresh');
    enter('edit-input-tide_refresh', '0 55 * * * *');
    await settle(first, 'resolve', {});

    expect(byId('edit-input-tide_refresh')).toHaveValue('0 55 * * * *');
    expect(byId('sub-region-toast').textContent).toMatch(/^Tide Refresh: Saved\./);
  });

  it('ignores the first save failing after the second worked', async () => {
    await openScreen();
    const first = await saveRawAndClose();
    const second = await saveRawAndClose('0 45 * * * *');
    await settle(second, 'resolve', {});
    await settle(first, 'reject', new Error('boom'));

    expect(byId('sub-region-toast')).not.toHaveTextContent("Couldn't save");
    await press('scheduler-row-tide_refresh');
    expect(maybe('schedule-failure-tide_refresh')).not.toBeInTheDocument();
  });

  it('keeps the second save\'s failure when the first then works', async () => {
    await openScreen();
    const first = await saveRawAndClose();
    const second = await saveRawAndClose('0 45 * * * *');
    await settle(second, 'reject', new Error('boom'));
    await settle(first, 'resolve', {});

    await press('scheduler-row-tide_refresh');
    expect(byId('schedule-failure-tide_refresh')).toHaveTextContent("Couldn't save Tide Refresh's schedule.");
  });
});

it('says the failure in the toast while another job\'s panel is open', async () => {
  const answer = await saveThenMoveOn(EDITORS[2]);
  await settle(answer, 'reject', new Error('boom'));

  expect(byId('sub-region-toast')).toHaveTextContent("Couldn't save Aurora Polling's schedule.");
});

describe('failures kept for two jobs', () => {
  function keep() {
    const hook = renderHook(() => useScheduleFailures());
    act(() => {
      hook.result.current.report('a', 1, 'A failed');
      hook.result.current.report('b', 2, 'B failed');
    });
    const both = () => [hook.result.current.failureOf('a'), hook.result.current.failureOf('b')];
    return { hook, both };
  }

  it.each([
    ['clearing a', (f) => f.clear('a'), [null, 'B failed']],
    ['a later success of a', (f) => f.succeeded('a', 3), [null, 'B failed']],
    ['a later success of b', (f) => f.succeeded('b', 3), ['A failed', null]],
    ['an earlier success of b', (f) => f.succeeded('b', 1), ['A failed', 'B failed']],
    ['another failure of a', (f) => f.report('a', 3, 'A again'), ['A again', 'B failed']],
  ])('after %s holds the right two', (_name, change, expected) => {
    const { hook, both } = keep();
    act(() => { change(hook.result.current); });

    expect(both()).toEqual(expected);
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

  // Only a clock change tells one next fire from another in the words, so each of these sits beside one.
  it.each([
    ['the fire time exactly, which is still the next one', '0 15 6 * * *', '2026-10-24T06:15:00Z', 'Daily at 07:15 BST'],
    ['its own day once passed, a week on', '0 15 6 * * SUN', '2026-10-18T07:00:00Z', 'Every Sunday at 06:15 GMT'],
    ['its own day exactly on time, today', '0 15 6 * * SUN', '2026-10-18T06:15:00Z', 'Every Sunday at 07:15 BST'],
    ['the next month', '0 15 6 * * SUN', '2026-10-31T12:00:00Z', 'Every Sunday at 06:15 GMT'],
  ])('takes %s', (_name, cron, now, words) => {
    vi.setSystemTime(new Date(now));
    expect(describeCron(cron)).toBe(words);
  });

  it('reads a weekly job at its next day, past the change', () => {
    vi.setSystemTime(new Date('2026-10-22T12:00:00Z'));
    expect(describeCron('0 15 6 * * SUN')).toBe('Every Sunday at 06:15 GMT');
  });
});
