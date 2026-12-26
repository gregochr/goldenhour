import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import StartRunPanel from '../components/runs/StartRunPanel.jsx';
import apiClient from '../api/axiosClient.js';

// The panel over the real API modules and the real aurora dialogs, with only the HTTP client faked: what each option
// puts on the wire.
vi.mock('../api/axiosClient.js', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ isAdmin: true, role: 'ADMIN' }) }));
vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: mockAurora, loading: false }) }));

let mockAurora;

const REGIONS = [{ id: 7, name: 'Cumbria', locationCount: 1 }, { id: 9, name: 'Ayrshire', locationCount: 3 }];
const LOCATIONS = [
  { name: 'Alnmouth', tideType: ['HIGH'], locationType: ['SEASCAPE'], region: { name: 'Northumberland' } },
  { name: 'Bamburgh', tideType: ['LOW'], locationType: ['LANDSCAPE'], region: { name: 'Northumberland' } },
];
const PREVIEW = {
  nights: [
    { date: '2026-03-23', label: 'Third', gScale: null, recommended: true, summary: 'Kp 5', eligibleLocations: 2 },
    { date: '2026-03-21', label: 'First', gScale: 'G2', recommended: true, summary: 'Kp 6', eligibleLocations: 2 },
  ],
};
const BUSY = 'A run is already in progress. Wait for it to finish.';

const onRunStarted = vi.fn();
const onFinished = vi.fn();
const onClose = vi.fn();

/** A lifted state object with every setter a spy, so which flag each option raises is visible. */
function liftedState(overrides = {}) {
  return {
    runningTide: false, setRunningTide: vi.fn(),
    runningBackfill: false, setRunningBackfill: vi.fn(),
    runningLightPollution: false, setRunningLightPollution: vi.fn(),
    runningBriefing: false, setRunningBriefing: vi.fn(),
    runningScheduledBatch: false, setRunningScheduledBatch: vi.fn(),
    runningJfdiBatch: false, setRunningJfdiBatch: vi.fn(),
    runStatus: null, setRunStatus: vi.fn(), taken: false, setTaken: vi.fn(),
    ...overrides,
  };
}

const FLAGS = ['setRunningTide', 'setRunningBackfill', 'setRunningLightPollution', 'setRunningBriefing',
  'setRunningScheduledBatch', 'setRunningJfdiBatch'];

const panel = (runState) => (
  <StartRunPanel onRunStarted={onRunStarted} onFinished={onFinished} onClose={onClose} runState={runState} />
);

const option = (key) => screen.getByTestId(`start-option-${key}`);
const press = () => act(async () => { fireEvent.click(screen.getByTestId('start-run-submit')); });

async function mount(runState) {
  const view = render(panel(runState));
  await act(async () => {});
  return view;
}

async function start(key) {
  fireEvent.click(option(key));
  await press();
}

beforeEach(() => {
  vi.resetAllMocks();
  mockAurora = null;
  apiClient.get.mockImplementation(async (url) => {
    if (url === '/api/admin/scheduler/regions' || url.endsWith('/regions')) return { data: REGIONS };
    if (url === '/api/aurora/forecast/preview') return { data: PREVIEW };
    return { data: LOCATIONS };
  });
  apiClient.post.mockResolvedValue({ data: {} });
});

const SIMPLE = [
  ['scheduled-batch', ['/api/admin/batches/submit-scheduled', { regionIds: null }], 'setRunningScheduledBatch',
    'Scheduled batch submission failed. Check the logs.'],
  ['jfdi-batch', ['/api/admin/batches/submit-jfdi', { regionIds: null }], 'setRunningJfdiBatch',
    'JFDI batch submission failed. Check the logs.'],
  ['briefing', ['/api/briefing/run'], 'setRunningBriefing', 'Briefing refresh failed. Check the logs.'],
  ['tide-data', ['/api/forecast/run/tide'], 'setRunningTide', 'Tide data refresh failed. Check the logs.'],
  ['tide-history', ['/api/forecast/run/tide/backfill'], 'setRunningBackfill', 'Tide backfill failed. Check the logs.'],
  ['light-pollution', ['/api/aurora/admin/enrich-bortle'], 'setRunningLightPollution',
    'Light pollution refresh failed.'],
];

