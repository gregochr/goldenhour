import { screen, fireEvent } from '@testing-library/react';

/** Opens a location's panel from its row, then its edit form. */
export async function openEdit(id) {
  fireEvent.click(await screen.findByTestId(`locations-row-${id}`));
  fireEvent.click(await screen.findByTestId(`edit-location-${id}`));
}
