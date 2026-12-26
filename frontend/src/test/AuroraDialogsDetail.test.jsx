import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import AuroraForecastModal from '../components/AuroraForecastModal.jsx';
import AuroraSimulateModal from '../components/AuroraSimulateModal.jsx';
import { getAuroraForecastPreview, runAuroraForecast, simulateAurora, clearSimulation } from '../api/auroraApi.js';

vi.mock('../api/auroraApi.js', () => ({
  getAuroraForecastPreview: vi.fn(), runAuroraForecast: vi.fn(), simulateAurora: vi.fn(), clearSimulation: vi.fn(),
}));

// The dialog shell has its own tests; here only what each dialog asks of it.
vi.mock('../components/shared/Modal.jsx', () => ({
  default: ({ label, back, bare, onClose, children, 'data-testid': testId }) => (
    <div aria-label={label} data-testid={testId} data-back={back} data-bare={String(bare)}>
      <button type="button" onClick={onClose}>shell-close</button>
      {children}
    </div>
  ),
}));

const NIGHTS = [
  { date: '2026-03-22', label: 'Second', gScale: 'G1', recommended: true, summary: 'Kp 5', eligibleLocations: 3 },
  { date: '2026-03-23', label: 'Third', gScale: null, recommended: false, summary: 'Quiet', eligibleLocations: 0 },
];

const onClose = vi.fn();
const onDone = vi.fn();
const settle = () => act(async () => {});
const click = (testId) => act(async () => { fireEvent.click(screen.getByTestId(testId)); });

function hanging() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

beforeEach(() => vi.resetAllMocks());