describe('What each option puts on the wire', () => {
  it.each(SIMPLE)('%s sends one POST and raises and lowers its own flag only', async (key, request, flag) => {
    const state = liftedState();
    await mount(state);

    await start(key);

    expect(apiClient.post.mock.calls).toEqual([request]);
    expect(apiClient.put).not.toHaveBeenCalled();
    expect(state[flag].mock.calls).toEqual([[true], [false]]);
    FLAGS.filter((f) => f !== flag).forEach((f) => expect(state[f]).not.toHaveBeenCalled());
  });

  it.each(SIMPLE)('%s clears the status line before it sends, then shows its failure', async (key, request, flag, failure) => {
    apiClient.post.mockRejectedValue({ response: { status: 500 } });
    const state = liftedState();
    await mount(state);
    fireEvent.click(option(key));
    state.setRunStatus.mockClear();

    await press();

    expect(state.setRunStatus.mock.calls).toEqual([[null], [{ type: 'error', message: failure }]]);
    expect(state[flag].mock.calls).toEqual([[true], [false]]);
    expect(onFinished).not.toHaveBeenCalled();
    expect(onRunStarted).not.toHaveBeenCalled();
  });

  it.each(SIMPLE)('%s reads a 409 as busy', async (key) => {
    apiClient.post.mockRejectedValue({ response: { status: 409 } });
    const state = liftedState();
    await mount(state);

    await start(key);

    expect(state.setRunStatus).toHaveBeenLastCalledWith({ type: 'error', message: BUSY });
  });

  it('sends the chosen regions, in the order they were chosen, to either batch', async () => {
    await mount(liftedState());
    fireEvent.click(screen.getByTestId('batch-region-toggle-7').querySelector('input'));
    await press();
    fireEvent.click(option('jfdi-batch'));
    await press();

    expect(apiClient.post.mock.calls).toEqual([
      ['/api/admin/batches/submit-scheduled', { regionIds: [9] }],
      ['/api/admin/batches/submit-jfdi', { regionIds: [9] }],
    ]);
  });

  it('a batch whose every region was unticked and reticked sends null', async () => {
    await mount(liftedState());
    fireEvent.click(screen.getByTestId('batch-region-toggle-7').querySelector('input'));
    fireEvent.click(screen.getByTestId('batch-region-toggle-7').querySelector('input'));
    await press();

    expect(apiClient.post.mock.calls).toEqual([['/api/admin/batches/submit-scheduled', { regionIds: null }]]);
  });

  it('a briefing is still sent with the batch selection emptied', async () => {
    await mount(liftedState());
    fireEvent.click(screen.getByTestId('batch-region-toggle-all').querySelector('input'));

    await start('briefing');

    expect(apiClient.post.mock.calls).toEqual([['/api/briefing/run']]);
  });

  it('the aurora option sends no run until a night is run, then the nights sorted', async () => {
    apiClient.post.mockResolvedValue({ data: { nights: [{ locationsScored: 1 }], estimatedCost: '~$0.02' } });
    await mount(liftedState());
    await start('aurora-forecast');
    expect(apiClient.post).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(screen.getByTestId('aurora-modal-run')); });

    expect(apiClient.post.mock.calls).toEqual([['/api/aurora/forecast/run', { nights: ['2026-03-21', '2026-03-23'] }]]);
    expect(onFinished).toHaveBeenCalledWith('Aurora forecast complete: 1 night, 1 location scored. Cost: ~$0.02.');
    expect(screen.queryByTestId('aurora-forecast-modal')).toBeNull();
  });

  it.each([
    [{}, 'Aurora forecast complete: 0 nights, 0 locations scored. Cost: —.'],
    [{ nights: [{}, { locationsScored: 2 }], estimatedCost: '$1' },
      'Aurora forecast complete: 2 nights, 2 locations scored. Cost: $1.'],
  ])('words the aurora result %j', async (result, line) => {
    apiClient.post.mockResolvedValue({ data: result });
    await mount(liftedState());
    await start('aurora-forecast');

    await act(async () => { fireEvent.click(screen.getByTestId('aurora-modal-run')); });

    expect(onFinished).toHaveBeenCalledWith(line);
  });

  it('words a missing light pollution key', async () => {
    apiClient.post.mockRejectedValue({ response: { status: 400 } });
    const state = liftedState();
    await mount(state);
    await start('light-pollution');
    expect(state.setRunStatus).toHaveBeenLastCalledWith(
      { type: 'error', message: 'Light pollution API key not configured.' },
    );
  });
});

