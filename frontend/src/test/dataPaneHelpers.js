/** Helpers shared by the Operations list-pane pinning suites. No mocked module is imported here. */
import { screen, fireEvent } from '@testing-library/react';

/** The grid's rows, in order, as the test ids after "{prefix}-row-". */
export function rowIds(prefix) {
  return screen.queryAllByTestId(new RegExp(`^${prefix}-row-`)).map((row) => row.dataset.testid.replace(`${prefix}-row-`, ''));
}

/** Types into a search box. */
export function search(testId, value) {
  fireEvent.change(screen.getByTestId(testId), { target: { value } });
}

/** A chip's whole text, count included. */
export function chipText(testId) {
  return screen.getByTestId(testId).textContent;
}

/** The labels of a select's options, in order. */
export function optionLabels(testId) {
  return [...screen.getByTestId(testId).options].map((o) => o.textContent);
}

/** The grid's header words, in order. */
export function headerText(prefix) {
  return screen.getByTestId(`${prefix}-header`).textContent;
}
