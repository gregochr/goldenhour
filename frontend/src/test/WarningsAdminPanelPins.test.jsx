/**
 * Pins for the Operations warnings panel that must hold however its markup is split: what survives a failed
 * reload, exactly what each press sends, the validation edges, and which nodes stay put across a refresh.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import { getWarningsStatus, simulateWarning } from '../api/warningsAdminApi.js';
import WarningsAdminPanel from '../components/WarningsAdminPanel.jsx';
import { deferred } from './askFixtures.js';

vi.mock('../api/warningsAdminApi.js', () => ({
  getWarningsStatus: vi.fn(),
  simulateWarning: vi.fn(),
}));

const STATUS = {
  enabled: true,
  apiKeyConfigured: true,
  feedUrlConfigured: false,
  lastAttempt: {
    at: '2026-11-17T09:00:00Z',
    succeeded: true,
    failureReason: null,
    feedEntries: 4,
    stored: 5,
    alreadyStored: 6,
    goneSkipped: 7,
    malformedSkipped: 8,
  },
  lastSuccessAt: '2026-06-17T09:30:00Z',
  stale: false,
  storedVersions: 9,
  simulatedVersions: 10,
  unknownTypes: { TORNADO: 3, HAIL: 1 },
  activeWarnings: [],
};

const WARNING = {
  warningId: 'W-1',
  warningVersion: '2.0',
  level: 'Red',
  weatherTypes: ['SNOW'],
  headline: null,
  validTo: null,
  upgradedFrom: null,
  locationIds: undefined,
  simulated: false,
};

const value = (label) => screen.getByLabelText(label).value;
const fill = (label, v) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
const press = (testId) => fireEvent.click(screen.getByTestId(testId));
const fillPlace = () => {
  fill('Latitude', '54.5');
  fill('Longitude', '-2.2');
};

async function open() {
  const view = render(<WarningsAdminPanel />);
  await screen.findByTestId('warnings-simulate-form');
  return view;
}

/** The status read fails once, so the panel swaps to the error view, and Retry brings it back. */
async function failOneReloadThenRetry(trigger) {
  getWarningsStatus.mockRejectedValueOnce(new Error('down'));
  trigger();
  await screen.findByTestId('warnings-admin-error');
  expect(screen.queryByTestId('warnings-simulate-form')).toBeNull();
  press('warnings-admin-retry');
  await screen.findByTestId('warnings-simulate-form');
}