describe('While something is running', () => {
  const FLAG_NAMES = ['runningTide', 'runningBackfill', 'runningLightPollution', 'runningBriefing',
    'runningScheduledBatch', 'runningJfdiBatch'];

  it.each(FLAG_NAMES)('%s alone disables every option and a press sends nothing', async (flag) => {
    const state = liftedState({ [flag]: true });
    await mount(state);

    await press();

    expect(apiClient.post).not.toHaveBeenCalled();
    expect(state.setRunStatus).not.toHaveBeenCalled();
    expect(option('scheduled-batch')).toBeDisabled();
    expect(screen.getByTestId('start-run-submit')).toHaveAttribute('aria-disabled', 'true');
  });

  it.each(SIMPLE.map(([key]) => key))('%s chosen before the run began sends nothing', async (key) => {
    const view = await mount(liftedState());
    fireEvent.click(option(key));
    view.rerender(panel(liftedState({ runningTide: true })));

    await press();

    expect(apiClient.post).not.toHaveBeenCalled();
  });

  it('opens no aurora dialog for an option chosen before the run began', async () => {
    const view = await mount(liftedState());
    fireEvent.click(option('aurora-forecast'));
    view.rerender(panel(liftedState({ runningBriefing: true })));

    await press();

    expect(screen.queryByTestId('aurora-forecast-modal')).toBeNull();
  });

  it('sends one request for two presses, from the real state', async () => {
    let finish;
    apiClient.post.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await mount(undefined);

    await press();
    await press();

    expect(apiClient.post).toHaveBeenCalledTimes(1);
    await act(async () => { finish({ data: { jobRunId: 4 } }); });
    expect(onRunStarted).toHaveBeenCalledWith(4);
  });
});

