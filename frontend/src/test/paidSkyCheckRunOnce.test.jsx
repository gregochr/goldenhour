import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import SkyEvalView from '../components/skyeval/SkyEvalView.jsx';
import { TAB_STORAGE_KEY } from '../utils/skyEval.js';
import { getSkyEvalOverview, startSkyEvalCheck } from '../api/skyRatingEvalApi';
import { getAvailableModels } from '../api/modelsApi';
import { AVAILABLE, overview } from './skyEvalFixtures.js';
import { pressEnter } from './heldKey.js';

vi.mock('../api/skyRatingEvalApi', () => ({ getSkyEvalOverview: vi.fn(), startSkyEvalCheck: vi.fn() }));
vi.mock('../api/modelsApi', () => ({ getAvailableModels: vi.fn() }));

const BUSY = 'A run is already in progress. Wait for it to finish.';

const settle = () => act(async () => {});
const click = (testId) => act(async () => { fireEvent.click(screen.getByTestId(testId)); });
const openButton = () => screen.getByTestId('sky-eval-open-check');

let request;
const answer = (value) => act(async () => { request.resolve(value); });
const refuse = (status) => act(async () => {
  request.reject(Object.assign(new Error('refused'), {
    response: { status, data: { error: 'A check of SONNET is already running.' } },
  }));
});

async function mount(wrap = (ui) => ui) {
  const view = render(wrap(<SkyEvalView />));
  await settle();
  return view;
}

/** Opens the panel and presses Run check, leaving the POST unanswered. */
async function runCheck(wrap) {
  const view = await mount(wrap);
  await click('sky-eval-open-check');
  await click('sky-eval-check-run');
  return view;
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  getSkyEvalOverview.mockResolvedValue({ data: overview() });
  getAvailableModels.mockResolvedValue(AVAILABLE);
  startSkyEvalCheck.mockImplementation(() => new Promise((resolve, reject) => { request = { resolve, reject }; }));
});

describe('Sky Eval left while its check is being started', () => {
  async function leaveAndReturn() {
    (await runCheck()).unmount();
    return mount();
  }

  it('shows Run disabled on return, and no second check can go out', async () => {
    await leaveAndReturn();

    expect(openButton()).toBeDisabled();
    await click('sky-eval-open-check');
    expect(screen.queryByTestId('sky-eval-check-run')).toBeNull();
    expect(startSkyEvalCheck).toHaveBeenCalledTimes(1);
  });

  it('offers Run again when the answer comes, and reads the overview for the new run', async () => {
    await leaveAndReturn();
    const reads = getSkyEvalOverview.mock.calls.length;

    await answer({ data: { runIds: [70] } });

    expect(openButton()).toBeEnabled();
    expect(getSkyEvalOverview).toHaveBeenCalledTimes(reads + 1);
  });

  it('offers Run again after a failed answer', async () => {
    await leaveAndReturn();

    await refuse(500);

    expect(openButton()).toBeEnabled();
  });

  it('writes no tab and reads nothing for an answer that lands with the view gone', async () => {
    (await runCheck()).unmount();
    const reads = getSkyEvalOverview.mock.calls.length;

    await answer({ data: { runIds: [70] } });

    expect(window.localStorage.getItem(TAB_STORAGE_KEY)).toBeNull();
    expect(getSkyEvalOverview).toHaveBeenCalledTimes(reads);
  });
});

describe('Sky Eval starting a check', () => {
  it('sends one check for two presses in the same tick', async () => {
    await mount();
    await click('sky-eval-open-check');
    const button = screen.getByTestId('sky-eval-check-run');

    act(() => {
      button.click();
      button.click();
    });

    expect(startSkyEvalCheck).toHaveBeenCalledTimes(1);
  });

  it('shows the sentence a 409 carries, which names the busy model', async () => {
    await runCheck();

    await refuse(409);

    expect(screen.getByTestId('sky-eval-check-error')).toHaveTextContent('A check of SONNET is already running.');
    expect(openButton()).toBeEnabled();
  });

  it('words a 409 with no sentence as busy', async () => {
    await runCheck();

    await act(async () => { request.reject({ response: { status: 409 } }); });

    expect(screen.getByTestId('sky-eval-check-error')).toHaveTextContent(BUSY);
  });

  it('sends one check for a held Enter through a quick failure, and another for a fresh press', async () => {
    startSkyEvalCheck.mockRejectedValue(new Error('refused'));
    await mount();
    await click('sky-eval-open-check');
    const button = () => screen.getByTestId('sky-eval-check-run');

    await pressEnter(button());
    await pressEnter(button(), { repeat: true });
    expect(startSkyEvalCheck).toHaveBeenCalledTimes(1);

    await pressEnter(button());
    expect(startSkyEvalCheck).toHaveBeenCalledTimes(2);
  });

  it('still shows the server sentence for any other failure', async () => {
    await runCheck();

    await refuse(500);

    expect(screen.getByTestId('sky-eval-check-error')).toHaveTextContent('A check of SONNET is already running.');
  });

  it('moves to Runs and reads the overview once under StrictMode', async () => {
    await runCheck((ui) => <StrictMode>{ui}</StrictMode>);
    const reads = getSkyEvalOverview.mock.calls.length;

    await answer({ data: { runIds: [70] } });

    expect(window.localStorage.getItem(TAB_STORAGE_KEY)).toBe('runs');
    expect(getSkyEvalOverview).toHaveBeenCalledTimes(reads + 1);
    expect(openButton()).toBeEnabled();
  });
});
