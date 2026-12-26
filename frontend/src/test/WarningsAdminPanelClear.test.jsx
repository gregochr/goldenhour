import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../api/warningsAdminApi.js', () => ({
  getWarningsStatus: vi.fn(),
  simulateWarning: vi.fn(),
  clearSimulatedWarnings: vi.fn(),
}));

import { clearSimulatedWarnings, getWarningsStatus, simulateWarning } from '../api/warningsAdminApi.js';
import WarningsAdminPanel from '../components/WarningsAdminPanel.jsx';

const status = (simulatedVersions) => ({
  enabled: true,
  apiKeyConfigured: true,
  feedUrlConfigured: true,
  lastAttempt: null,
  lastSuccessAt: null,
  stale: true,
  storedVersions: simulatedVersions,
  simulatedVersions,
  unknownTypes: {},
  activeWarnings: [],
});

const clearButton = () => screen.queryByTestId('warnings-simulate-clear');

const renderWith = async (simulated) => {
  getWarningsStatus.mockResolvedValueOnce(status(simulated));
  render(<WarningsAdminPanel />);
  await screen.findByTestId('warnings-admin-ingest-list');
};

const press = () => {
  clearButton().focus();
  fireEvent.click(clearButton());
};

describe('WarningsAdminPanel clearing simulated warnings', () => {
  beforeEach(() => vi.resetAllMocks());

  it('offers no clear button when nothing is simulated', async () => {
    await renderWith(0);
    expect(clearButton()).not.toBeInTheDocument();
  });

  it('clears, reloads, says so, and moves focus to Simulate when the button goes', async () => {
    await renderWith(2);
    clearSimulatedWarnings.mockResolvedValue();
    getWarningsStatus.mockResolvedValueOnce(status(0));

    press();

    expect(await screen.findByTestId('warnings-clear-done')).toHaveTextContent('Simulated warnings cleared');
    await waitFor(() => expect(clearButton()).not.toBeInTheDocument());
    expect(clearSimulatedWarnings).toHaveBeenCalledTimes(1);
    expect(getWarningsStatus).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('warnings-simulate-submit')).toHaveFocus();
  });

  it('leaves focus where the reader moved it while the request was away', async () => {
    await renderWith(1);
    let finish;
    clearSimulatedWarnings.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    getWarningsStatus.mockResolvedValueOnce(status(0));

    press();
    screen.getByLabelText('Headline (optional)').focus();
    await act(async () => finish());

    await waitFor(() => expect(clearButton()).not.toBeInTheDocument());
    expect(screen.getByLabelText('Headline (optional)')).toHaveFocus();
  });

  it('stays focusable while sending and sends one press at a time', async () => {
    await renderWith(1);
    clearSimulatedWarnings.mockReturnValue(new Promise(() => {}));

    press();
    fireEvent.click(clearButton());

    expect(clearButton()).toHaveTextContent('Clearing…');
    expect(clearButton()).toHaveAttribute('aria-disabled', 'true');
    expect(clearButton()).not.toBeDisabled();
    expect(clearButton()).toHaveFocus();
    expect(clearSimulatedWarnings).toHaveBeenCalledTimes(1);
  });

  it('says so when it is refused, keeps the button and focus, and can be pressed again', async () => {
    await renderWith(1);
    clearSimulatedWarnings.mockRejectedValue(new Error('403'));

    press();

    expect(await screen.findByTestId('warnings-clear-error'))
      .toHaveTextContent('The simulated warnings could not be cleared');
    expect(clearButton()).toHaveTextContent('Clear simulated warnings');
    expect(clearButton()).not.toHaveAttribute('aria-disabled');
    expect(clearButton()).toHaveFocus();
    expect(screen.queryByTestId('warnings-clear-done')).not.toBeInTheDocument();
    fireEvent.click(clearButton());
    await waitFor(() => expect(clearSimulatedWarnings).toHaveBeenCalledTimes(2));
  });

  it('drops the "Created" line for a warning it removes, and the "cleared" line at the next simulation', async () => {
    await renderWith(0);
    fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '54.5' } });
    fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '-1.5' } });
    simulateWarning.mockResolvedValue({ warningId: 'SIM-1' });
    getWarningsStatus.mockResolvedValueOnce(status(1));
    fireEvent.click(screen.getByTestId('warnings-simulate-submit'));
    expect(await screen.findByTestId('warnings-simulate-done')).toHaveTextContent('SIM-1');

    clearSimulatedWarnings.mockResolvedValue();
    getWarningsStatus.mockResolvedValueOnce(status(0));
    fireEvent.click(await screen.findByTestId('warnings-simulate-clear'));
    expect(await screen.findByTestId('warnings-clear-done')).toBeInTheDocument();
    expect(screen.queryByTestId('warnings-simulate-done')).not.toBeInTheDocument();

    getWarningsStatus.mockResolvedValueOnce(status(1));
    fireEvent.click(screen.getByTestId('warnings-simulate-submit'));
    expect(await screen.findByTestId('warnings-simulate-done')).toBeInTheDocument();
    expect(screen.queryByTestId('warnings-clear-done')).not.toBeInTheDocument();
  });
});
