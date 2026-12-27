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
  beforeEach(() => vi.resetAllMocks());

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
    expect(alert.textContent).toBe('Failed to toggle ECLIPSE');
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

  it.each([['off', false, '-1', 'true', 0], ['on', true, null, null, 1]])(
    'with simulation %s, puts the types in or out of the tab order and takes a press only when on',
    async (_label, enabled, tabindex, disabled, presses) => {
      getSimulationState.mockResolvedValue(state(enabled, [true, false, false]));
      toggleTopicType.mockResolvedValue(state(enabled, [true, true, false]));
      render(<HotTopicSimulation />);
      const box = await screen.findByTestId('simulation-checkbox-AURORA');
      expect(box.getAttribute('tabindex')).toBe(tabindex);
      expect(box.getAttribute('aria-disabled')).toBe(disabled);
      await act(async () => fireEvent.click(box));
      expect(toggleTopicType).toHaveBeenCalledTimes(presses);
    },
  );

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

  /** A request sent and never answered, as axios gives it. */
  const lost = () => Object.assign(new Error('lost'), { request: {} });

  it.each([
    ['the server can be read', () => Promise.resolve(state(false, [false, false, false])),
      'No answer came back; this is what the server holds'],
    ['the server cannot be read', () => Promise.reject(new Error('down')),
      'No answer came back; the state shown may be out of date'],
  ])('says no answer came back when %s', async (_label, read, said) => {
    getSimulationState.mockResolvedValueOnce(state(false, [false, false, false])).mockImplementation(read);
    toggleSimulation.mockRejectedValue(lost());
    render(<HotTopicSimulation />);
    const master = await screen.findByTestId('simulation-master-toggle');
    await act(async () => fireEvent.click(master));
    expect(screen.getByRole('alert').textContent).toBe(said);
    expect(getSimulationState).toHaveBeenCalledTimes(2);
  });

  it('keeps the message outside the row\'s label, described by it, so a press on it sends nothing', async () => {
    getSimulationState.mockResolvedValue(state(true, [true, false, false]));
    toggleTopicType.mockRejectedValue(new Error('x'));
    render(<HotTopicSimulation />);
    const box = await screen.findByTestId('simulation-checkbox-ECLIPSE');
    await act(async () => fireEvent.click(box));
    await act(async () => fireEvent.click(screen.getByRole('alert')));
    expect(toggleTopicType).toHaveBeenCalledTimes(1);
    expect(box).toHaveAccessibleDescription('Failed to toggle ECLIPSE');
  });

  it('keeps the switch\'s own message when the read after it fails', async () => {
    getSimulationState.mockResolvedValueOnce(state(false, [false, false, false])).mockRejectedValue(new Error('down'));
    toggleSimulation.mockRejectedValue(new Error('x'));
    render(<HotTopicSimulation />);
    const master = await screen.findByTestId('simulation-master-toggle');
    await act(async () => fireEvent.click(master));
    expect(screen.getByRole('alert').textContent).toBe('Failed to toggle simulation');
  });

  it('says nothing of a read that fails after a newer press', async () => {
    const read = deferred();
    const master = await overlap([0, 1], () => read.promise);
    toggleSimulation.mockResolvedValue(state(true, [false, false, false]));
    await act(async () => fireEvent.click(master));
    await act(async () => read.reject(new Error('down')));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([['landed', (reply) => reply.resolve(state(true, [false, false, false]))],
    ['failed', (reply) => reply.reject(new Error('x'))]])(
    'reads again for a panel reopened before a switch has %s', async (_label, settle) => {
      const reply = deferred();
      getSimulationState.mockResolvedValue(state(false, [false, false, false]));
      toggleSimulation.mockReturnValue(reply.promise);
      const first = render(<HotTopicSimulation />);
      fireEvent.click(await screen.findByTestId('simulation-master-toggle'));
      first.unmount();
      render(<HotTopicSimulation />);
      const master = await screen.findByTestId('simulation-master-toggle');
      getSimulationState.mockResolvedValue(state(true, [false, false, false]));
      await act(async () => settle(reply));
      expect(master).toHaveTextContent('On');
    },
  );
});
