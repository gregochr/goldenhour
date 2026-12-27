import { useLayoutEffect } from 'react';

/** The input each field of a travel-range form is drawn as. */
const INPUT = { startDate: 'start', endDate: 'end', note: 'note' };

/**
 * A travel-range form's controls are disabled while it saves, which drops focus. After a refusal it goes to the field
 * the message is about, else to the save button, unless the reader has moved to or pressed something else meanwhile.
 *
 * @param {?{field: ?string}} refused the last refusal; a new object for each
 * @param {string} idPrefix the form's inputs' prefix
 * @param {string} buttonTestId the save button
 */
export default function useRefusedFocus(refused, idPrefix, buttonTestId) {
  useLayoutEffect(() => {
    if (!refused || (document.activeElement && document.activeElement !== document.body)) return;
    const field = refused.field ? document.getElementById(`${idPrefix}-${INPUT[refused.field]}`) : null;
    (field ?? document.querySelector(`[data-testid="${buttonTestId}"]`))?.focus({ preventScroll: true });
  }, [refused, idPrefix, buttonTestId]);
}