describe('The forecast dialog', () => {
  async function mount(preview = { nights: NIGHTS }) {
    getAuroraForecastPreview.mockResolvedValue(preview);
    const view = render(<AuroraForecastModal onClose={onClose} onComplete={onDone} />);
    await settle();
    return view;
  }

  it('names itself, heads itself and asks the shell to treat Back as Cancel', async () => {
    await mount();
    const modal = screen.getByTestId('aurora-forecast-modal');
    expect(modal).toHaveAttribute('aria-label', 'Aurora forecast night selector');
    expect(modal).toHaveAttribute('data-back', 'cancel');
    expect(modal).toHaveAttribute('data-bare', 'true');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('🌌 Aurora Forecast Run');
    expect(modal).toHaveTextContent(
      'Select which nights to generate aurora forecasts. Each night uses one Claude API call.',
    );
    fireEvent.click(screen.getByText('shell-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('draws a chosen recommended night, a chosen quiet night and an unchosen one differently', async () => {
    await mount();
    const second = screen.getByTestId('night-row-2026-03-22');
    const third = screen.getByTestId('night-row-2026-03-23');
    expect(second).toHaveClass('bg-astro/15', 'border-astro/50');
    expect(third).toHaveClass('bg-bg', 'border-edge', 'hover:bg-line/20');
    fireEvent.click(screen.getByTestId('night-checkbox-2026-03-23'));
    expect(third).toHaveClass('bg-line/30', 'border-edge');
    expect(third).not.toHaveClass('bg-astro/15');
    expect(screen.getByText('Second')).toHaveClass('text-astro-bright');
    expect(screen.getByText('Third')).toHaveClass('text-ink');
  });

  it('words each night line by line', async () => {
    await mount();
    expect(screen.getByTestId('night-row-2026-03-22').textContent).toBe('SecondG1Kp 5· 3 locations');
    expect(screen.getByTestId('night-row-2026-03-23').textContent).toBe('ThirdQuietNot recommended — quiet conditions');
  });

  it('titles the simulated mark, and only shows it for simulated data', async () => {
    const view = await mount({ simulated: true, nights: NIGHTS });
    expect(screen.getAllByTitle('Using simulated geomagnetic data')).toHaveLength(2);
    expect(screen.getByTestId('aurora-forecast-modal'))
      .toHaveTextContent('⚠️ Using simulated geomagnetic data. Weather and lunar data are real.');
    view.unmount();
    await mount({ simulated: 'yes', nights: NIGHTS });
    expect(screen.queryByTitle('Using simulated geomagnetic data')).toBeNull();
  });

  it('words one night in the singular', async () => {
    await mount({ nights: [NIGHTS[0]] });
    expect(screen.getByTestId('aurora-modal-cost').textContent).toBe('1 night selected · Est. cost: ~$0.01');
  });

  it('blocks Back, Cancel and Run while a run is out, and stays so after it succeeds', async () => {
    const run = hanging();
    runAuroraForecast.mockReturnValue(run.promise);
    await mount();

    await click('aurora-modal-run');
    await click('aurora-modal-run');

    expect(runAuroraForecast).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('aurora-forecast-modal')).toHaveAttribute('data-back', 'block');
    expect(screen.getByTestId('aurora-modal-run').textContent).toBe('⟳ Running…');
    expect(screen.getByTestId('aurora-modal-cancel')).toBeDisabled();
    await act(async () => { run.resolve({ nights: [] }); });
    expect(screen.getByTestId('aurora-modal-run')).toHaveAttribute('aria-disabled', 'true');
    expect(onDone.mock.invocationCallOrder[0]).toBeLessThan(onClose.mock.invocationCallOrder[0]);
  });

  it('after a failed run keeps the nights, offers Run again and clears the error on the retry', async () => {
    runAuroraForecast.mockRejectedValueOnce(new Error('boom'));
    await mount();
    await click('aurora-modal-run');
    expect(screen.getByTestId('aurora-modal-error').textContent)
      .toBe('Aurora forecast run failed. Check the logs for details.');
    expect(screen.getByTestId('night-row-2026-03-22')).toBeInTheDocument();
    expect(screen.getByTestId('aurora-modal-run')).toBeEnabled();
    expect(screen.getByTestId('aurora-modal-run').textContent).toBe('Run Forecast');
    expect(screen.getByTestId('aurora-modal-cancel')).toBeEnabled();
    runAuroraForecast.mockReturnValue(new Promise(() => {}));
    await click('aurora-modal-run');
    expect(screen.queryByTestId('aurora-modal-error')).toBeNull();
    expect(screen.getByTestId('night-row-2026-03-22')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('words a failed preview, with no loading line left', async () => {
    getAuroraForecastPreview.mockRejectedValue(new Error('down'));
    render(<AuroraForecastModal onClose={onClose} onComplete={onDone} />);
    expect(screen.queryByTestId('aurora-modal-error')).toBeNull();
    await settle();
    expect(screen.getByTestId('aurora-modal-error').textContent)
      .toBe('Failed to load aurora forecast preview. Please try again.');
    expect(screen.queryByText('Loading forecast preview…')).toBeNull();
    expect(screen.getByTestId('aurora-modal-run')).toBeDisabled();
  });

  it('drops the answer of a preview read that was cancelled and arrives late', async () => {
    const stale = hanging();
    getAuroraForecastPreview.mockReturnValueOnce(stale.promise).mockResolvedValue({ nights: [NIGHTS[0]] });
    render(<StrictMode><AuroraForecastModal onClose={onClose} onComplete={onDone} /></StrictMode>);
    await settle();

    await act(async () => { stale.resolve({ nights: [NIGHTS[1]] }); });

    expect(screen.getByTestId('night-checkbox-2026-03-22')).toBeChecked();
    expect(screen.queryByTestId('night-row-2026-03-23')).toBeNull();
  });

  it('reads the preview once, even when its callbacks change', async () => {
    const view = await mount();
    view.rerender(<AuroraForecastModal onClose={vi.fn()} onComplete={vi.fn()} />);
    await settle();
    expect(getAuroraForecastPreview).toHaveBeenCalledTimes(1);
  });
});

describe('The simulation dialog', () => {
  const mount = (isActive = true) => render(
    <AuroraSimulateModal isActive={isActive} onClose={onClose} onSuccess={onDone} />,
  );

  it('names and heads itself, with its copy', () => {
    mount();
    const modal = screen.getByTestId('aurora-simulate-modal');
    expect(modal).toHaveAttribute('aria-label', 'Aurora simulation controls');
    expect(modal).toHaveAttribute('data-back', 'cancel');
    expect(modal).toHaveAttribute('data-bare', 'true');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('🧪 Simulate Aurora Event');
    expect(modal).toHaveTextContent('Admin only. Injects fake NOAA data to test the aurora UI end-to-end.');
    expect(modal).toHaveTextContent('Quick presets:');
    expect(modal).toHaveTextContent('This activates the aurora banner and enables the Aurora forecast type. No Claude '
      + 'API calls are made until you manually run a Forecast Run.');
    expect(screen.queryByTestId('simulate-error')).toBeNull();
    fireEvent.click(screen.getByText('shell-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('labels each field and bounds only the Kp and OVATION inputs', () => {
    mount();
    const kp = screen.getByRole('spinbutton', { name: 'Kp index' });
    const ovation = screen.getByRole('spinbutton', { name: 'OVATION 55°N (%)' });
    const bz = screen.getByRole('spinbutton', { name: 'Solar wind Bz (nT)' });
    expect([kp.min, kp.max, kp.step]).toEqual(['0', '9', '0.5']);
    expect([ovation.min, ovation.max, ovation.step]).toEqual(['0', '100', '1']);
    expect([bz.hasAttribute('min'), bz.hasAttribute('max'), bz.step]).toEqual([false, false, '0.5']);
    const scale = screen.getByRole('combobox', { name: /G-Scale/ });
    expect([...scale.options].map((o) => [o.value, o.textContent])).toEqual([
      ['', '—'], ['G1', 'G1'], ['G2', 'G2'], ['G3', 'G3'], ['G4', 'G4'], ['G5', 'G5'],
    ]);
  });

  it('words the three presets', () => {
    mount();
    expect(['G2', 'G3', 'G5'].map((g) => screen.getByTestId(`simulate-preset-${g}`).textContent))
      .toEqual(['Moderate G2', 'Strong G3', 'Extreme G5']);
  });

  it('sends a fractional OVATION probability as typed', async () => {
    simulateAurora.mockReturnValue(new Promise(() => {}));
    mount();
    fireEvent.change(screen.getByTestId('simulate-ovation'), { target: { value: '33.5' } });
    await click('simulate-submit-btn');
    expect(simulateAurora.mock.calls[0][0].ovationProbability).toBe(33.5);
  });

  it('sends an emptied number as it parses', async () => {
    simulateAurora.mockReturnValue(new Promise(() => {}));
    mount();
    fireEvent.change(screen.getByTestId('simulate-bz'), { target: { value: '' } });
    await click('simulate-submit-btn');
    expect(simulateAurora.mock.calls).toEqual([[{ kp: 7, ovationProbability: 45, bzNanoTesla: NaN, gScale: 'G3' }]]);
  });

  it.each([
    ['simulate-submit-btn', simulateAurora, 'Activating…', 'Clear Simulation'],
    ['simulate-clear-btn', clearSimulation, 'Simulate', 'Clearing…'],
  ])('%s blocks Back and every button, sends once, and stays so after success', async (button, call, submit, clear) => {
    const run = hanging();
    call.mockReturnValue(run.promise);
    mount();

    await click(button);
    await click(button);

    expect(call).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('aurora-simulate-modal')).toHaveAttribute('data-back', 'block');
    expect(screen.getByTestId('simulate-submit-btn').textContent).toBe(submit);
    expect(screen.getByTestId('simulate-clear-btn').textContent).toBe(clear);
    ['simulate-submit-btn', 'simulate-clear-btn', 'simulate-cancel-btn']
      .forEach((id) => expect(screen.getByTestId(id)).toBeDisabled());
    await act(async () => { run.resolve({}); });
    expect(screen.getByTestId(button)).toBeDisabled();
    expect(onDone.mock.invocationCallOrder[0]).toBeLessThan(onClose.mock.invocationCallOrder[0]);
  });

  it('drops a failed simulate\'s error when a clear is tried, and back again', async () => {
    simulateAurora.mockRejectedValueOnce(new Error('boom'));
    clearSimulation.mockReturnValue(new Promise(() => {}));
    mount();
    await click('simulate-submit-btn');
    expect(screen.getByTestId('simulate-error')).toBeInTheDocument();
    expect(screen.getByTestId('simulate-cancel-btn')).toBeEnabled();
    expect(screen.getByTestId('simulate-submit-btn').textContent).toBe('Simulate');
    await click('simulate-clear-btn');
    expect(screen.queryByTestId('simulate-error')).toBeNull();
  });
});
