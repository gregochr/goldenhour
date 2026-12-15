import PropTypes from 'prop-types';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { ScheduleSwitchDialog, SolarEditForm } from '../components/SolarScheduleControls.jsx';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';

vi.mock('../api/schedulerApi.js', () => ({
  switchScheduleType: vi.fn(),
  updateJobSchedule: vi.fn(),
}));

import { switchScheduleType, updateJobSchedule } from '../api/schedulerApi.js';

const solarJob = {
  jobKey: 'near_term_batch_evaluation',
  displayName: 'Near-term',
  scheduleType: 'SOLAR_OFFSET',
  nextFireTime: null,
  solarEvent: 'SUNRISE',
  solarOffsetMinutes: 60,
  cronExpression: '0 0 6 * * *',
};

describe('ScheduleSwitchDialog Back mode', () => {
  let browser;
  beforeEach(() => {
    vi.resetAllMocks();
    browser = installBackBrowser();
  });
  afterEach(() => uninstallBackBrowser());

  it('Back cancels a dialog that has not been confirmed (it does not start out busy)', async () => {
    const onCancel = vi.fn();
    render(<ScheduleSwitchDialog job={solarJob} previewJob={null} cronWords="" onCancel={onCancel} onSwitched={vi.fn()} />);
    await browser.settle();
    await browser.back();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe('ScheduleSwitchDialog retry', () => {
  beforeEach(() => vi.resetAllMocks());

  it('clears the previous error as soon as a new confirm is sent', async () => {
    switchScheduleType.mockRejectedValueOnce({ response: { data: { error: 'First failure' } } });
    render(<ScheduleSwitchDialog job={solarJob} previewJob={null} cronWords="" onCancel={vi.fn()} onSwitched={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Switch to fixed time' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/^First failure$/);

    switchScheduleType.mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(screen.getByRole('button', { name: 'Switch to fixed time' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('SolarEditForm save', () => {
  const props = () => ({ job: solarJob, onCancel: vi.fn(), onSaved: vi.fn(), onPartial: vi.fn() });
  const cronBox = () => screen.getByRole('textbox', { name: /Fallback cron \(UTC\)/ });
  const typeCron = (value) => fireEvent.change(cronBox(), { target: { value } });

  beforeEach(() => vi.resetAllMocks());

  it('puts focus in the first field when it opens', () => {
    render(<SolarEditForm {...props()} />);
    expect(document.activeElement).toBe(screen.getByRole('slider'));
  });

  it('disables Save and the cron field while the request is in flight', async () => {
    updateJobSchedule.mockReturnValue(new Promise(() => {}));
    render(<SolarEditForm {...props()} />);
    typeCron('0 0 7 * * *');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await act(async () => {});
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(cronBox()).toBeDisabled();
    expect(updateJobSchedule).toHaveBeenCalledTimes(1);
  });

  it('enables Save and the cron field again after a successful save', async () => {
    updateJobSchedule.mockResolvedValue({});
    const p = props();
    render(<SolarEditForm {...p} />);
    typeCron('0 0 7 * * *');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await act(async () => {});
    expect(p.onSaved).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(cronBox()).toBeEnabled();
  });

  it('clears the previous error as soon as a new save is sent', async () => {
    updateJobSchedule.mockRejectedValueOnce({ response: { data: { error: 'Bad cron' } } });
    render(<SolarEditForm {...props()} />);
    typeCron('bad');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/^Bad cron$/);

    updateJobSchedule.mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

// A fresh load per case: the propTypes tables are built when the module is first evaluated and ignoreStatic skips
// them, so only a module loaded inside the test can see a changed table.
function reported(Component, props, label) {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  PropTypes.checkPropTypes(Component.propTypes, props, 'prop', label);
  const messages = spy.mock.calls.map((call) => call[0]);
  spy.mockRestore();
  return messages;
}

const badProps = (C, P) => ({
  ScheduleSwitchDialog: [C.ScheduleSwitchDialog, {
    job: { jobKey: 1, displayName: 2, scheduleType: 3, nextFireTime: 4 },
    previewJob: { solarEvent: 1, offsetMinutes: 'x', today: { fallback: 'x', fallbackReason: 1 } },
    cronWords: 1, onCancel: 1, onSwitched: 2,
  }],
  ScheduleSwitchDialogToday: [C.ScheduleSwitchDialog, {
    job: { jobKey: 'k' }, previewJob: { today: { fallback: 'x' } }, onCancel: () => {}, onSwitched: () => {},
  }],
  SolarEditForm: [C.SolarEditForm, {
    job: { jobKey: 1, solarEvent: 2, solarOffsetMinutes: 'x', cronExpression: 3 }, onCancel: 1, onSaved: 2, onPartial: 3,
  }],
  RuleFields: [P.RuleFields, { idPrefix: 1, event: 2, offset: 3, onEvent: 4, onOffset: 5, offsetError: 6 }],
  SwitchSummary: [P.SwitchSummary, { before: 1, after: 2, toCron: 'x' }],
  AlertLine: [P.AlertLine, { testId: 1, text: 2 }],
  CronField: [P.CronField, { jobKey: 1, cron: 2, disabled: 'x', onChange: 3 }],
  EditActions: [P.EditActions, { jobKey: 1, saveDisabled: 'x', onSave: 2, onCancel: 3 }],
});

const EXPECTED = {
  ScheduleSwitchDialog: {
    bad: [
      "Warning: Failed prop type: Invalid prop `job.jobKey` of type `number` supplied to `ScheduleSwitchDialog`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `previewJob.solarEvent` of type `number` supplied to `ScheduleSwitchDialog`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `cronWords` of type `number` supplied to `ScheduleSwitchDialog`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `onCancel` of type `number` supplied to `ScheduleSwitchDialog`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `onSwitched` of type `number` supplied to `ScheduleSwitchDialog`, expected `function`."
],
    empty: [
      "Warning: Failed prop type: The prop `job` is marked as required in `ScheduleSwitchDialogEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onCancel` is marked as required in `ScheduleSwitchDialogEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onSwitched` is marked as required in `ScheduleSwitchDialogEmpty`, but its value is `undefined`."
],
  },
  ScheduleSwitchDialogToday: {
    bad: [
      "Warning: Failed prop type: Invalid prop `previewJob.today.fallback` of type `string` supplied to `ScheduleSwitchDialogToday`, expected `boolean`."
],
    empty: [
      "Warning: Failed prop type: The prop `job` is marked as required in `ScheduleSwitchDialogTodayEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onCancel` is marked as required in `ScheduleSwitchDialogTodayEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onSwitched` is marked as required in `ScheduleSwitchDialogTodayEmpty`, but its value is `undefined`."
],
  },
  SolarEditForm: {
    bad: [
      "Warning: Failed prop type: Invalid prop `job.jobKey` of type `number` supplied to `SolarEditForm`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `onCancel` of type `number` supplied to `SolarEditForm`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `onSaved` of type `number` supplied to `SolarEditForm`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `onPartial` of type `number` supplied to `SolarEditForm`, expected `function`."
],
    empty: [
      "Warning: Failed prop type: The prop `job` is marked as required in `SolarEditFormEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onCancel` is marked as required in `SolarEditFormEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onSaved` is marked as required in `SolarEditFormEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onPartial` is marked as required in `SolarEditFormEmpty`, but its value is `undefined`."
],
  },
  RuleFields: {
    bad: [
      "Warning: Failed prop type: Invalid prop `idPrefix` of type `number` supplied to `RuleFields`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `event` of type `number` supplied to `RuleFields`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `offset` of type `number` supplied to `RuleFields`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `onEvent` of type `number` supplied to `RuleFields`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `onOffset` of type `number` supplied to `RuleFields`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `offsetError` of type `number` supplied to `RuleFields`, expected `string`."
],
    empty: [
      "Warning: Failed prop type: The prop `idPrefix` is marked as required in `RuleFieldsEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `event` is marked as required in `RuleFieldsEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `offset` is marked as required in `RuleFieldsEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onEvent` is marked as required in `RuleFieldsEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onOffset` is marked as required in `RuleFieldsEmpty`, but its value is `undefined`."
],
  },
  SwitchSummary: {
    bad: [
      "Warning: Failed prop type: Invalid prop `before` of type `number` supplied to `SwitchSummary`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `after` of type `number` supplied to `SwitchSummary`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `toCron` of type `string` supplied to `SwitchSummary`, expected `boolean`."
],
    empty: [
      "Warning: Failed prop type: The prop `before` is marked as required in `SwitchSummaryEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `after` is marked as required in `SwitchSummaryEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `toCron` is marked as required in `SwitchSummaryEmpty`, but its value is `undefined`."
],
  },
  AlertLine: {
    bad: [
      "Warning: Failed prop type: Invalid prop `testId` of type `number` supplied to `AlertLine`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `text` of type `number` supplied to `AlertLine`, expected `string`."
],
    empty: [
      "Warning: Failed prop type: The prop `testId` is marked as required in `AlertLineEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `text` is marked as required in `AlertLineEmpty`, but its value is `undefined`."
],
  },
  CronField: {
    bad: [
      "Warning: Failed prop type: Invalid prop `jobKey` of type `number` supplied to `CronField`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `cron` of type `number` supplied to `CronField`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `disabled` of type `string` supplied to `CronField`, expected `boolean`.",
      "Warning: Failed prop type: Invalid prop `onChange` of type `number` supplied to `CronField`, expected `function`."
],
    empty: [
      "Warning: Failed prop type: The prop `jobKey` is marked as required in `CronFieldEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `cron` is marked as required in `CronFieldEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `disabled` is marked as required in `CronFieldEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onChange` is marked as required in `CronFieldEmpty`, but its value is `undefined`."
],
  },
  EditActions: {
    bad: [
      "Warning: Failed prop type: Invalid prop `jobKey` of type `number` supplied to `EditActions`, expected `string`.",
      "Warning: Failed prop type: Invalid prop `saveDisabled` of type `string` supplied to `EditActions`, expected `boolean`.",
      "Warning: Failed prop type: Invalid prop `onSave` of type `number` supplied to `EditActions`, expected `function`.",
      "Warning: Failed prop type: Invalid prop `onCancel` of type `number` supplied to `EditActions`, expected `function`."
],
    empty: [
      "Warning: Failed prop type: The prop `jobKey` is marked as required in `EditActionsEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `saveDisabled` is marked as required in `EditActionsEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onSave` is marked as required in `EditActionsEmpty`, but its value is `undefined`.",
      "Warning: Failed prop type: The prop `onCancel` is marked as required in `EditActionsEmpty`, but its value is `undefined`."
],
  },
};

describe('Solar schedule controls prop contracts', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(Object.keys(EXPECTED))('%s reports exactly the wrong and the missing props', async (name) => {
    vi.resetModules();
    const C = await import('../components/SolarScheduleControls.jsx');
    const P = await import('../components/SolarScheduleControlsParts.jsx');
    const [Component, props] = badProps(C, P)[name];
    expect(reported(Component, props, name)).toEqual(EXPECTED[name].bad);
    expect(reported(Component, {}, `${name}Empty`)).toEqual(EXPECTED[name].empty);
  });
});
