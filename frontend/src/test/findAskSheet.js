import { expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';

/**
 * Waits for Ask's REAL sheet. While its chunk loads, the stand-in carries the sheet's role and name, so a plain
 * `findByRole` can resolve on it (on a file's first open only, which makes the result order-dependent).
 *
 * @returns {Promise<HTMLElement>} the sheet's dialog
 */
export const findAskSheet = () => waitFor(() => {
  const node = screen.getByRole('dialog', { name: 'Ask PhotoCast' });
  expect(node).toHaveAttribute('data-testid', 'bottom-sheet');
  return node;
});
