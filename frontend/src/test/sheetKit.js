import { act, fireEvent, screen } from '@testing-library/react';

/**
 * The phone's place sheet opens on its first view (verdict, warnings, topics, Leave by); the rest (reason, tide, strip,
 * "Show in This week") is unmounted until "More about this place". This presses it, when a sheet is up and collapsed,
 * so a test of the card's content can read all of it.
 */
export function openFullView() {
  const more = screen.queryByTestId('map-sheet-more');
  if (more && more.getAttribute('aria-expanded') === 'false') {
    act(() => { fireEvent.click(more); });
  }
}
