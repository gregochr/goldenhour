/** The reader's presses the suites that open the real settings dialog through `App` share. */
import { expect } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';

/**
 * Presses a control the way a keyboard reader does — focus first, then the activation — so each
 * dialog's own focus bookkeeping records the element that was really pressed. A bare
 * `fireEvent.click` moves no focus in jsdom, and every dialog would record `<body>` as its opener.
 */
export async function press(control) {
  act(() => { control.focus(); });
  await act(async () => { fireEvent.click(control); });
}

/** Closes the settings dialog from its own ×, and lets a frame pass so nothing is still pending. */
export async function closeSettings(dialog) {
  await press(within(dialog).getByRole('button', { name: 'Close Settings' }));
  await act(async () => {
    await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
  });
  expect(screen.queryByTestId('settings-modal')).toBeNull();
}