describe('What the panel shows around the options', () => {
  it('counts the ticked regions and their locations in the footer, and marks "All" mixed', async () => {
    await mount(liftedState());
    expect(screen.getByTestId('start-run-scope').textContent).toBe('2 of 2 regions · 4 locations');
    fireEvent.click(screen.getByTestId('batch-region-toggle-9').querySelector('input'));
    expect(screen.getByTestId('start-run-scope').textContent).toBe('1 of 2 regions · 1 location');
    expect(screen.getByTestId('batch-region-toggle-all').querySelector('input').indeterminate).toBe(true);
  });

  it('keeps the unticked regions through a change of option', async () => {
    await mount(liftedState());
    fireEvent.click(screen.getByTestId('batch-region-toggle-9').querySelector('input'));
    fireEvent.click(option('briefing'));
    expect(screen.getByTestId('start-run-scope').textContent).toBe('');
    fireEvent.click(option('jfdi-batch'));
    expect(screen.getByTestId('batch-region-toggle-9').querySelector('input')).not.toBeChecked();
  });

  it('words the scope while the regions load, and controls it', async () => {
    apiClient.get.mockReturnValue(new Promise(() => {}));
    render(panel(undefined));

    const scope = screen.getByRole('group', { name: 'Scheduled batch scope' });
    expect(scope.textContent).toBe('Loading regions…');
    expect(option('scheduled-batch')).toHaveAttribute('aria-controls', scope.id);
    expect(option('jfdi-batch')).not.toHaveAttribute('aria-controls');
    expect(screen.getByTestId('start-run-scope').textContent).toBe('');
  });

  it('words an empty roster and failed loads exactly', async () => {
    apiClient.get.mockImplementation(async (url) => ({ data: url.endsWith('regions') ? [] : [] }));
    const view = await mount(liftedState());
    expect(screen.getByTestId('start-scope-scheduled-batch').textContent).toBe('Every region will run.');
    view.unmount();

    apiClient.get.mockRejectedValue(new Error('down'));
    await mount(liftedState());
    expect(screen.getByTestId('start-scope-error').textContent).toBe('Couldn\'t load regions; every region will run.');
    fireEvent.click(option('tide-history'));
    expect(screen.getByTestId('start-scope-error').textContent)
      .toBe('Couldn\'t load locations; the run will still start.');
  });

  it('reads the regions and locations once, however often it is drawn', async () => {
    const view = await mount(liftedState());
    view.rerender(panel(liftedState({ runningTide: true })));
    await act(async () => {});
    expect(apiClient.get).toHaveBeenCalledTimes(2);
  });

  it('reads neither list again when a region is ticked or unticked', async () => {
    await mount(liftedState());
    apiClient.get.mockClear();

    fireEvent.click(screen.getByTestId('batch-region-toggle-9').querySelector('input'));
    fireEvent.click(screen.getByTestId('batch-region-toggle-all').querySelector('input'));
    await act(async () => {});

    expect(apiClient.get).not.toHaveBeenCalled();
  });

  it('offers to clear a simulation only when the status says exactly true', async () => {
    mockAurora = { simulated: 'yes' };
    await mount(liftedState());

    fireEvent.click(screen.getByTestId('aurora-simulate-btn'));

    expect(screen.getByTestId('aurora-simulate-modal')).toBeInTheDocument();
    expect(screen.queryByTestId('simulate-clear-btn')).toBeNull();
  });

  it('words the status line by its type', async () => {
    const view = await mount(liftedState({ runStatus: { type: 'error', message: 'Bad.' } }));
    expect(screen.getByTestId('start-run-status-error').textContent).toBe('Bad.');
    expect(screen.getByTestId('start-run-status-ok').textContent).toBe('');
    view.rerender(panel(liftedState({ runStatus: { type: 'success', message: 'Good.' } })));
    expect(screen.getByTestId('start-run-status-error').textContent).toBe('');
    expect(screen.getByTestId('start-run-status-ok').textContent).toBe('Good.');
  });

  it('clears the status line when another option is chosen by key, and stops the key scrolling', async () => {
    const state = liftedState();
    await mount(state);

    const notPrevented = fireEvent.keyDown(option('scheduled-batch'), { key: 'ArrowDown' });

    expect(notPrevented).toBe(false);
    expect(state.setRunStatus.mock.calls).toEqual([[null]]);
  });

  it.each([
    [null, 'Off.', 'text-ink-3', 'Inject fake NOAA data for UI testing'],
    [{ simulated: false }, 'Off.', 'text-ink-3', 'Inject fake NOAA data for UI testing'],
    [{ simulated: true }, 'On.', 'text-caution', 'Simulation active — click to manage'],
  ])('draws the simulation row for %j', async (status, word, tone, title) => {
    mockAurora = status;
    await mount(liftedState());

    expect(screen.getByTestId('aurora-simulation-state').textContent).toBe(word);
    expect(screen.getByTestId('aurora-simulation-state')).toHaveClass(tone);
    expect(screen.getByTestId('aurora-simulate-btn')).toHaveAttribute('title', title);
    expect(screen.getByTestId('start-group-testing').textContent)
      .toContain('Injects fake NOAA data so the aurora UI can be tested.');
    fireEvent.click(screen.getByTestId('aurora-simulate-btn'));
    expect(screen.queryByTestId('simulate-clear-btn') !== null).toBe(status?.simulated === true);
  });

  it('puts the simulation\'s success into the status line and closes its dialog', async () => {
    const state = liftedState();
    await mount(state);
    fireEvent.click(screen.getByTestId('aurora-simulate-btn'));

    await act(async () => { fireEvent.click(screen.getByTestId('simulate-submit-btn')); });

    expect(state.setRunStatus).toHaveBeenCalledWith(
      { type: 'success', message: 'Simulation activated. The aurora banner will appear shortly.' },
    );
    expect(screen.queryByTestId('aurora-simulate-modal')).toBeNull();
  });

  it('closes either aurora dialog from its Cancel', async () => {
    await mount(liftedState());
    await start('aurora-forecast');
    fireEvent.click(screen.getByTestId('aurora-modal-cancel'));
    expect(screen.queryByTestId('aurora-forecast-modal')).toBeNull();
    fireEvent.click(screen.getByTestId('aurora-simulate-btn'));
    fireEvent.click(screen.getByTestId('simulate-cancel-btn'));
    expect(screen.queryByTestId('aurora-simulate-modal')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});
