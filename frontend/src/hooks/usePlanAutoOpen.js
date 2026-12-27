import { useEffect, useRef } from 'react';
import { useTripPlans } from '../context/TripPlanContext.jsx';
import { entryKey } from './useTripPlanView.js';
import { isOpen } from '../utils/tripPlanTime.js';
import { appNow } from '../utils/rewind.js';

/** Inputs the reader types into (a checkbox or button is not typing). */
const NOT_TYPED = new Set(['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit']);

/** Whether the reader is writing in a field. */
function isTyping(element) {
  if (!element) return false;
  if (element.isContentEditable || element.getAttribute?.('contenteditable') === 'true') return true;
  if (element.tagName === 'TEXTAREA' || element.tagName === 'SELECT') return true;
  return element.tagName === 'INPUT' && !NOT_TYPED.has(element.type);
}

/** Whether any dialog is on screen (one kept mounted but hidden or inert is not). */
const dialogShown = () => [...document.querySelectorAll('[role="dialog"]')]
  .some((dialog) => !dialog.closest('[hidden], [inert]'));

/**
 * Whether the nearest plan's time can still be the one now: it has one, it has come, the event has not, and nothing has
 * opened it already.
 */
function couldOpen(nearest, nowMs, hasOpened) {
  const instants = nearest?.instants;
  if (!instants || nowMs < instants.nominalMs || nowMs >= instants.eventMs) return false;
  return !hasOpened(nearest.plan.date, nearest.plan.type);
}

/**
 * Opens the plan page by itself (plan-a-shoot-plan.md §4): on the first load, or a return to the front, after the opening
 * time and before the event, unless the server or this session says it has opened already, another dialog is up, the
 * reader is typing or Operations is showing. Judged once per load or return: a time still to come, or a blocked opening,
 * is judged again the next time, so the one opening is never spent on a page that was not shown.
 *
 * @param {object} input
 * @param {?object} input.nearest the nearest plan ahead ({@code useUpcomingPlans})
 * @param {object} input.view its {@code usePlanUpdate}
 * @param {boolean} input.ready the roster, scores and drive times have arrived
 * @param {boolean} input.busy the page is up already, or a screen it must not cover
 * @param {function(string): void} input.open shows the page for a plan's key
 */
export default function usePlanAutoOpen({
  nearest, view, ready, busy, open,
}) {
  const {
    status, visit, listVisit, saving, hasOpened,
  } = useTripPlans();
  const judged = useRef(null);
  const { answer, readVisit, readFailed } = view;
  const settled = status === 'ready' && listVisit === visit && ready && !saving;
  useEffect(() => {
    if (!settled || judged.current === visit || document.visibilityState !== 'visible') return;
    const nowMs = appNow().getTime();
    if (!couldOpen(nearest, nowMs, hasOpened)) {
      judged.current = visit;
      return;
    }
    // The answer read since this return: an older one could be a day old.
    if (readVisit !== visit) return;
    judged.current = visit;
    // A re-read that failed leaves an older answer, which must not open anything.
    if (!busy && !readFailed && answer && isOpen(nearest.instants, answer, nowMs) && !dialogShown()
      && !isTyping(document.activeElement)) {
      open(entryKey(nearest));
    }
  }, [settled, visit, busy, nearest, answer, readVisit, readFailed, hasOpened, open]);
}
