import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import PropTypes from 'prop-types';
import { fetchTripPlans, fetchTripPlanUpdate, setTripPlanPlace } from '../api/tripPlanApi.js';
import { usePlanMarks } from '../hooks/usePlanMarks.js';
import { useFavourites } from './FavouritesContext.jsx';
import { apiErrorMessage } from '../utils/apiError.js';
import { lazyReturnTo } from '../utils/focusReturn.js';
import { applyPlanPlace, planFor, planKey, plansOf } from '../utils/tripPlanList.js';
import { addedWords } from '../utils/tripPlanWords.js';

export const PLAN_SAVE_FAILED = "Couldn't update your plan. Try again.";

const NOTHING = Object.freeze([]);

/** One more try at the list, for a phone that came to the front before its network did. */
export const LIST_RETRY_MS = 3000;

/**
 * What a consumer reads outside a provider, and what a Lite reader or a rewound admin has: no plans, no button, no
 * request. {@code status} is 'off', 'loading', 'error' or 'ready'.
 */
export const OFF_TRIP_PLANS = Object.freeze({
  status: 'off',
  plans: NOTHING,
  visit: 0,
  listVisit: -1,
  saving: false,
  updateFor: () => null,
  readUpdate: () => {},
  isPlanned: () => false,
  setPlanned: () => Promise.resolve(false),
  hasOpened: () => false,
  markOpened: () => {},
  isOutcomeDone: () => false,
  finishOutcome: () => {},
  noteRated: () => {},
});

export const TripPlanContext = createContext(OFF_TRIP_PLANS);

/**
 * One number per reader session, as the bookmarks keep: bumped when the provider unmounts or {@code on} changes (sign-out,
 * another reader, a role that no longer has plans), so a queued or late write finds it stale and does nothing: no request,
 * no state, no toast.
 */
function useReaderSession(on) {
  const sessionRef = useRef(0);
  useEffect(() => {
    sessionRef.current += 1;
    return () => { sessionRef.current += 1; };
  }, [on]);
  return sessionRef;
}

/** The list, read on load and again each time the app returns to the front. */
function usePlanList(on) {
  const [plans, setPlansState] = useState(null);
  const [failed, setFailed] = useState(false);
  const [visit, setVisit] = useState(0);
  // The visit whose list read has landed: the plan's opening is judged only on a list read since the reader came back.
  const [listVisit, setListVisit] = useState(-1);
  const plansRef = useRef(null);
  const setPlans = useCallback((next) => {
    plansRef.current = next;
    setPlansState(next);
  }, []);
  // Counts the writes on their way, so that a read that started before one cannot put the old list back.
  const writesRef = useRef(0);
  const visitRef = useRef(0);
  useEffect(() => { visitRef.current = visit; }, [visit]);
  /** A write's answer is the server's list too, so it counts as this visit's read. */
  const confirmList = useCallback(() => setListVisit(visitRef.current), []);

  useEffect(() => {
    if (!on) return undefined;
    const onFront = () => { if (document.visibilityState === 'visible') setVisit((n) => n + 1); };
    document.addEventListener('visibilitychange', onFront);
    return () => document.removeEventListener('visibilitychange', onFront);
  }, [on]);

  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    let timer = null;
    const read = (again) => {
      const at = writesRef.current;
      fetchTripPlans()
        .then((body) => {
          if (!live) return;
          if (at === writesRef.current) {
            setPlans(plansOf(body));
            setListVisit(visit);
          }
        })
        .catch(() => {
          if (!live) return;
          setFailed(true);
          if (again) timer = setTimeout(() => read(false), LIST_RETRY_MS);
        });
    };
    read(true);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [on, visit, setPlans]);

  return {
    plans, failed, visit, listVisit, plansRef, setPlans, writesRef, confirmList,
  };
}

/** The update of each plan, read when asked and kept while it is read again. */
function usePlanUpdates() {
  const [updates, setUpdates] = useState(() => new Map());
  const inFlight = useRef(new Map());
  const readUpdate = useCallback((date, type, signature, visit) => {
    const key = planKey(date, type);
    if (inFlight.current.get(key)?.signature === signature) return;
    const request = { signature };
    inFlight.current.set(key, request);
    // A read on its way is loading again, not failed: a retry shows the loading line, and a second failure is said anew.
    setUpdates((held) => (held.get(key)?.failed
      ? new Map(held).set(key, { data: held.get(key).data, failed: false, visit: held.get(key).visit }) : held));
    const hold = (next) => {
      // A newer read for this plan has been sent since: this answer is out of date.
      if (inFlight.current.get(key) !== request) return;
      inFlight.current.delete(key);
      setUpdates((held) => new Map(held).set(key, next(held.get(key))));
    };
    fetchTripPlanUpdate(date, type).then(
      (data) => hold(() => (Array.isArray(data?.places)
        ? { data, failed: false, visit } : { data: null, failed: true, visit })),
      // A failed re-read keeps what was read: it names its own forecast time.
      () => hold((was) => ({ data: was?.data ?? null, failed: true, visit })),
    );
  }, []);
  return { updates, readUpdate };
}

/** An Undo that recreates a plan whose page had opened says so again, unless the server still knows. */
function reopened(plans, date, type, marks) {
  if (!planFor(plans, date, type)?.openedAt) marks.postOpened(date, type);
}

