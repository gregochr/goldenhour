import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import StartRunPanel, { useStartRunState } from '../components/runs/StartRunPanel.jsx';
import apiClient from '../api/axiosClient.js';
import { forgetRunAnswers, runAnswer } from '../utils/paidRuns.js';
import { UNANSWERED_START } from '../utils/startRunOptions.js';

// What a start button says to an admin who left the screen before it answered.
vi.mock('../api/axiosClient.js', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ isAdmin: true, role: 'ADMIN' }) }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: null, loading: false }) }));

const REFUSAL = 'A tide history backfill started at 14:05 is still going. Its results will arrive by themselves.';
const onFinished = vi.fn();
const onRunStarted = vi.fn();
let request;

const settle = () => act(async () => {});
const click = (testId) => act(async () => { fireEvent.click(screen.getByTestId(testId)); });
const answer = (data) => act(async () => { request.resolve({ data }); });
const refuse = (response) => act(async () => {
  request.reject(Object.assign(new Error('refused'), { response }));
});
const lose = () => act(async () => { request.reject({ code: 'ERR_NETWORK' }); });
const submit = () => screen.getByTestId('start-run-submit');
const said = () => screen.getByTestId('start-run-status').textContent;
const chosen = (key) => screen.getByTestId(`start-option-${key}`).getAttribute('aria-checked');

/** The panel as RunsView holds it: closing the panel leaves the view; leaving the screen unmounts both. */
function View() {
  const runState = useStartRunState();
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" data-testid="toggle-panel" onClick={() => setOpen((o) => !o)}>toggle</button>
      {open && (
        <StartRunPanel runState={runState} onRunStarted={onRunStarted} onFinished={onFinished} onClose={vi.fn()} />
      )}
    </>
  );
}

async function visit() {
  const view = render(<View />);
  await settle();
  return view;
}

/** Sends the option's run from a view, then leaves the screen. */
async function sendAndLeave(key) {
  const view = await visit();
  await click(`start-option-${key}`);
  await click('start-run-submit');
  view.unmount();
}

beforeEach(() => {
  vi.resetAllMocks();
  apiClient.get.mockImplementation(async (url) => (url === '/api/aurora/forecast/preview'
    ? { data: { nights: [{ date: '2026-03-21', label: 'N', recommended: true, eligibleLocations: 2 }] } }
    : { data: [] }));
  apiClient.post.mockImplementation(() => new Promise((resolve, reject) => { request = { resolve, reject }; }));
});

describe('Leaving Runs with a start out', () => {
  it('holds the button on return, and sends nothing more', async () => {
    await sendAndLeave('tide-history');

    await visit();

    expect(submit()).toHaveAttribute('aria-disabled', 'true');
    await click('start-run-submit');
    expect(apiClient.post).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['refused', () => refuse({ status: 409, data: { error: REFUSAL } }), REFUSAL],
    ['failed', () => refuse({ status: 500 }), 'Tide backfill failed. Check the logs.'],
    ['never answered', () => lose(), UNANSWERED_START],
    ['started', () => answer({ status: 'Tide backfill started' }), 'Tide backfill started'],
  ])('says once, by its own option, that the run %s while away', async (_, settleRun, line) => {
    await sendAndLeave('tide-history');
    await settleRun();

    const back = await visit();

    expect(said()).toBe(line);
    expect(chosen('tide-history')).toBe('true');
    expect(submit()).toHaveAttribute('aria-disabled', 'false');
    back.unmount();
    await visit();
    expect(said()).toBe('');
  });

  it('says a run that answers after the admin has come back', async () => {
    await sendAndLeave('tide-history');
    await visit();

    await refuse({ status: 500 });

    expect(said()).toBe('Tide backfill failed. Check the logs.');
    expect(chosen('tide-history')).toBe('true');
    expect(submit()).toHaveAttribute('aria-disabled', 'false');
  });

  it('says a run with a job run id that started while away', async () => {
    await sendAndLeave('light-pollution');
    await answer({ jobRunId: 7 });

    await visit();

    expect(said()).toBe('The run has started. Find it in Runs.');
  });

  it('keeps a failure for the panel the admin closed, without leaving the screen', async () => {
    await visit();
    await click('start-run-submit');
    await click('toggle-panel');
    await refuse({ status: 500 });

    await click('toggle-panel');

    expect(said()).toBe('Scheduled batch submission failed. Check the logs.');
  });

  it('says nothing to the next sign-in', async () => {
    await sendAndLeave('tide-history');
    forgetRunAnswers();
    await refuse({ status: 500 });
    await visit();

    expect(runAnswer()).toBeNull();
    expect(said()).toBe('');
  });
});

describe('Leaving the aurora forecast while its run is out', () => {
  const send = async () => {
    await click('start-option-aurora-forecast');
    await click('start-run-submit');
    await click('aurora-modal-run');
  };

  it.each([
    ['failed', () => refuse({ status: 500 }), 'Aurora forecast run failed. Check the logs for details.'],
    ['never answered', () => lose(), UNANSWERED_START],
    ['finished', () => answer({ nights: [] }), 'Aurora forecast complete: 0 nights, 0 locations scored. Cost: —.'],
  ])('says on return that it %s', async (_, settleRun, line) => {
    const view = await visit();
    await send();
    view.unmount();
    await settleRun();

    await visit();

    expect(said()).toBe(line);
    expect(chosen('aurora-forecast')).toBe('true');
  });

  it('keeps a failure for the panel that went with its dialog, the screen still up', async () => {
    await visit();
    await send();
    await click('toggle-panel');
    await refuse({ status: 500 });

    await click('toggle-panel');

    expect(said()).toBe('Aurora forecast run failed. Check the logs for details.');
  });
});
