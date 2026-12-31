import { useMemo } from 'react';
import { tierNightRows } from '../utils/nightCard.js';

/** The window rows with each night's verdict and best read at the reader's drive tier ({@code tierNightRows}). */
export default function useTierNightRows(rows, tierId) {
  return useMemo(() => tierNightRows(rows, tierId), [rows, tierId]);
}
