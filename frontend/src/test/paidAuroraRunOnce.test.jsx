import { StrictMode, useState } from 'react';
import PropTypes from 'prop-types';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import StartRunPanel, { useStartRunState } from '../components/runs/StartRunPanel.jsx';
import AuroraForecastModal from '../components/AuroraForecastModal.jsx';
import AuroraSimulateModal from '../components/AuroraSimulateModal.jsx';
import useStartRun from '../hooks/useStartRun.js';
import { getAuroraForecastPreview, runAuroraForecast, simulateAurora, clearSimulation } from '../api/auroraApi.js';
import { runBriefing } from '../api/briefingApi.js';
import { submitJfdiBatch } from '../api/batchApi';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import { pressEnter } from './heldKey.js';

vi.mock('../api/auroraApi.js', () => ({
  getAuroraForecastPreview: vi.fn(), runAuroraForecast: vi.fn(), simulateAurora: vi.fn(), clearSimulation: vi.fn(),
  enrichBortle: vi.fn(),
}));
vi.mock('../api/briefingApi.js', () => ({ runBriefing: vi.fn() }));
vi.mock('../api/batchApi', () => ({ getRegions: vi.fn().mockResolvedValue([]), submitScheduledBatch: vi.fn(), submitJfdiBatch: vi.fn() }));
vi.mock('../api/forecastApi', () => ({
  refreshTideData: vi.fn(), backfillTideData: vi.fn(), fetchLocations: vi.fn().mockResolvedValue([]),
}));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ isAdmin: true }) }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: null, loading: false }) }));

const BUSY = 'A run is already in progress. Wait for it to finish.';
const NIGHTS = [{
  date: '2026-03-22', label: 'Second', gScale: 'G1', recommended: true, summary: 'Kp 5', eligibleLocations: 3,
}];

const onFinished = vi.fn();
const onClose = vi.fn();
const start = () => screen.getByTestId('start-run-submit');
const settle = () => act(async () => {});
const scrim = (dialog) => click(`${dialog}-backdrop`);
const click = (testId) => act(async () => { fireEvent.click(screen.getByTestId(testId)); });

/** A request the test answers when it likes. */
function held(mock) {
  const request = {};
  mock.mockImplementation(() => new Promise((resolve, reject) => { Object.assign(request, { resolve, reject }); }));
  return request;
}

const answer = (request, value) => act(async () => { request.resolve(value); });
const refuse = (request, status) => act(async () => {
  request.reject(Object.assign(new Error('refused'), { response: { status } }));
});

/** The panel as RunsView holds it: the flags live above it, and the reader can close and reopen it. */
function View() {
  const runState = useStartRunState();
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" data-testid="toggle-panel" onClick={() => setOpen((o) => !o)}>toggle</button>
      {open && <StartRunPanel runState={runState} onRunStarted={vi.fn()} onFinished={onFinished} onClose={onClose} />}
    </>
  );
}

/** Opens the night selector from the panel and presses Run. */
async function runAurora() {
  await click('start-option-aurora-forecast');
  await click('start-run-submit');
  await click('aurora-modal-run');
}

/** Leaves the panel and comes back to it, with the aurora option chosen. */
async function leaveAndReturn() {
  await click('toggle-panel');
  await click('toggle-panel');
  await click('start-option-aurora-forecast');
}

function expectStartRefused() {
  expect(start()).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByTestId('start-run-status')).toHaveTextContent(BUSY);
}

function expectStartOffered() {
  expect(start()).toHaveAttribute('aria-disabled', 'false');
  expect(screen.getByTestId('start-run-status')).not.toHaveTextContent(BUSY);
}

beforeEach(() => {
  vi.clearAllMocks();
  getAuroraForecastPreview.mockResolvedValue({ nights: NIGHTS });
});

