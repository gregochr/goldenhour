import { useEffect, useRef } from 'react';

/**
 * Room a message keeps around itself when scrolled into view on a phone: the pinned footer covers the foot of the
 * screen and the back bar its head.
 */
export const ERROR_SCROLL_MARGIN = 'max-[639px]:scroll-mb-24 max-[639px]:scroll-mt-16';

/**
 * A panel form's message may arrive out of sight (below the fold, or behind the pinned footer): bring it in.
 *
 * @param {string} message the form's current message, or ''
 * @param {?string} field the field it belongs to; a new one scrolls again
 * @param {string} testId the message's test id
 * @returns {{current: HTMLElement|null}} a ref for the form's body
 */
export default function useShownError(message, field, testId) {
  const body = useRef(null);
  useEffect(() => {
    if (message) body.current?.querySelector(`[data-testid="${testId}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [message, field, testId]);
  return body;
}
