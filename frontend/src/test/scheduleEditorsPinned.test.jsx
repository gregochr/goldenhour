import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import JobSchedule from '../components/scheduler/JobSchedule.jsx';
import { PREVIEW_DEBOUNCE_MS } from '../hooks/useSchedulePreview.js';
import { PANEL_EDIT_FORM_ATTR } from '../hooks/usePanelEscape.js';
import {
  INTRADAY, NIGHTLY, job, pollingJob, preview, previewJob, schedulePreview, solarJob, tideJob,
} from './schedulerFixtures.js';

vi.mock('../api/schedulerApi', () => ({
  previewSchedule: vi.fn(),
  updateJobSchedule: vi.fn(),
  switchScheduleType: vi.fn(),
}));

import { previewSchedule, updateJobSchedule, switchScheduleType } from '../api/schedulerApi';

// Pins the schedule editors and the Schedule section before they are cut into hooks and smaller components: what is
// sent (once per press), what a poll during an edit leaves alone, and which controls the section draws.

const UK = 'Europe/London';
const DAILY = tideJob({ cronExpression: '0 15 6,18 * * *', timeZone: UK });
const WEEKLY = tideJob({ cronExpression: '0 0 2 * * MON,WED', timeZone: UK });
const HOURLY = tideJob({ cronExpression: '0 20 * * * *' });

const handlers = () => ({
  onEditStart: vi.fn(),
  onEditCancel: vi.fn(),
  onSolarSaved: vi.fn(),
  onPartial: vi.fn(),
  onInlineSave: vi.fn().mockResolvedValue(undefined),
  onSwitch: vi.fn(),
});

function setup(served, extra = {}) {
  const calls = handlers();
  const props = { editing: true, ...calls, ...extra };
  const view = render(<JobSchedule job={served} {...props} />);
  const poll = (next, more = {}) => view.rerender(<JobSchedule job={next} {...props} {...more} />);
  return { ...view, ...calls, ...props, poll };
}

const flush = (ms = PREVIEW_DEBOUNCE_MS) => act(() => vi.advanceTimersByTimeAsync(ms));
const press = (id) => act(async () => { fireEvent.click(screen.getByTestId(id)); });
const times = () => screen.getByTestId('cron-times-tide_refresh');
const type = (value) => fireEvent.change(times(), { target: { value } });
const save = () => screen.getByTestId('save-btn-tide_refresh');
const message = () => screen.getByTestId('cron-message-tide_refresh');
const day = (code) => screen.getByTestId(`cron-day-tide_refresh-${code}`);