describe('The aurora forecast dialog while its run is out', () => {
  async function mountAndRun(wrap = (ui) => ui) {
    const request = held(runAuroraForecast);
    render(wrap(<AuroraForecastModal onClose={onClose} onComplete={onFinished} />));
    await settle();
    await click('aurora-modal-run');
    return request;
  }

  it('is not closed by a press on the scrim, which closes it once the run has failed', async () => {
    const request = await mountAndRun();

    await scrim('aurora-forecast-modal');
    expect(onClose).not.toHaveBeenCalled();

    await refuse(request, 500);
    await scrim('aurora-forecast-modal');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('is not closed by Escape', async () => {
    await mountAndRun();

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    expect(onClose).not.toHaveBeenCalled();
  });

  it('is not closed by Back', async () => {
    const browser = installBackBrowser();
    try {
      await mountAndRun();
      await browser.settle();

      await browser.back();

      expect(onClose).not.toHaveBeenCalled();
    } finally {
      uninstallBackBrowser();
    }
  });

  it('sends one run for two presses in the same tick', async () => {
    held(runAuroraForecast);
    render(<AuroraForecastModal onClose={onClose} onComplete={onFinished} />);
    await settle();
    const button = screen.getByTestId('aurora-modal-run');

    act(() => {
      button.click();
      button.click();
    });

    expect(runAuroraForecast).toHaveBeenCalledTimes(1);
  });

  it('words a 409 as busy', async () => {
    const request = await mountAndRun();

    await refuse(request, 409);

    expect(screen.getByTestId('aurora-modal-error')).toHaveTextContent(BUSY);
  });

  it('keeps the nights beside the error and keeps focus in the dialog', async () => {
    const request = held(runAuroraForecast);
    render(<AuroraForecastModal onClose={onClose} onComplete={onFinished} />);
    await settle();
    const button = screen.getByTestId('aurora-modal-run');
    button.focus();
    await click('aurora-modal-run');
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    // jsdom keeps focus on a disabled button where a browser drops it to the page, so the attribute is checked too.
    expect(button).not.toHaveAttribute('disabled');

    await refuse(request, 500);

    expect(screen.getByTestId('aurora-modal-error'))
      .toHaveTextContent('Aurora forecast run failed. Check the logs for details.');
    expect(screen.getByTestId('night-checkbox-2026-03-22')).toBeChecked();
    expect(button).toHaveFocus();
    await click('aurora-modal-run');
    expect(runAuroraForecast).toHaveBeenCalledTimes(2);
  });

  it('sends one run for a held Enter through a quick failure, and another for a fresh press', async () => {
    runAuroraForecast.mockRejectedValue(Object.assign(new Error('refused'), { response: { status: 500 } }));
    render(<AuroraForecastModal onClose={onClose} onComplete={onFinished} />);
    await settle();
    const button = screen.getByTestId('aurora-modal-run');

    await pressEnter(button);
    await pressEnter(button, { repeat: true });
    await pressEnter(button, { repeat: true });
    expect(runAuroraForecast).toHaveBeenCalledTimes(1);

    await pressEnter(button);
    expect(runAuroraForecast).toHaveBeenCalledTimes(2);
  });

  it('is not left stuck when what follows a run throws', async () => {
    const request = await mountAndRun();
    onFinished.mockImplementationOnce(() => { throw new Error('no banner'); });

    await answer(request, { nights: [] });

    expect(screen.getByTestId('aurora-modal-error')).toBeInTheDocument();
    expect(screen.getByTestId('aurora-modal-run')).not.toHaveAttribute('aria-disabled');
    await scrim('aurora-forecast-modal');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('runs once and frees the run under StrictMode', async () => {
    const request = await mountAndRun((ui) => <StrictMode>{ui}</StrictMode>);
    expect(runAuroraForecast).toHaveBeenCalledTimes(1);

    await answer(request, { nights: [] });

    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Start a run after the panel is left during an aurora run', () => {
  async function leaveDuringRun() {
    const request = held(runAuroraForecast);
    const view = render(<View />);
    await settle();
    await runAurora();
    await leaveAndReturn();
    return { request, view };
  }

  it('says nothing about a busy run while its own dialog is up', async () => {
    held(runAuroraForecast);
    render(<View />);
    await settle();

    await runAurora();

    expect(screen.getByTestId('aurora-forecast-modal')).toBeInTheDocument();
    expect(screen.getByTestId('start-run-status')).not.toHaveTextContent(BUSY);
    expect(start()).toHaveAttribute('aria-disabled', 'true');
  });

  it('refuses Start and says so, and opens no second dialog', async () => {
    await leaveDuringRun();

    expectStartRefused();
    await click('start-run-submit');

    expect(screen.queryByTestId('aurora-forecast-modal')).toBeNull();
    expect(runAuroraForecast).toHaveBeenCalledTimes(1);
  });

  it('still refuses after the whole view was left and opened again', async () => {
    const { view } = await leaveDuringRun();
    view.unmount();

    render(<View />);
    await settle();
    await click('start-option-aurora-forecast');

    expectStartRefused();
  });

  it.each([
    ['succeeds', (request) => answer(request, { nights: [] }), ''],
    ['fails', (request) => refuse(request, 500), 'Aurora forecast run failed. Check the logs for details.'],
    ['is refused', (request) => refuse(request, 409), BUSY],
  ])('offers Start again once the run %s, saying what came back', async (_, settleRun, said) => {
    const { request } = await leaveDuringRun();

    await settleRun(request);

    expect(start()).toHaveAttribute('aria-disabled', 'false');
    expect(screen.getByTestId('start-run-status').textContent).toBe(said);
  });

  it('offers Start again after an answer that came with nothing mounted', async () => {
    const { request, view } = await leaveDuringRun();
    view.unmount();

    await answer(request, { nights: [] });
    render(<View />);
    await settle();
    await click('start-option-aurora-forecast');

    expectStartOffered();
  });
});

describe('Start held down on the panel', () => {
  it('sends one request through a quick failure, and another for a fresh press', async () => {
    runBriefing.mockRejectedValue(new Error('refused'));
    render(<View />);
    await settle();
    await click('start-option-briefing');

    await pressEnter(start());
    await pressEnter(start(), { repeat: true });
    expect(runBriefing).toHaveBeenCalledTimes(1);

    await pressEnter(start());
    expect(runBriefing).toHaveBeenCalledTimes(2);
  });
});

describe('A JFDI batch refused while one is being sent', () => {
  it('shows the server sentence and offers Start again', async () => {
    submitJfdiBatch.mockRejectedValue(Object.assign(new Error('refused'), {
      response: { status: 409, data: { error: 'A JFDI batch is already being submitted.' } },
    }));
    const { result, statuses } = renderStartRun();

    await act(async () => { result.current.start('jfdi-batch', null); });
    await act(async () => { result.current.start('jfdi-batch', null); });

    expect(statuses.current).toEqual({ type: 'error', message: 'A JFDI batch is already being submitted.' });
    expect(submitJfdiBatch).toHaveBeenCalledTimes(2);
  });
});

describe('The simulate dialog while a request is out', () => {
  it.each([
    ['activating', simulateAurora, 'simulate-submit-btn'],
    ['clearing', clearSimulation, 'simulate-clear-btn'],
  ])('is not closed by the scrim while %s', async (_, mock, button) => {
    const request = held(mock);
    render(<AuroraSimulateModal isActive onClose={onClose} onSuccess={vi.fn()} />);
    await click(button);

    await scrim('aurora-simulate-modal');
    expect(onClose).not.toHaveBeenCalled();

    await refuse(request, 500);
    await scrim('aurora-simulate-modal');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('useStartRun', () => {
  afterEach(() => vi.clearAllMocks());

  it('sends one request for two starts in the same tick, and another once it has answered', async () => {
    const request = held(runBriefing);
    const { result } = renderStartRun();

    act(() => {
      result.current.start('briefing', null);
      result.current.start('briefing', null);
    });
    expect(runBriefing).toHaveBeenCalledTimes(1);

    await answer(request, { status: 'ok' });
    act(() => { result.current.start('briefing', null); });
    expect(runBriefing).toHaveBeenCalledTimes(2);
  });
});

/** The hook over real state, its result held for the test. */
function renderStartRun() {
  const result = { current: null };
  const statuses = { current: null };
  function Probe({ onReady }) {
    const runState = useStartRunState();
    onReady(useStartRun({ runState, onRunStarted: vi.fn(), onFinished: vi.fn() }), runState.runStatus);
    return null;
  }
  Probe.propTypes = { onReady: PropTypes.func.isRequired };
  render(<Probe onReady={(value, status) => { result.current = value; statuses.current = status; }} />);
  return { result, statuses };
}
