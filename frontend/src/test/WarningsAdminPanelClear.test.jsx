import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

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

const done = () => screen.getByTestId('warnings-clear-done');
const simulateButton = () => screen.getByTestId('warnings-simulate-submit');
const heading = () => screen.getByTestId('warnings-simulate-heading');

const fillPoint = () => {
  fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '54.5' } });
  fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '-1.5' } });
};

/** A promise the test settles. */
const pending = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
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

  it('clears, reloads, says so, and moves focus to the section heading when the button goes', async () => {
    await renderWith(2);
    clearSimulatedWarnings.mockResolvedValue();
    getWarningsStatus.mockResolvedValueOnce(status(0));

    press();

    await waitFor(() => expect(done()).toHaveTextContent('Simulated warnings cleared'));
    await waitFor(() => expect(clearButton()).not.toBeInTheDocument());
    expect(clearSimulatedWarnings).toHaveBeenCalledTimes(1);
    expect(getWarningsStatus).toHaveBeenCalledTimes(2);
    expect(heading()).toHaveFocus();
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
    getWarningsStatus.mockResolvedValue(status(1));

    press();

    expect(await screen.findByTestId('warnings-clear-error'))
      .toHaveTextContent('The simulated warnings could not be cleared');
    expect(clearButton()).toHaveTextContent('Clear simulated warnings');
    expect(clearButton()).not.toHaveAttribute('aria-disabled');
    expect(clearButton()).toHaveFocus();
    expect(done()).toBeEmptyDOMElement();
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
    // The region a screen reader is already watching is the one that is filled.
    const region = done();
    expect(region).toHaveAttribute('role', 'status');
    expect(region).toBeEmptyDOMElement();
    fireEvent.click(await screen.findByTestId('warnings-simulate-clear'));
    await waitFor(() => expect(region).toHaveTextContent('Simulated warnings cleared'));
    expect(screen.queryByTestId('warnings-simulate-done')).not.toBeInTheDocument();

    getWarningsStatus.mockResolvedValueOnce(status(1));
    fireEvent.click(screen.getByTestId('warnings-simulate-submit'));
    expect(await screen.findByTestId('warnings-simulate-done')).toBeInTheDocument();
    expect(done()).toBeEmptyDOMElement();
  });

  it('creates nothing when Enter is pressed again after clearing', async () => {
    const user = userEvent.setup();
    await renderWith(1);
    fillPoint();
    clearSimulatedWarnings.mockResolvedValue();
    getWarningsStatus.mockResolvedValueOnce(status(0));
    clearButton().focus();

    await user.keyboard('{Enter}');
    await waitFor(() => expect(clearButton()).not.toBeInTheDocument());
    await user.keyboard('{Enter}{Enter}');

    expect(heading()).toHaveFocus();
    expect(simulateWarning).not.toHaveBeenCalled();
    expect(clearSimulatedWarnings).toHaveBeenCalledTimes(1);
  });

  it('creates nothing while Enter is held down on the button', async () => {
    const user = userEvent.setup();
    await renderWith(1);
    fillPoint();
    clearSimulatedWarnings.mockResolvedValue();
    getWarningsStatus.mockResolvedValueOnce(status(0));
    clearButton().focus();

    await user.keyboard('{Enter>15/}');

    await waitFor(() => expect(clearButton()).not.toBeInTheDocument());
    await user.keyboard('{Enter>15/}');
    expect(simulateWarning).not.toHaveBeenCalled();
    expect(clearSimulatedWarnings).toHaveBeenCalledTimes(1);
  });

  it('sends no clear while a simulation is out, and marks both buttons unavailable', async () => {
    await renderWith(1);
    fillPoint();
    simulateWarning.mockReturnValue(new Promise(() => {}));

    fireEvent.click(simulateButton());
    fireEvent.click(clearButton());

    expect(clearSimulatedWarnings).not.toHaveBeenCalled();
    expect(clearButton()).toHaveAttribute('aria-disabled', 'true');
    expect(simulateButton()).toHaveAttribute('aria-disabled', 'true');
  });

  it('sends no simulation while a clear is out, and marks both buttons unavailable', async () => {
    await renderWith(1);
    fillPoint();
    clearSimulatedWarnings.mockReturnValue(new Promise(() => {}));

    fireEvent.click(clearButton());
    fireEvent.click(simulateButton());

    expect(simulateWarning).not.toHaveBeenCalled();
    expect(clearButton()).toHaveAttribute('aria-disabled', 'true');
    expect(simulateButton()).toHaveAttribute('aria-disabled', 'true');
  });

  it('ignores a Refresh answer that arrives after a newer one', async () => {
    await renderWith(1);
    const old = pending();
    getWarningsStatus.mockReturnValueOnce(old.promise);
    fireEvent.click(screen.getByTestId('warnings-admin-refresh'));
    clearSimulatedWarnings.mockResolvedValue();
    getWarningsStatus.mockResolvedValueOnce(status(0));
    fireEvent.click(clearButton());
    await waitFor(() => expect(clearButton()).not.toBeInTheDocument());

    await act(async () => old.resolve(status(1)));

    expect(clearButton()).not.toBeInTheDocument();
  });

  it('takes away a form problem once a clear succeeds', async () => {
    await renderWith(1);
    fireEvent.click(simulateButton());
    expect(screen.getByTestId('warnings-simulate-error')).toBeInTheDocument();
    clearSimulatedWarnings.mockResolvedValue();
    getWarningsStatus.mockResolvedValueOnce(status(0));

    fireEvent.click(clearButton());

    await waitFor(() => expect(screen.queryByTestId('warnings-simulate-error')).not.toBeInTheDocument());
  });

  it('reloads after a failed clear, which may have worked, and keeps focus in the section', async () => {
    await renderWith(1);
    clearSimulatedWarnings.mockRejectedValue(new Error('lost'));
    getWarningsStatus.mockResolvedValueOnce(status(0));

    press();

    await waitFor(() => expect(clearButton()).not.toBeInTheDocument());
    expect(screen.getByTestId('warnings-clear-error')).toBeInTheDocument();
    expect(heading()).toHaveFocus();
  });

  it('has the status region in place, empty, before anything is cleared', async () => {
    await renderWith(1);
    expect(done()).toHaveAttribute('role', 'status');
    expect(done()).toBeEmptyDOMElement();
  });
});
