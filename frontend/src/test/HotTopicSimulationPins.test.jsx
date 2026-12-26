/**
 * Pins for the hot topic simulation tool that must hold however its state is held: what each press sends, what a
 * second reply does after a failed one, and that the controls stay the same nodes when the server answers.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { getSimulationState, toggleSimulation, toggleTopicType } from '../api/hotTopicSimulationApi.js';
import HotTopicSimulation from '../components/HotTopicSimulation.jsx';
import { deferred } from './askFixtures.js';

vi.mock('../api/hotTopicSimulationApi.js', () => ({
  getSimulationState: vi.fn(),
  toggleSimulation: vi.fn(),
  toggleTopicType: vi.fn(),
}));

const state = (enabled, first, second) => ({
  enabled,
  types: [
    { type: 'NLC', label: 'Noctilucent', active: first },
    { type: 'METEOR', label: 'Meteor', active: second },
  ],
});

async function open(initial) {
  getSimulationState.mockResolvedValue(initial);
  const view = render(<HotTopicSimulation />);
  await screen.findByTestId('simulation-master-toggle');
  return view;
}

describe('HotTopicSimulation pins', () => {
  beforeEach(() => vi.resetAllMocks());

  it('reads once on opening and sends exactly one write per press, with no argument for the switch', async () => {
    toggleSimulation.mockResolvedValue(state(true, false, false));
    toggleTopicType.mockResolvedValue(state(true, false, true));
    await open(state(false, false, false));
    await act(async () => fireEvent.click(screen.getByTestId('simulation-master-toggle')));
    expect(toggleSimulation.mock.calls).toEqual([[]]);
    await act(async () => fireEvent.click(screen.getByTestId('simulation-checkbox-METEOR')));
    expect(toggleTopicType.mock.calls).toEqual([['METEOR']]);
    expect(getSimulationState).toHaveBeenCalledTimes(1);
  });

  it('does not hold back a second press while the first is in flight', async () => {
    toggleSimulation.mockReturnValue(new Promise(() => {}));
    await open(state(false, false, false));
    fireEvent.click(screen.getByTestId('simulation-master-toggle'));
    fireEvent.click(screen.getByTestId('simulation-master-toggle'));
    expect(toggleSimulation).toHaveBeenCalledTimes(2);
  });

  it('does not flip the switch or a checkbox before the server answers', async () => {
    toggleSimulation.mockReturnValue(deferred().promise);
    toggleTopicType.mockReturnValue(deferred().promise);
    await open(state(true, false, false));
    fireEvent.click(screen.getByTestId('simulation-master-toggle'));
    fireEvent.click(screen.getByTestId('simulation-checkbox-NLC'));
    expect(screen.getByTestId('simulation-master-toggle')).toHaveTextContent('On');
    expect(screen.getByTestId('simulation-checkbox-NLC')).not.toBeChecked();
  });

  it('shows the whole answer to a type press, the switch included', async () => {
    toggleTopicType.mockResolvedValue(state(false, true, false));
    await open(state(true, false, false));
    await act(async () => fireEvent.click(screen.getByTestId('simulation-checkbox-NLC')));
    expect(screen.getByTestId('simulation-master-toggle')).toHaveTextContent('Off');
  });

  it('shows the whole answer to a switch press, the types included', async () => {
    toggleSimulation.mockResolvedValue(state(true, true, true));
    await open(state(false, false, false));
    await act(async () => fireEvent.click(screen.getByTestId('simulation-master-toggle')));
    expect(screen.getByTestId('simulation-checkbox-NLC')).toBeChecked();
    expect(screen.getByTestId('simulation-checkbox-METEOR')).toBeChecked();
  });

  it('keeps the error when an earlier press still answers well after it', async () => {
    const slow = deferred();
    toggleSimulation.mockReturnValue(slow.promise);
    toggleTopicType.mockRejectedValue(new Error('x'));
    await open(state(true, false, false));
    fireEvent.click(screen.getByTestId('simulation-master-toggle'));
    await act(async () => fireEvent.click(screen.getByTestId('simulation-checkbox-NLC')));
    await act(async () => slow.resolve(state(false, false, false)));
    expect(screen.getByText('Failed to toggle NLC')).toBeInTheDocument();
    expect(screen.getByTestId('simulation-master-toggle')).toBeInTheDocument();
    // The two overlapped, so the server is asked again once both have answered.
    expect(getSimulationState).toHaveBeenCalledTimes(2);
  });

  it('keeps the same switch and checkbox nodes, with focus, when the server answers', async () => {
    toggleSimulation.mockResolvedValue(state(true, true, false));
    await open(state(false, true, false));
    const master = screen.getByTestId('simulation-master-toggle');
    const box = screen.getByTestId('simulation-checkbox-NLC');
    master.focus();
    await act(async () => fireEvent.click(master));
    expect(screen.getByTestId('simulation-master-toggle')).toBe(master);
    expect(screen.getByTestId('simulation-checkbox-NLC')).toBe(box);
    expect(master).toHaveFocus();
  });

  it('dims and stops the type list only while off, and styles the switch to match', async () => {
    toggleSimulation.mockResolvedValue(state(true, true, false));
    await open(state(false, true, false));
    const list = screen.getByTestId('simulation-type-NLC').parentElement;
    const master = screen.getByTestId('simulation-master-toggle');
    expect(list.className).toContain('opacity-40 pointer-events-none');
    expect(master.className).toContain('bg-surface');
    expect(master.className).not.toContain('bg-on');
    await act(async () => fireEvent.click(master));
    expect(list.className).toContain('opacity-100');
    expect(list.className).not.toContain('pointer-events-none');
    expect(master.className).toContain('bg-on');
  });

  it('lists the types in the order served, each with its own label', async () => {
    await open(state(true, false, false));
    expect(screen.getAllByTestId(/^simulation-type-/).map((el) => el.textContent)).toEqual(['Noctilucent', 'Meteor']);
  });
});