/** A poll's re-serve of a job: a new object, with everything a poll can move moved. */
const reserved = (served, more = {}) => ({
  ...served,
  nextFireTime: '2026-12-01T01:00:00Z',
  nextFires: ['2026-12-01T01:00:00Z'],
  lastFireTime: '2026-11-30T01:00:00Z',
  updatedAt: '2026-11-30T12:00:00Z',
  ...more,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  previewSchedule.mockResolvedValue(schedulePreview({ cronExpression: '0 15 7,18 * * *' }));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('what a save sends, once per press', () => {
  it('sends the served cron, the job itself and the UK zone once for a double press, asking nothing again', async () => {
    let release;
    const onInlineSave = vi.fn(() => new Promise((resolve) => { release = resolve; }));
    setup(DAILY, { onInlineSave });
    type('07:15, 18:15');
    await flush();
    previewSchedule.mockClear();

    await press('save-btn-tide_refresh');
    await press('save-btn-tide_refresh');

    expect(onInlineSave.mock.calls).toEqual([[DAILY, '0 15 7,18 * * *', { timeZone: UK }]]);
    expect(onInlineSave.mock.calls[0][0]).toBe(DAILY);
    expect(previewSchedule).not.toHaveBeenCalled();
    await act(async () => release());
    expect(save()).toBeEnabled();
  });

  it('sends the checked proposal with the weekdays Monday first, whatever order they were pressed in', async () => {
    const { onInlineSave } = setup(WEEKLY);
    fireEvent.click(day('sun'));
    fireEvent.click(day('mon'));
    fireEvent.click(day('mon'));
    await flush();

    expect(previewSchedule.mock.calls.at(-1)[1]).toEqual({
      scheduleType: 'CRON', times: ['02:00'], timeZone: UK, daysOfWeek: ['MON', 'WED', 'SUN'],
    });
    await press('save-btn-tide_refresh');
    expect(onInlineSave).toHaveBeenCalledTimes(1);
  });

  it('asks once more at Save when the check failed, with the same proposal and no abort signal', async () => {
    previewSchedule.mockRejectedValueOnce(new Error('down'));
    const { onInlineSave } = setup(DAILY);
    type('07:15, 18:15');
    await flush();
    previewSchedule.mockClear();

    await press('save-btn-tide_refresh');

    expect(previewSchedule.mock.calls).toEqual([
      ['tide_refresh', { scheduleType: 'CRON', times: ['07:15', '18:15'], timeZone: UK }],
    ]);
    expect(onInlineSave.mock.calls).toEqual([[DAILY, '0 15 7,18 * * *', { timeZone: UK }]]);
  });

  it('shows the server\'s refusal at Save, sends nothing, and asks again on the next press', async () => {
    previewSchedule.mockRejectedValueOnce(new Error('down'));
    previewSchedule.mockResolvedValue(schedulePreview({ valid: false, error: 'Times must share minutes', cronExpression: null }));
    const { onInlineSave } = setup(DAILY);
    type('07:15, 18:45');
    await flush();
    previewSchedule.mockClear();

    await press('save-btn-tide_refresh');
    expect(screen.getByTestId('inline-edit-error-tide_refresh')).toHaveTextContent('Times must share minutes');
    expect(save()).toBeEnabled();
    await press('save-btn-tide_refresh');

    expect(previewSchedule).toHaveBeenCalledTimes(2);
    expect(onInlineSave).not.toHaveBeenCalled();
  });

  it('clears the last failure when Save is pressed again', async () => {
    const onInlineSave = vi.fn().mockRejectedValueOnce(new Error('400')).mockReturnValue(new Promise(() => {}));
    setup(DAILY, { onInlineSave });
    type('07:15, 18:15');
    await flush();
    await press('save-btn-tide_refresh');
    expect(screen.getByTestId('inline-edit-error-tide_refresh')).toBeInTheDocument();

    await press('save-btn-tide_refresh');

    expect(screen.queryByTestId('inline-edit-error-tide_refresh')).not.toBeInTheDocument();
  });

  it('sends the chosen delay alone, once for a double press', async () => {
    const served = pollingJob();
    const onInlineSave = vi.fn(() => new Promise(() => {}));
    setup(served, { onInlineSave });
    fireEvent.click(screen.getByRole('button', { name: '10 min' }));

    await press('save-btn-aurora_polling');
    await press('save-btn-aurora_polling');

    expect(onInlineSave.mock.calls).toEqual([[served, '600000']]);
  });

  it('sends the typed cron alone for an hourly job, once for a double press', async () => {
    const onInlineSave = vi.fn(() => new Promise(() => {}));
    setup(HOURLY, { onInlineSave });
    fireEvent.change(screen.getByTestId('edit-input-tide_refresh'), { target: { value: '0 30 * * * *' } });

    await press('save-btn-tide_refresh');
    await press('save-btn-tide_refresh');

    expect(onInlineSave.mock.calls).toEqual([[HOURLY, '0 30 * * * *']]);
  });

  it('sends the raw cron exactly as typed, spaces and all', async () => {
    const { onInlineSave } = setup(HOURLY);
    fireEvent.change(screen.getByTestId('edit-input-tide_refresh'), { target: { value: '  0 30 * * * *  ' } });

    await press('save-btn-tide_refresh');

    expect(onInlineSave.mock.calls).toEqual([[HOURLY, '  0 30 * * * *  ']]);
  });

  it('sends a changed sun-relative rule once, to the switch endpoint only', async () => {
    switchScheduleType.mockReturnValue(new Promise(() => {}));
    setup(solarJob());
    fireEvent.change(screen.getByTestId(`solar-edit-${NIGHTLY}-offset`), { target: { value: '240' } });

    await press(`save-btn-${NIGHTLY}`);
    await press(`save-btn-${NIGHTLY}`);

    expect(switchScheduleType.mock.calls).toEqual([
      [NIGHTLY, { scheduleType: 'SOLAR_OFFSET', solarEvent: 'SUNRISE', solarOffsetMinutes: 240 }],
    ]);
    expect(updateJobSchedule).not.toHaveBeenCalled();
  });

  it('sends a changed fallback cron alone, then reports the save once', async () => {
    updateJobSchedule.mockResolvedValue({});
    const { onSolarSaved, onPartial, onInlineSave } = setup(solarJob());
    fireEvent.change(screen.getByDisplayValue('0 0 1 * * *'), { target: { value: '0 30 1 * * *' } });

    await press(`save-btn-${NIGHTLY}`);

    expect(updateJobSchedule.mock.calls).toEqual([[NIGHTLY, { cronExpression: '0 30 1 * * *' }]]);
    expect(switchScheduleType).not.toHaveBeenCalled();
    expect(onSolarSaved).toHaveBeenCalledTimes(1);
    expect(onPartial).not.toHaveBeenCalled();
    expect(onInlineSave).not.toHaveBeenCalled();
  });

  it('reports a partial sun-relative save once', async () => {
    updateJobSchedule.mockResolvedValue({});
    switchScheduleType.mockRejectedValue(new Error('400'));
    const { onSolarSaved, onPartial } = setup(solarJob());
    fireEvent.change(screen.getByDisplayValue('0 0 1 * * *'), { target: { value: '0 30 1 * * *' } });
    fireEvent.change(screen.getByTestId(`solar-edit-${NIGHTLY}-offset`), { target: { value: '240' } });

    await press(`save-btn-${NIGHTLY}`);

    expect(onPartial).toHaveBeenCalledTimes(1);
    expect(onSolarSaved).not.toHaveBeenCalled();
  });
});

describe('when Save is off', () => {
  it('is off until the check answers, and on for a UTC job whose times are as stored', async () => {
    setup(tideJob({ cronExpression: '0 0 1 * * *', timeZone: 'UTC', nextFires: ['2026-07-01T00:00:00Z'] }));
    expect(save()).toBeDisabled();
    await flush();
    expect(save()).toBeEnabled();
  });

  it('locks the day toggles while a save is in flight', async () => {
    setup(WEEKLY, { onInlineSave: vi.fn(() => new Promise(() => {})) });
    type('07:00');
    await flush();
    await press('save-btn-tide_refresh');
    expect(day('mon')).toBeDisabled();
    expect(times()).toBeDisabled();
  });

  it('sends once for two presses that land before the button has gone dead', async () => {
    const onInlineSave = vi.fn(() => new Promise(() => {}));
    setup(DAILY, { onInlineSave });
    type('07:15, 18:15');
    await flush();

    await act(async () => {
      const button = save();
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(onInlineSave).toHaveBeenCalledTimes(1);
  });

  it('counts the same times in another order as unchanged', async () => {
    setup(DAILY);
    type('18:15, 06:15');
    await flush();
    expect(save()).toBeDisabled();
  });

  it('counts one stored time taken away as a change', async () => {
    setup(DAILY);
    type('06:15');
    await flush();
    expect(save()).toBeEnabled();
  });

  it('counts the same days pressed back in another order as unchanged', async () => {
    setup(WEEKLY);
    fireEvent.click(day('mon'));
    fireEvent.click(day('mon'));
    await flush();
    expect(save()).toBeDisabled();
    expect(screen.queryByTestId('inline-edit-error-tide_refresh')).not.toBeInTheDocument();
  });

  it('holds Cancel while a save is in flight', async () => {
    const { onEditCancel } = setup(DAILY, { onInlineSave: vi.fn(() => new Promise(() => {})) });
    type('07:15, 18:15');
    await flush();
    await press('save-btn-tide_refresh');

    expect(save()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByTestId('cancel-btn-tide_refresh'));
    expect(onEditCancel).not.toHaveBeenCalled();
  });
});

describe('the cron editor\'s messages', () => {
  it('restarts the idle wait on every keystroke', async () => {
    setup(DAILY);
    type('s');
    await flush(500);
    type('so');
    await flush(500);
    expect(message()).toBeEmptyDOMElement();
    await flush(100);
    expect(message()).toHaveTextContent('"so" isn\'t a time');
  });

  it('hides the format message again as soon as typing resumes', async () => {
    setup(DAILY);
    type('soon');
    fireEvent.blur(times());
    const region = message();
    expect(region).toHaveTextContent('"soon" isn\'t a time');
    type('soone');
    expect(message()).toBeEmptyDOMElement();
    expect(message()).toBe(region);
  });

  it('asks for a day at once, even while the field is still being typed in', () => {
    setup(WEEKLY);
    type('07:00');
    fireEvent.click(day('mon'));
    fireEvent.click(day('wed'));
    expect(message()).toHaveTextContent('Choose at least one day.');
    expect(times()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByTestId('cron-checking-tide_refresh')).not.toBeInTheDocument();
  });

  it('says Checking only while there is a proposal to check, outside the live region that stays mounted', async () => {
    setup(DAILY);
    const live = screen.getByTestId('cron-live-tide_refresh');
    expect(screen.getByTestId('cron-checking-tide_refresh')).toHaveTextContent('Checking');
    expect(live).not.toContainElement(screen.getByTestId('cron-checking-tide_refresh'));
    expect(live).toBeEmptyDOMElement();
    await flush();
    expect(screen.queryByTestId('cron-checking-tide_refresh')).not.toBeInTheDocument();
    expect(screen.getByTestId('cron-live-tide_refresh')).toBe(live);
    expect(live).toContainElement(screen.getByTestId('cron-neighbours-tide_refresh'));
    expect(times()).toHaveAttribute('aria-invalid', 'false');
  });

  it('draws a refusal in the danger ink with the field invalid, and a failed check in the caution ink', async () => {
    previewSchedule.mockResolvedValueOnce(schedulePreview({ valid: false, error: 'No', cronExpression: null }));
    previewSchedule.mockRejectedValueOnce(new Error('down'));
    setup(DAILY);
    await flush();
    const notice = () => screen.getByTestId('cron-notice-tide_refresh');
    expect(notice()).toHaveClass('text-danger');
    expect(times()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByTestId('cron-reading-tide_refresh')).not.toBeInTheDocument();

    type('07:15, 18:15');
    await flush();
    expect(notice()).toHaveClass('text-caution');
    expect(times()).toHaveAttribute('aria-invalid', 'false');

    type('nope');
    expect(screen.queryByTestId('cron-notice-tide_refresh')).not.toBeInTheDocument();
  });

  it('reads the server\'s cron in the zone the server names', async () => {
    previewSchedule.mockResolvedValue(schedulePreview({ cronExpression: '0 15 6,18 * * *' }));
    setup(DAILY);
    await flush();
    expect(screen.getByTestId('cron-reading-tide_refresh').textContent).toBe('Daily at 06:15, 18:15 UK time');
  });

  it('reads the raw field\'s cron in the job\'s own zone', () => {
    setup(tideJob({ cronExpression: '0 20 * * * *', timeZone: UK }));
    fireEvent.change(screen.getByTestId('edit-input-tide_refresh'), { target: { value: '0 15 6,18 * * *' } });
    expect(screen.getByTestId('edit-reading-tide_refresh').textContent).toBe('Daily at 06:15, 18:15 UK time');
  });

  it('marks the times field as an edit form, so Escape in it cancels the edit', () => {
    setup(DAILY);
    expect(times().closest(`[${PANEL_EDIT_FORM_ATTR}]`)).toBe(screen.getByTestId('cron-edit-tide_refresh'));
  });

  it('drops the idle wait when the editor closes', async () => {
    const view = setup(DAILY);
    type('soon');
    const before = vi.getTimerCount();
    view.unmount();
    expect(vi.getTimerCount()).toBe(before - 1);
  });
});

describe('a poll during an edit', () => {
  it('leaves the times editor, its text, focus and caret alone, and asks nothing again', async () => {
    const { poll } = setup(WEEKLY);
    const field = times();
    expect(field).toHaveFocus();
    type('03:00, 17:00');
    field.setSelectionRange(2, 4);
    fireEvent.click(day('fri'));
    await flush();
    previewSchedule.mockClear();

    poll(reserved(WEEKLY, { cronExpression: '0 20 * * * *' }));
    poll(reserved(WEEKLY, { cronExpression: '0 0 9 * * *', timeZone: 'UTC' }));
    await flush();

    expect(times()).toBe(field);
    expect(field).toHaveFocus();
    expect(field).toHaveValue('03:00, 17:00');
    expect([field.selectionStart, field.selectionEnd]).toEqual([2, 4]);
    expect(day('fri')).toHaveAttribute('aria-pressed', 'true');
    expect(previewSchedule).not.toHaveBeenCalled();
  });

  it('leaves the raw field, its text, focus and caret alone, even once the cron reads as clock times', () => {
    const { poll } = setup(HOURLY);
    const field = screen.getByTestId('edit-input-tide_refresh');
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: '0 40 * * * *' } });
    field.setSelectionRange(1, 3);

    poll(reserved(HOURLY, { cronExpression: '0 0 2 * * MON' }));

    expect(screen.getByTestId('edit-input-tide_refresh')).toBe(field);
    expect(field).toHaveFocus();
    expect(field).toHaveValue('0 40 * * * *');
    expect([field.selectionStart, field.selectionEnd]).toEqual([1, 3]);
    expect(screen.queryByTestId('cron-times-tide_refresh')).not.toBeInTheDocument();
  });

  it('leaves the chosen delay and the focused preset alone', () => {
    const served = pollingJob();
    const { poll } = setup(served);
    const chosen = screen.getByRole('button', { name: '10 min' });
    chosen.focus();
    fireEvent.click(chosen);

    poll(reserved(served, { fixedDelayMs: 1800000 }));

    expect(screen.getByRole('button', { name: '10 min' })).toBe(chosen);
    expect(chosen).toHaveFocus();
    expect(chosen).toHaveAttribute('aria-pressed', 'true');
  });

  it('leaves the sun-relative editor, its slider and its fallback cron alone', () => {
    const served = solarJob();
    const { poll } = setup(served);
    const slider = screen.getByTestId(`solar-edit-${NIGHTLY}-offset`);
    fireEvent.change(slider, { target: { value: '240' } });
    const fallback = screen.getByDisplayValue('0 0 1 * * *');
    fallback.focus();
    fireEvent.change(fallback, { target: { value: '0 45 1 * * *' } });
    fallback.setSelectionRange(2, 4);

    poll(reserved(served, { solarOffsetMinutes: 100, cronExpression: '0 0 3 * * *' }));

    expect(screen.getByTestId(`solar-edit-${NIGHTLY}-offset`)).toBe(slider);
    expect(slider).toHaveValue('240');
    expect(fallback).toHaveFocus();
    expect(fallback).toHaveValue('0 45 1 * * *');
    expect([fallback.selectionStart, fallback.selectionEnd]).toEqual([2, 4]);
  });

  it.each([
    ['a fixed delay', pollingJob()],
    ['sun-relative', solarJob()],
  ])('opens the raw field when a job that was %s is served as cron mid-edit', (_, served) => {
    const { poll } = setup(served);

    poll(reserved(served, { scheduleType: 'CRON', cronExpression: '0 0 2 * * MON', timeZone: UK }));

    expect(screen.getByTestId(`edit-input-${served.jobKey}`)).toHaveValue('0 0 2 * * MON');
    expect(screen.queryByTestId(`cron-times-${served.jobKey}`)).not.toBeInTheDocument();
  });

  it('chooses the editor afresh the next time Edit is pressed', () => {
    const { poll } = setup(HOURLY);
    poll(DAILY, { editing: false });
    poll(DAILY, { editing: true });
    expect(times()).toHaveValue('06:15, 18:15');
    expect(times()).toHaveFocus();
  });
});

describe('leaving the editor', () => {
  it('hands focus to the new Edit button', () => {
    const { poll } = setup(DAILY);
    poll(DAILY, { editing: false });
    expect(screen.getByTestId('edit-btn-tide_refresh')).toHaveFocus();
  });

  it('takes no focus when the section opens without an editor', () => {
    setup(DAILY, { editing: false });
    expect(document.body).toHaveFocus();
  });
});

describe('the switch button', () => {
  const nightly = job();
  const switchButton = () => screen.queryByTestId(`switch-btn-${NIGHTLY}`);
  const served = preview([previewJob()]);

  it('is offered for a cycle on cron with a preview entry, is the same button after a poll, and opens the dialog', () => {
    const { poll, onSwitch } = setup(nightly, { editing: false, preview: served });
    const button = switchButton();
    expect(button).toHaveTextContent('Switch to sun-relative…');
    expect(button).toHaveAttribute('type', 'button');
    poll(reserved(nightly));
    expect(switchButton()).toBe(button);
    fireEvent.click(button);
    expect(onSwitch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['has no preview', nightly, {}],
    ['has a preview without this job', nightly, { preview: preview([previewJob({ jobKey: INTRADAY })]) }],
    ['has a failed preview', nightly, { preview: served, previewFailed: true }],
    ['is off in config', job({ status: 'DISABLED_BY_CONFIG' }), { preview: served }],
  ])('is dead for a cron cycle that %s', (_, shown, extra) => {
    setup(shown, { editing: false, ...extra });
    expect(switchButton()).toBeDisabled();
  });

  it('switches back a sun-relative cycle with no preview at all', () => {
    setup(solarJob(), { editing: false, previewFailed: true });
    expect(switchButton()).toBeEnabled();
    expect(switchButton()).toHaveTextContent('Switch back to a fixed time…');
  });

  it.each([
    ['while editing', nightly, true],
    ['for a job that is not a cycle', DAILY, false],
    ['for a cycle on a fixed delay', job({ scheduleType: 'FIXED_DELAY', fixedDelayMs: 60000 }), false],
  ])('is not drawn %s', (_, shown, editing) => {
    setup(shown, { editing, preview: served });
    expect(screen.queryByTestId(/^switch-btn-/)).not.toBeInTheDocument();
  });
});

describe('the section', () => {
  const edit = () => screen.queryByTestId(/^edit-btn-/);

  it('draws the sun-relative rows, with a dash for a reference it has not been given', () => {
    setup(solarJob(), { editing: false });
    expect(screen.getByTestId(`schedule-kv-${NIGHTLY}`).textContent)
      .toMatch(/^Rule4h 15m before sunrise, never before 00:05 UKReference—Fallback cron0 0 1 \* \* \* \(UTC\) Daily at /);
  });

  it('says a sun-relative rule is incomplete', () => {
    setup(solarJob({ solarEvent: '' }), { editing: false });
    expect(screen.getByTestId(`solar-rule-${NIGHTLY}`)).toHaveTextContent('Sun-relative rule incomplete');
  });

  it.each([
    ['a cron job', DAILY, 'Schedule0 15 6,18 * * * Daily at 06:15, 18:15 UK time'],
    ['a fixed-delay job', pollingJob(), 'ScheduleEvery 5 minutes'],
  ])('draws one row for %s', (_, shown, text) => {
    setup(shown, { editing: false });
    expect(screen.getByTestId(`schedule-kv-${shown.jobKey}`).textContent).toBe(text);
  });

  it('refuses an unrecognised type, editing or not, with no Edit and no editor', () => {
    const odd = job({ jobKey: 'odd', scheduleType: '' });
    const { poll } = setup(odd, { editing: true });
    expect(screen.getByTestId('unrecognised-odd')).toHaveTextContent('Unrecognised schedule type: (none).');
    poll(odd, { editing: false });
    expect(edit()).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('offers no Edit for a job off in config, and one that opens the editor otherwise', () => {
    const { poll, onEditStart } = setup(job({ status: 'DISABLED_BY_CONFIG' }), { editing: false });
    expect(edit()).not.toBeInTheDocument();
    poll(job(), { editing: false });
    fireEvent.click(edit());
    expect(onEditStart).toHaveBeenCalledTimes(1);
  });
});
