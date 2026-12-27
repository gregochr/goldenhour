/** What the `lazyFailure*` suites share: how a rejected chunk reads on screen, and a press that leaves focus behind. */
import { expect } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';

/** The rejection a browser gives for a chunk that did not arrive. */
export const CHUNK_GONE = 'Failed to fetch dynamically imported module';

/** The message of one surface's failure, as the reader reads it. */
export const failureFor = (label) => `Couldn't load ${label}. Check your connection, then reload.`;

/** Presses a control as a keyboard reader does (focus, then activate), so the dialog records its opener. */
export async function pressFocused(control) {
  act(() => { control.focus(); });
  await act(async () => { fireEvent.click(control); });
}

/** Waits for the failure to show, inside the named dialog, with focus on Reload; returns the dialog. */
export async function expectFailedDialog(name) {
  const dialog = await screen.findByRole('dialog', { name });
  await screen.findByText(failureFor(name));
  expect(dialog).toContainElement(screen.getByRole('alert'));
  expect(screen.getByRole('button', { name: 'Reload' })).toHaveFocus();
  return dialog;
}

/** Lets the boundary's deferred focus return (a `requestAnimationFrame`) run, so it cannot land in the next step. */
export async function nextFrame() {
  await act(async () => { await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }); });
}
