import { act, fireEvent, screen } from '@testing-library/react';

/**
 * Opens the map view's pull-down (Fell F5e), where "Tide this window" lives (the Pro tide line and the big-seas line; the
 * hot-topic chips are on the map, Fell F5j): on desktop and tablet it heads the window menu (the pill opens it), on a phone
 * it is the popover on the stepper's chevron. Idempotent, so a test can call it before every read of the block.
 *
 * @param {{phone?: boolean}} [options] `phone` presses the stepper's button instead of the pill
 * @returns {Promise<void>} resolves once the press has been applied
 */
export async function openPulldown({ phone = false } = {}) {
  if (screen.queryByTestId('wf-pulldown')) return;
  await act(async () => { fireEvent.click(screen.getByTestId(phone ? 'wf-win-pull' : 'wf-win-pill')); });
}

/** The hot-topic chip buttons on the map (the toolbar row, or the phone's column), by topic type. */
export const topicChipOf = (type) => screen.getByTestId(`wf-topic-chip-${type}`);