describe('WarningsAdminPanel pins', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getWarningsStatus.mockResolvedValue(STATUS);
  });

  it('keeps every typed field and the Created note when the reload after a simulate fails and is retried', async () => {
    simulateWarning.mockResolvedValue({ warningId: 'SIM-9' });
    await open();
    fireEvent.change(screen.getByLabelText('Level'), { target: { value: 'Yellow' } });
    fill(/Weather types/, 'fog');
    fillPlace();
    fill(/Valid for/, '24');
    fill(/Headline/, 'Thick fog');

    await failOneReloadThenRetry(() => press('warnings-simulate-submit'));

    expect(value('Level')).toBe('Yellow');
    expect(value(/Weather types/)).toBe('fog');
    expect(value('Latitude')).toBe('54.5');
    expect(value('Longitude')).toBe('-2.2');
    expect(value(/Valid for/)).toBe('24');
    expect(value(/Headline/)).toBe('Thick fog');
    expect(screen.getByTestId('warnings-simulate-done')).toHaveTextContent('Created SIM-9');
    expect(simulateWarning).toHaveBeenCalledTimes(1);
  });

  it('keeps typed text and a validation message across a failed Refresh and Retry', async () => {
    await open();
    fill(/Headline/, 'half typed');
    press('warnings-simulate-submit');
    expect(screen.getByTestId('warnings-simulate-error')).toHaveTextContent('Latitude');

    await failOneReloadThenRetry(() => press('warnings-admin-refresh'));

    expect(value(/Headline/)).toBe('half typed');
    expect(screen.getByTestId('warnings-simulate-error')).toHaveTextContent('Latitude');
  });

  it('stays busy across a failed reload, and sends one request per press', async () => {
    const pending = deferred();
    simulateWarning.mockReturnValue(pending.promise);
    await open();
    fillPlace();
    press('warnings-simulate-submit');
    expect(screen.getByTestId('warnings-simulate-submit')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('warnings-simulate-submit')).toHaveTextContent('Simulating…');
    press('warnings-simulate-submit');
    expect(simulateWarning).toHaveBeenCalledTimes(1);

    await failOneReloadThenRetry(() => press('warnings-admin-refresh'));

    expect(screen.getByTestId('warnings-simulate-submit')).toHaveAttribute('aria-disabled', 'true');
    await act(async () => pending.resolve({ warningId: 'SIM-2' }));
    expect(screen.getByTestId('warnings-simulate-submit')).not.toHaveAttribute('aria-disabled');
    expect(screen.getByTestId('warnings-simulate-submit')).toHaveTextContent('Simulate warning');
    expect(screen.getByTestId('warnings-simulate-done')).toHaveTextContent('SIM-2');
  });

  it('is free to press again after a refusal', async () => {
    simulateWarning.mockRejectedValue(new Error('500'));
    await open();
    fillPlace();
    press('warnings-simulate-submit');
    await screen.findByTestId('warnings-simulate-error');
    expect(screen.getByTestId('warnings-simulate-submit')).not.toHaveAttribute('aria-disabled');
    press('warnings-simulate-submit');
    await screen.findByTestId('warnings-simulate-error');
    expect(simulateWarning).toHaveBeenCalledTimes(2);
    expect(getWarningsStatus).toHaveBeenCalledTimes(1);
  });

  it('clears the old Created note on an invalid press, and the old message on a valid one', async () => {
    const second = deferred();
    simulateWarning.mockResolvedValueOnce({ warningId: 'SIM-1' }).mockReturnValueOnce(second.promise);
    await open();
    fillPlace();
    press('warnings-simulate-submit');
    await screen.findByTestId('warnings-simulate-done');
    fill(/Valid for/, '100');
    press('warnings-simulate-submit');
    expect(screen.queryByTestId('warnings-simulate-done')).toBeNull();
    expect(screen.getByTestId('warnings-simulate-error')).toHaveTextContent('Duration');
    fill(/Valid for/, '2');
    press('warnings-simulate-submit');
    expect(screen.queryByTestId('warnings-simulate-error')).toBeNull();
    await act(async () => second.resolve({ warningId: 'SIM-3' }));
  });

  it('stops the form submitting the page', async () => {
    await open();
    expect(fireEvent.submit(screen.getByTestId('warnings-simulate-form'))).toBe(false);
  });

  it.each([
    ['90', '180', '72'],
    ['-90', '-180', '1'],
  ])('accepts the edge values %s, %s for %s hours', async (lat, lon, hours) => {
    simulateWarning.mockResolvedValue({ warningId: 'SIM-1' });
    await open();
    fill('Latitude', lat);
    fill('Longitude', lon);
    fill(/Valid for/, hours);
    press('warnings-simulate-submit');
    await screen.findByTestId('warnings-simulate-done');
    expect(simulateWarning).toHaveBeenCalledWith({
      level: 'Amber',
      weatherTypes: ['WIND'],
      headline: undefined,
      durationHours: Number(hours),
      latitude: Number(lat),
      longitude: Number(lon),
    });
  });

  it.each([
    ['90.5', '0', '6', 'Latitude must be a number between -90 and 90'],
    ['0', '-180.5', '6', 'Longitude must be a number between -180 and 180'],
    ['0', 'east', '6', 'Longitude must be a number between -180 and 180'],
    ['0', '0', '73', 'Duration must be a whole number of hours between 1 and 72'],
    ['0', '0', '1.5', 'Duration must be a whole number of hours between 1 and 72'],
    ['', '0', '6', 'Latitude must be a number between -90 and 90'],
  ])('refuses lat %j, lon %j, hours %j', async (lat, lon, hours, message) => {
    await open();
    fill('Latitude', lat);
    fill('Longitude', lon);
    fill(/Valid for/, hours);
    press('warnings-simulate-submit');
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(simulateWarning).not.toHaveBeenCalled();
  });

  it('lays out the four sections in order, each labelled by its own heading', async () => {
    await open();
    const panel = screen.getByTestId('warnings-admin-panel');
    const sections = [...panel.children];
    expect(sections.map((s) => s.tagName)).toEqual(['SECTION', 'SECTION', 'SECTION', 'SECTION']);
    expect(sections.map((s) => document.getElementById(s.getAttribute('aria-labelledby')).textContent)).toEqual([
      'Ingest', 'Unknown weather types', 'Warnings in force (0)', 'Simulate a warning',
    ]);
    expect(sections.map((s) => s.querySelector('h3').id)).toEqual(sections.map((s) => s.getAttribute('aria-labelledby')));
  });

  it('lists every ingest row, in order, with its own value', async () => {
    await open();
    const list = screen.getByTestId('warnings-admin-ingest-list');
    const rows = [...list.querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextElementSibling.textContent]);
    expect(rows).toEqual([
      ['State', 'On and polling'],
      ['Feature flag', 'On'],
      ['API key', 'Set'],
      ['Feed URL', 'Not set'],
      ['Last checked', '17 Nov, 09:00'],
      ['Last success', '17 Jun, 10:30'],
      ['Freshness', 'Fresh'],
      ['Failure reason', '—'],
      ['Feed entries', '4'],
      ['Stored last poll', '5'],
      ['Already held', '6'],
      ['Gone (404/410)', '7'],
      ['Malformed', '8'],
      ['Stored versions', '9'],
      ['Simulated versions', '10'],
    ]);
    expect(screen.getByText(/The poll record resets when the app restarts/)).toBeInTheDocument();
  });

  it.each([
    ['NOT_CONFIGURED', 'Not configured (no API key, so the Met Office is not called)'],
    ['RATE_LIMITED', 'Rate limited by the Met Office'],
    ['UNREACHABLE', 'Feed unreachable'],
    ['MALFORMED_FEED', 'Feed could not be read'],
    [null, '—'],
  ])('words the failure reason %s', async (reason, words) => {
    getWarningsStatus.mockResolvedValue({
      ...STATUS,
      lastAttempt: { at: '2026-11-17T09:00:00Z', succeeded: false, failureReason: reason },
    });
    await open();
    expect(screen.getByTestId('warnings-admin-failure')).toHaveTextContent(words);
  });

  it('lists unknown types in the order served', async () => {
    await open();
    const items = within(screen.getByTestId('warnings-admin-unknown-list')).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['TORNADO seen 3', 'HAIL seen 1']);
  });

  it('draws two versions of one warning, each with an end and cover count it was not given', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    getWarningsStatus.mockResolvedValue({
      ...STATUS,
      activeWarnings: [WARNING, { ...WARNING, warningVersion: '3.0', weatherTypes: undefined }],
    });
    await open();
    expect(screen.getByRole('heading', { name: 'Warnings in force (2)' })).toBeInTheDocument();
    const rows = screen.getAllByTestId('warnings-admin-warning-W-1');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('W-1 v2.0 · Red');
    expect(rows[1]).toHaveTextContent('W-1 v3.0 · Red');
    expect(rows[0].textContent).toContain('Until — · covers 0 enabled places');
    expect(rows[0].querySelectorAll('p')).toHaveLength(3);
    expect(rows[0].children[1]).toHaveTextContent('SNOW');
    expect(rows[1].children[1]).toHaveTextContent('—');
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it('keeps the form nodes, their text and focus when a Refresh succeeds', async () => {
    await open();
    const headline = screen.getByLabelText(/Headline/);
    fill(/Headline/, 'still here');
    headline.focus();
    const refresh = screen.getByTestId('warnings-admin-refresh');
    getWarningsStatus.mockResolvedValueOnce({ ...STATUS, storedVersions: 99 });
    press('warnings-admin-refresh');
    await screen.findByText('99');
    expect(screen.getByLabelText(/Headline/)).toBe(headline);
    expect(headline).toHaveValue('still here');
    expect(headline).toHaveFocus();
    expect(screen.getByTestId('warnings-admin-refresh')).toBe(refresh);
  });

  it('shows the Created note before the reload ends, and holds the button until it does', async () => {
    const reload = deferred();
    simulateWarning.mockResolvedValue({ warningId: 'SIM-4' });
    await open();
    fillPlace();
    getWarningsStatus.mockReturnValueOnce(reload.promise);
    await act(async () => press('warnings-simulate-submit'));
    expect(screen.getByTestId('warnings-simulate-done')).toHaveTextContent('Created SIM-4');
    expect(screen.getByTestId('warnings-simulate-done')).toHaveAttribute('role', 'status');
    expect(screen.getByTestId('warnings-simulate-submit')).toHaveAttribute('aria-disabled', 'true');
    await act(async () => reload.resolve(STATUS));
    expect(screen.getByTestId('warnings-simulate-submit')).not.toHaveAttribute('aria-disabled');
  });

  it('announces a failed load as an alert', async () => {
    getWarningsStatus.mockRejectedValue(new Error('down'));
    render(<WarningsAdminPanel />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load the warnings status');
  });

  it('asks a phone for a decimal keypad for the latitude', async () => {
    await open();
    expect(screen.getByLabelText('Latitude')).toHaveAttribute('inputmode', 'decimal');
  });

  it('reads the status once on opening', async () => {
    await open();
    expect(getWarningsStatus).toHaveBeenCalledTimes(1);
  });

  it.each(['Latitude', 'Longitude'])('does not read a %s of only spaces as zero', async (label) => {
    await open();
    fillPlace();
    fill(label, '   ');
    await act(async () => press('warnings-simulate-submit'));
    expect(screen.getByTestId('warnings-simulate-error')).toHaveTextContent(`${label} must be a number`);
    expect(simulateWarning).not.toHaveBeenCalled();
  });

  it('sends one warning for two presses in the same instant', async () => {
    simulateWarning.mockReturnValue(new Promise(() => {}));
    await open();
    fillPlace();
    const button = screen.getByTestId('warnings-simulate-submit');
    act(() => {
      button.click();
      button.click();
    });
    expect(simulateWarning).toHaveBeenCalledTimes(1);
  });

  it('leaves the pressed Simulate button focusable while it sends, and lets the next send through', async () => {
    simulateWarning.mockResolvedValue({ warningId: 'SIM-1' });
    await open();
    fillPlace();
    const button = screen.getByTestId('warnings-simulate-submit');
    await act(async () => press('warnings-simulate-submit'));
    expect(button).not.toHaveAttribute('disabled');
    await act(async () => press('warnings-simulate-submit'));
    expect(simulateWarning).toHaveBeenCalledTimes(2);
  });

  it.each(['warnings-admin-refresh', 'warnings-simulate-submit'])(
    'keeps focus in the panel when the reload after %s fails and Retry mends it', async (testId) => {
      simulateWarning.mockResolvedValue({ warningId: 'SIM-1' });
      await open();
      fillPlace();
      getWarningsStatus.mockRejectedValueOnce(new Error('down'));
      screen.getByTestId(testId).focus();
      await act(async () => press(testId));
      expect(screen.getByTestId('warnings-admin-retry')).toHaveFocus();
      await act(async () => press('warnings-admin-retry'));
      expect(screen.getByTestId('warnings-admin-refresh')).toHaveFocus();
    },
  );

  it('does not take focus for a reload pressed with focus elsewhere', async () => {
    await open();
    getWarningsStatus.mockRejectedValueOnce(new Error('down'));
    await act(async () => press('warnings-admin-refresh'));
    expect(document.body).toHaveFocus();
  });

  it('takes focus to Retry when Enter in a box is followed by a reload that fails', async () => {
    simulateWarning.mockResolvedValue({ warningId: 'SIM-1' });
    await open();
    fillPlace();
    getWarningsStatus.mockRejectedValueOnce(new Error('down'));
    screen.getByLabelText('Latitude').focus();
    await act(async () => fireEvent.submit(screen.getByTestId('warnings-simulate-form')));
    expect(screen.getByTestId('warnings-admin-retry')).toHaveFocus();
  });

  it('leaves focus on a control the reader moved to while the reload was out', async () => {
    const outside = document.body.appendChild(document.createElement('button'));
    await open();
    const reload = deferred();
    getWarningsStatus.mockReturnValueOnce(reload.promise);
    screen.getByTestId('warnings-admin-refresh').focus();
    fireEvent.click(screen.getByTestId('warnings-admin-refresh'));
    outside.focus();
    await act(async () => reload.reject(new Error('down')));
    expect(outside).toHaveFocus();
    outside.remove();
  });

  it('leaves focus on the page when the reader clicked away while the reload was out', async () => {
    await open();
    const reload = deferred();
    getWarningsStatus.mockReturnValueOnce(reload.promise);
    screen.getByTestId('warnings-admin-refresh').focus();
    fireEvent.click(screen.getByTestId('warnings-admin-refresh'));
    document.activeElement.blur();
    await act(async () => reload.reject(new Error('down')));
    expect(document.body).toHaveFocus();
  });

  it('takes focus to Retry when the reader came back to the panel while the reload was out', async () => {
    await open();
    const reload = deferred();
    getWarningsStatus.mockReturnValueOnce(reload.promise);
    press('warnings-admin-refresh');
    screen.getByLabelText('Longitude').focus();
    await act(async () => reload.reject(new Error('down')));
    expect(screen.getByTestId('warnings-admin-retry')).toHaveFocus();
  });

  it('moves focus without scrolling', async () => {
    await open();
    getWarningsStatus.mockRejectedValueOnce(new Error('down'));
    screen.getByTestId('warnings-admin-refresh').focus();
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    await act(async () => press('warnings-admin-refresh'));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    focus.mockRestore();
  });

  it('shows no hover and no pointer on the Simulate button while it is busy', async () => {
    await open();
    expect(screen.getByTestId('warnings-simulate-submit'))
      .toHaveClass('aria-disabled:cursor-not-allowed', 'aria-disabled:hover:border-edge');
  });
});