/** One optimistic change at a time, sent in the order pressed, with its toast and Undo (as the bookmark's). */
function usePlanWrites({
  sessionRef, plansRef, setPlans, writesRef, notify, marks, confirmList,
}) {
  const chainRef = useRef(Promise.resolve());
  const pendingRef = useRef(0);
  const setRef = useRef(null);
  // True while a change is on its way, so that no update is read about places the server does not hold yet.
  const [saving, setSaving] = useState(false);

  // One write off the count. Also for a write whose session has ended: {@code saving} outlives it when the role flips
  // under a mounted provider, and the count holds the new session's writes, so theirs keep it true.
  const settle = useCallback(() => {
    pendingRef.current -= 1;
    if (pendingRef.current === 0) setSaving(false);
  }, []);

  const setPlanned = useCallback((date, type, locationId, on, { undo = false, focusBack = null, reopen = false } = {}) => {
    if (plansRef.current == null) return Promise.resolve(false);
    const returnTo = focusBack ?? lazyReturnTo(document.activeElement);
    const mine = sessionRef.current;
    const over = () => mine !== sessionRef.current;
    // Read before the change: removing a plan's last place deletes it, and with it the server's note that it opened.
    const hadOpened = marks.hasOpened(date, type);
    const restoring = reopen && on;
    if (restoring) marks.noteOpened(date, type);
    setPlans(applyPlanPlace(plansRef.current, date, type, locationId, on));
    pendingRef.current += 1;
    writesRef.current += 1;
    setSaving(true);
    const run = chainRef.current.then(async () => {
      if (over()) {
        settle();
        return false;
      }
      let body = null;
      let error = null;
      try {
        body = await setTripPlanPlace(date, type, locationId, on);
      } catch (err) {
        error = err;
      }
      settle();
      if (over()) return false;
      // Counted again as it lands: a list read sent while it was on its way may not know of it.
      writesRef.current += 1;
      if (error == null) {
        if (restoring) reopened(plansOf(body), date, type, marks);
        if (pendingRef.current === 0) {
          setPlans(plansOf(body));
          confirmList();
          notify(undo ? { message: 'Undone.', returnTo } : {
            message: addedWords(on, date, type),
            returnTo,
            onUndo: () => {
              if (over()) return;
              void setRef.current(date, type, locationId, !on, { undo: true, focusBack: returnTo, reopen: hadOpened });
            },
          });
        }
        return true;
      }
      // Only this change goes back; then re-read the server's truth.
      setPlans(applyPlanPlace(plansRef.current, date, type, locationId, !on));
      const status = error?.response?.status;
      notify({
        message: status === 409 || status === 400 ? apiErrorMessage(error, PLAN_SAVE_FAILED) : PLAN_SAVE_FAILED,
        returnTo,
      });
      if (pendingRef.current === 0) {
        const at = writesRef.current;
        await fetchTripPlans().then(
          (fresh) => { if (!over() && at === writesRef.current) setPlans(plansOf(fresh)); },
          () => {},
        );
      }
      return false;
    });
    chainRef.current = run;
    return run;
  }, [sessionRef, plansRef, setPlans, writesRef, notify, settle, marks, confirmList]);
  useEffect(() => { setRef.current = setPlanned; }, [setPlanned]);
  return { saving, setPlanned };
}

/**
 * The reader's plans (plan-a-shoot-plan.md §4). Pro and Admin only, and never under a Rewind: off means no request at all.
 *
 * <p>The toast is the bookmark's one ({@code FavouritesProvider}'s), so a second change replaces the first and two toasts
 * never stack.
 *
 * @param {object} props
 * @param {boolean} props.on true for a Pro or Admin reader outside a Rewind
 * @param {React.ReactNode} props.children
 */
export function TripPlanProvider({ on, children }) {
  const { notify } = useFavourites();
  const sessionRef = useReaderSession(on);
  const {
    plans, failed, visit, listVisit, plansRef, setPlans, writesRef, confirmList,
  } = usePlanList(on);
  const { updates, readUpdate } = usePlanUpdates();
  const marks = usePlanMarks(on, plans);
  const { saving, setPlanned } = usePlanWrites({
    sessionRef, plansRef, setPlans, writesRef, notify, marks, confirmList,
  });

  const value = useMemo(() => {
    if (!on) return OFF_TRIP_PLANS;
    const list = plans ?? NOTHING;
    let status = 'ready';
    if (plans == null) status = failed ? 'error' : 'loading';
    return {
      status,
      plans: list,
      visit,
      listVisit,
      saving,
      updateFor: (date, type) => updates.get(planKey(date, type)) ?? null,
      readUpdate,
      isPlanned: (date, type, locationId) => Boolean(planFor(list, date, type)?.locationIds.includes(locationId)),
      setPlanned,
      hasOpened: marks.hasOpened,
      markOpened: marks.markOpened,
      isOutcomeDone: marks.isOutcomeDone,
      finishOutcome: marks.finishOutcome,
      noteRated: marks.noteRated,
    };
  }, [on, plans, failed, visit, listVisit, saving, updates, readUpdate, setPlanned, marks]);

  return <TripPlanContext.Provider value={value}>{children}</TripPlanContext.Provider>;
}

TripPlanProvider.propTypes = {
  on: PropTypes.bool.isRequired,
  children: PropTypes.node,
};

/** @returns {typeof OFF_TRIP_PLANS} the reader's plans, or the off value outside a provider */
export function useTripPlans() {
  return useContext(TripPlanContext);
}
