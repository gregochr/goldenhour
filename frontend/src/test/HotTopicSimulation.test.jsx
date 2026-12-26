import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { deferred } from './askFixtures.js';

vi.mock('../api/hotTopicSimulationApi.js', () => ({
  getSimulationState: vi.fn(),
  toggleSimulation: vi.fn(),
  toggleTopicType: vi.fn(),
}));

import { getSimulationState, toggleSimulation, toggleTopicType } from '../api/hotTopicSimulationApi.js';
import HotTopicSimulation from '../components/HotTopicSimulation.jsx';

const state = (enabled, actives) => ({
  enabled,
  types: [
    { type: 'KING_TIDE', label: 'King tide', active: actives[0] },
    { type: 'AURORA', label: 'Aurora', active: actives[1] },
    { type: 'ECLIPSE', label: 'Eclipse', active: actives[2] },
  ],
});

describe('HotTopicSimulation', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows Loading until the state arrives', () => {
    getSimulationState.mockReturnValue(new Promise(() => {}));
    render(<HotTopicSimulation />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('shows an error when the state cannot be loaded', async () => {
    getSimulationState.mockRejectedValue(new Error('x'));
    render(<HotTopicSimulation />);
    expect(await screen.findByText('Failed to load simulation state')).toBeInTheDocument();
    expect(screen.queryByTestId('simulation-master-toggle')).toBeNull();
  });

  it('when off, says how many topics are selected and hides the tab hint', async () => {
    getSimulationState.mockResolvedValue(state(false, [true, false, true]));
    render(<HotTopicSimulation />);
    expect(await screen.findByTestId('simulation-master-toggle')).toHaveTextContent('Off');
    expect(screen.getByText('2 of 3 topics selected — toggle ON to activate')).toBeInTheDocument();
    expect(screen.queryByText(/Scroll up to This week/)).toBeNull();
    expect(screen.getByTestId('simulation-checkbox-KING_TIDE')).toBeChecked();
    expect(screen.getByTestId('simulation-checkbox-AURORA')).not.toBeChecked();
  });

  it('makes the toggle and the checkbox rows 44px tap targets on a phone', async () => {
    getSimulationState.mockResolvedValue(state(true, [true, false, false]));
    render(<HotTopicSimulation />);
    expect(await screen.findByTestId('simulation-master-toggle')).toHaveClass('max-[639px]:min-h-11');
    expect(screen.getByTestId('simulation-type-AURORA')).toHaveClass('max-[639px]:min-h-11');
    expect(screen.getByTestId('simulation-checkbox-AURORA')).toHaveClass('max-[639px]:size-5');
  });

  it('when on, says what is being simulated and shows the tab hint', async () => {
    getSimulationState.mockResolvedValue(state(true, [true, false, false]));
    render(<HotTopicSimulation />);
    expect(await screen.findByTestId('simulation-master-toggle')).toHaveTextContent('On');
    expect(screen.getByText('Simulating 1 of 3 topics')).toBeInTheDocument();
    expect(screen.getByText('Scroll up to This week to see the pills')).toBeInTheDocument();
  });

  it('the master toggle adopts the server state it returns', async () => {
    getSimulationState.mockResolvedValue(state(false, [true, true, true]));
    toggleSimulation.mockResolvedValue(state(true, [true, true, true]));
    render(<HotTopicSimulation />);
    fireEvent.click(await screen.findByTestId('simulation-master-toggle'));
    expect(await screen.findByText('Simulating 3 of 3 topics')).toBeInTheDocument();
    expect(toggleSimulation).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('simulation-master-toggle')).toHaveTextContent('On');
  });

  it('a failed master toggle says so and leaves the panel', async () => {
    getSimulationState.mockResolvedValue(state(false, [true, true, true]));
    toggleSimulation.mockRejectedValue(new Error('x'));
    render(<HotTopicSimulation />);
    fireEvent.click(await screen.findByTestId('simulation-master-toggle'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to toggle simulation');
    expect(screen.getByTestId('simulation-master-toggle')).toHaveTextContent('Off');
  });

  it('shows what the server holds when a switch is applied but its answer is lost', async () => {
    getSimulationState.mockResolvedValueOnce(state(false, [false, false, false]))
      .mockResolvedValue(state(true, [false, false, false]));
    toggleSimulation.mockRejectedValue(new Error('lost'));
    render(<HotTopicSimulation />);
    fireEvent.click(await screen.findByTestId('simulation-master-toggle'));
    expect(await screen.findByText('Simulating 0 of 3 topics')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to toggle simulation');
  });

  it('reads again after a press that fails while the read after two others is still out', async () => {
    const read = deferred();
    getSimulationState.mockResolvedValueOnce(state(false, [false, false, false]))
      .mockReturnValueOnce(read.promise)
      .mockResolvedValue(state(true, [false, false, false]));
    toggleSimulation.mockResolvedValueOnce(state(true, [false, false, false]))
      .mockResolvedValueOnce(state(false, [false, false, false]))
      .mockRejectedValue(new Error('lost'));
    render(<HotTopicSimulation />);
    const master = await screen.findByTestId('simulation-master-toggle');
    await act(async () => {
      fireEvent.click(master);
      fireEvent.click(master);
    });
    await act(async () => fireEvent.click(master));
    await act(async () => read.resolve(state(false, [false, false, false])));
    expect(master).toHaveTextContent('On');
    expect(getSimulationState).toHaveBeenCalledTimes(3);
  });

  it('says a failed topic switch beside its own row, and keeps the row named by its topic', async () => {
    getSimulationState.mockResolvedValue(state(true, [true, false, false]));
    toggleTopicType.mockRejectedValue(new Error('x'));
    render(<HotTopicSimulation />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Eclipse' }));
    const alert = await screen.findByRole('alert');
    expect(screen.getByTestId('simulation-type-ECLIPSE')).toContainElement(alert);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('checkbox', { name: 'Eclipse' })).toBeInTheDocument();
  });

  it('clears the failure on the next press', async () => {
    getSimulationState.mockResolvedValue(state(false, [true, true, true]));
    toggleSimulation.mockRejectedValueOnce(new Error('x')).mockResolvedValue(state(true, [true, true, true]));
    render(<HotTopicSimulation />);
    fireEvent.click(await screen.findByTestId('simulation-master-toggle'));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByTestId('simulation-master-toggle'));
    await screen.findByText('Simulating 3 of 3 topics');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('with simulation off, keeps the types out of the tab order and ignores a press', async () => {
    getSimulationState.mockResolvedValue(state(false, [true, false, false]));
    render(<HotTopicSimulation />);
    const box = await screen.findByTestId('simulation-checkbox-AURORA');
    expect(box).toHaveAttribute('tabindex', '-1');
    expect(box).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(box);
    expect(toggleTopicType).not.toHaveBeenCalled();
    expect(box).not.toBeChecked();
  });

  it('with simulation on, leaves the types in the tab order', async () => {
    getSimulationState.mockResolvedValue(state(true, [true, false, false]));
    render(<HotTopicSimulation />);
    const box = await screen.findByTestId('simulation-checkbox-AURORA');
    expect(box).not.toHaveAttribute('tabindex');
    expect(box).not.toHaveAttribute('aria-disabled');
  });

  /** Two switches in flight, then answered in the order given; the server's last word is the third read. */
  async function overlap(order, server) {
    const replies = [deferred(), deferred()];
    getSimulationState.mockResolvedValueOnce(state(false, [false, false, false])).mockImplementation(server);
    toggleSimulation.mockReturnValueOnce(replies[0].promise).mockReturnValueOnce(replies[1].promise);
    render(<HotTopicSimulation />);
    const master = await screen.findByTestId('simulation-master-toggle');
    fireEvent.click(master);
    fireEvent.click(master);
    const answers = [state(true, [false, false, false]), state(false, [false, false, false])];
    for (const i of order) await act(async () => replies[i].resolve(answers[i]));
    return master;
  }

  it.each([['in the order sent', [0, 1]], ['in the other order', [1, 0]]])(
    'ends on what the server holds when two switches are answered %s', async (_label, order) => {
      const master = await overlap(order, () => Promise.resolve(state(false, [false, false, false])));
      expect(master).toHaveTextContent('Off');
      expect(getSimulationState).toHaveBeenCalledTimes(2);
    },
  );

  it('says so when the read after two switches fails', async () => {
    await overlap([0, 1], () => Promise.reject(new Error('x')));
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load simulation state');
  });

  it('does not let that read overwrite a switch pressed while it was out', async () => {
    const read = deferred();
    const master = await overlap([0, 1], () => read.promise);
    toggleSimulation.mockResolvedValue(state(true, [false, false, false]));
    await act(async () => fireEvent.click(master));
    await act(async () => read.resolve(state(false, [false, false, false])));
    expect(master).toHaveTextContent('On');
  });

  it('ticking a type toggles that type and adopts the returned state', async () => {
    getSimulationState.mockResolvedValue(state(true, [true, false, false]));
    toggleTopicType.mockResolvedValue(state(true, [true, true, false]));
    render(<HotTopicSimulation />);
    fireEvent.click(await screen.findByTestId('simulation-checkbox-AURORA'));
    expect(await screen.findByText('Simulating 2 of 3 topics')).toBeInTheDocument();
    expect(toggleTopicType).toHaveBeenCalledWith('AURORA');
    expect(screen.getByTestId('simulation-checkbox-AURORA')).toBeChecked();
  });

  it('a failed type toggle names the type', async () => {
    getSimulationState.mockResolvedValue(state(true, [true, false, false]));
    toggleTopicType.mockRejectedValue(new Error('x'));
    render(<HotTopicSimulation />);
    fireEvent.click(await screen.findByTestId('simulation-checkbox-ECLIPSE'));
    expect(await screen.findByText('Failed to toggle ECLIPSE')).toBeInTheDocument();
  });
});
