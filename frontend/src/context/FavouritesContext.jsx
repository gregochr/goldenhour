import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from 'react';
import PropTypes from 'prop-types';
import { fetchFavourites, setFavourite } from '../api/favouritesApi.js';
import { fetchAreaDirectory } from '../api/areasApi.js';
import useUndoToast from '../hooks/useUndoToast.js';
import UndoToast from '../components/shared/UndoToast.jsx';
import { apiErrorMessage } from '../utils/apiError.js';
import { lazyReturnTo } from '../utils/focusReturn.js';
import {
  applyStar, favouriteSets, FAVOURITE_FAILED, NO_FAVOURITES, starToastText,
} from '../utils/favourites.js';

/**
 * What every consumer reads outside a provider, and what a reader sees before the first answer. {@code status}:
 * <ul>
 *   <li>{@code 'off'} no provider (a test, a bare component): nothing favourite-shaped draws anywhere;</li>
 *   <li>{@code 'locked'} a Lite reader: the Pro doors draw, and the endpoint is never called;</li>
 *   <li>{@code 'loading'} / {@code 'error'} a Pro reader before the list lands, or after it failed: no toggle, no mark
 *       (a toggle with a wrong {@code aria-pressed} would be a false statement);</li>
 *   <li>{@code 'ready'} a Pro reader with a served list.</li>
 * </ul>
 */
export const OFF_FAVOURITES = Object.freeze({
  status: 'off',
  ...NO_FAVOURITES,
  bookmarkedAreas: Object.freeze([]),
  areasUnresolved: 0,
  isPlaceStarred: () => false,
  isAreaStarred: () => false,
  isDateWatched: () => false,
  registerWatchHome: () => () => {},
  notify: () => {},
  setStar: () => Promise.resolve(false),
  toggle: () => Promise.resolve(false),
});

/** A failed first load or directory read is retried this many times, a little later each, then left for the next page load. */
export const MAX_LOAD_RETRIES = 3;
export const RETRY_MS = 30000;

export const FavouritesContext = createContext(OFF_FAVOURITES);

/**
 * One number per reader session: bumped when the provider unmounts or {@code pro} changes, so a queued write, a retry or
 * a re-read that outlives the session finds it stale and does nothing (no request, no state, no toast). The provider
 * calls it first, which keeps the effect order it had before the hooks were split out.
 */
function useReaderSession(pro) {
  const sessionRef = useRef(0);
  useEffect(() => {
    sessionRef.current += 1;
    return () => { sessionRef.current += 1; };
  }, [pro]);
  return sessionRef;
}

/** The served list, its first load, and the area directory that names the bookmarked areas. */
function useFavouritesList(pro) {
  const [body, setBodyState] = useState(null);
  const [failed, setFailed] = useState(false);
  const [directory, setDirectory] = useState(null);
  // How many times the first load / the directory has been retried after a failure (bounded, never a loop).
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [directoryAttempt, setDirectoryAttempt] = useState(0);
  const bodyRef = useRef(null);

  const setBody = useCallback((next) => {
    bodyRef.current = next;
    setBodyState(next);
  }, []);

  useEffect(() => {
    if (!pro) return undefined;
    let live = true;
    let timer;
    fetchFavourites()
      .then((data) => { if (live && bodyRef.current == null) setBody(data); })
      .catch(() => {
        if (!live) return;
        setFailed(true);
        // Quietly try again a few times: a failed first load must not switch favourites off for the whole session.
        if (loadAttempt < MAX_LOAD_RETRIES) {
          timer = setTimeout(() => setLoadAttempt((n) => n + 1), RETRY_MS * (loadAttempt + 1));
        }
      });
    return () => { live = false; clearTimeout(timer); };
  }, [pro, loadAttempt, setBody]);

  const hasAreas = (body?.areas?.length ?? 0) > 0;
  useEffect(() => {
    if (!hasAreas || directory != null) return undefined;
    let live = true;
    let timer;
    fetchAreaDirectory()
      .then((rows) => { if (live && Array.isArray(rows)) setDirectory(rows); })
      .catch(() => {
        if (live && directoryAttempt < MAX_LOAD_RETRIES) {
          timer = setTimeout(() => setDirectoryAttempt((n) => n + 1), RETRY_MS * (directoryAttempt + 1));
        }
      });
    return () => { live = false; clearTimeout(timer); };
  }, [hasAreas, directory, directoryAttempt]);

  const sets = useMemo(() => (body ? favouriteSets(body) : NO_FAVOURITES), [body]);
  const bookmarkedAreas = useMemo(
    () => (directory ? directory.filter((entry) => sets.areaIds.has(entry.id)) : []),
    [directory, sets],
  );
  return { body, bodyRef, setBody, failed, sets, bookmarkedAreas };
}

/**
 * The writes: one optimistic change at a time, sent in the order pressed, with its toast and Undo.
 *
 * @returns {function} {@code setStar}
 */
function useStarWrites({ sessionRef, bodyRef, setBody, watchHomeRef, show }) {
  // Changes are SERIALISED: each waits for the one before it, so the server sees them in submission order and the
  // last answer is the truth about all of them. `pendingRef` counts those not yet answered; `epochRef` moves on every
  // press.
  const chainRef = useRef(Promise.resolve());
  const pendingRef = useRef(0);
  const epochRef = useRef(0);
  // The newest setStar, so an Undo press made later calls the current one (a callback cannot name itself).
  const setStarRef = useRef(null);

  /** Re-reads the served list after a refused change, so state converges on the server's whatever was dropped. */
  const reconcile = useCallback(() => {
    const at = epochRef.current;
    const mine = sessionRef.current;
    fetchFavourites()
      .then((data) => {
        if (mine === sessionRef.current && at === epochRef.current && pendingRef.current === 0) setBody(data);
      })
      .catch(() => { /* the optimistic revert stands; the next change or load reconciles */ });
  }, [sessionRef, setBody]);

  /**
   * Sets one place or area to a given state: optimistic, then the server's merged list, with the toast.
   *
   * @param {'place'|'area'|'date'} kind
   * @param {number|string} id the location or area id, or a watched date's key
   * @param {string} name what the toast calls it
   * @param {boolean} on the state to move to
   * @param {object} [options]
   * @param {boolean} [options.undo] true for an Undo press: the toast then says "Undone." and offers no second Undo
   * @param {?Array<number|string>} [options.group] every id one press changes together (un-watching several matched
   *        dates), so the one Undo on the last answer's toast puts them ALL back; omitted, the Undo restores just
   *        {@code id}
   * @param {?function(): ?Element} [options.focusBack] an Undo press only: the original press's lazy focus target, so
   *        "Undone." returns focus to where the reader was and not to the toast's own (unmounting) Undo button
   * @returns {Promise<boolean>} whether the server took it
   */
  const setStar = useCallback((kind, id, name, on, { undo = false, group = null, focusBack = null } = {}) => {
    if (bodyRef.current == null) return Promise.resolve(false);
    // What had focus at PRESS time, so the toast can hand focus back there however late the answer lands. A function
    // resolved at Undo time, because the control may have MOVED by then (a watched date's card changes lists).
    const returnTo = focusBack ?? lazyReturnTo(document.activeElement);
    const home = kind === 'date' && on && !undo ? (watchHomeRef.current?.(id) ?? null) : null;
    setBody(applyStar(bodyRef.current, kind, id, on));
    epochRef.current += 1;
    pendingRef.current += 1;
    const mySession = sessionRef.current;
    const run = chainRef.current.then(async () => {
      // The session this press belongs to has ended (sign-out, a different reader): the request must never go out,
      // because the shared HTTP client would send it with whoever is signed in NOW.
      if (mySession !== sessionRef.current) {
        // Never sent, so counted down here: left counted, no later re-read or answer would be taken. The writes are
        // serialised, so an ended session's have all counted down before the next one's answers.
        pendingRef.current -= 1;
        return false;
      }
      let next = null;
      let error = null;
      try {
        next = await setFavourite(kind, id, on);
      } catch (err) {
        error = err;
      }
      pendingRef.current -= 1;
      if (mySession !== sessionRef.current) return false;
      if (error == null) {
        // Only the LAST answer is applied or announced: it reflects every change before it, a dropped older one is
        // not shown as if it were current.
        if (pendingRef.current === 0) {
          setBody(next);
          show(undo
            ? { message: 'Undone.', returnTo }
            : {
              message: starToastText(kind, name, on, home),
              returnTo,
              // Void: Undo is a press handler, nothing waits on the second request.
              onUndo: () => {
                for (const each of group ?? [id]) {
                  void setStarRef.current(kind, each, name, !on, { undo: true, focusBack: returnTo });
                }
              },
            });
        }
        return true;
      }
      // Only this change goes back: a later change the reader made stays; then re-read the server's truth.
      setBody(applyStar(bodyRef.current, kind, id, !on));
      show({
        message: error?.response?.status === 409 ? apiErrorMessage(error, FAVOURITE_FAILED) : FAVOURITE_FAILED,
        returnTo,
      });
      if (pendingRef.current === 0) reconcile();
      return false;
    });
    chainRef.current = run;
    return run;
  }, [sessionRef, bodyRef, watchHomeRef, setBody, show, reconcile]);
  useEffect(() => { setStarRef.current = setStar; }, [setStar]);
  return setStar;
}

/**
 * Your places (find-and-favourites-plan.md F4): the reader's served favourites, shared so the sheets, the map, Find,
 * the pickers and the watchlist never each ask.
 *
 * <p><b>A Lite reader never calls the endpoint</b> ({@code pro} false: the provider fetches nothing and its status is
 * {@code 'locked'}); the server's 403 is the real enforcement, this is only the courtesy of not asking.
 *
 * <p>The served body is already merged (D2): {@code locationIds} is the stars plus the members of the bookmarked areas,
 * so nothing here walks membership. The area directory is read only to NAME the bookmarked areas for the pickers and
 * Find, and only when at least one area is bookmarked.
 *
 * <p><b>Toggling is optimistic, with a revert.</b> The star moves at once; the server's whole merged list replaces it
 * when it lands, and only the NEWEST request's answer is applied (writes are ordered by submission, never arrival). A
 * failure puts back exactly that one change (never a snapshot, so a second change made meanwhile survives) and says
 * why in the toast: the server's own sentence for the cap (409, "You can keep up to 25 places."), a generic line
 * otherwise. A success shows a toast with Undo.
 *
 * @param {object} props
 * @param {boolean} props.pro true for PRO_USER and ADMIN (a boolean, never the role)
 * @param {React.ReactNode} props.children
 */
export function FavouritesProvider({ pro, children }) {
  // Where a date about to be watched will live: registered by the This week strip, which owns the one-home rule (a lane
  // on its day, or Watching), so the toast can say where the date went. Read at press time.
  const watchHomeRef = useRef(null);
  const registerWatchHome = useCallback((resolve) => {
    watchHomeRef.current = resolve;
    return () => { if (watchHomeRef.current === resolve) watchHomeRef.current = null; };
  }, []);
  // The order of these three calls is the order of the provider's effects: session, toast timer, loads, writes.
  const sessionRef = useReaderSession(pro);
  const toast = useUndoToast();
  const { body, bodyRef, setBody, failed, sets, bookmarkedAreas } = useFavouritesList(pro);
  const setStar = useStarWrites({ sessionRef, bodyRef, setBody, watchHomeRef, show: toast.show });

  const value = useMemo(() => {
    let status = 'locked';
    if (pro) {
      if (body) status = 'ready';
      else status = failed ? 'error' : 'loading';
    }
    return {
      status,
      ...sets,
      bookmarkedAreas,
      // Bookmarked areas the directory has not named (yet): the watchlist says so rather than hiding them.
      areasUnresolved: Math.max(0, sets.areaIds.size - bookmarkedAreas.length),
      isPlaceStarred: (id) => sets.placeIds.has(id),
      isAreaStarred: (id) => sets.areaIds.has(id),
      isDateWatched: (key) => sets.dateKeys.has(key),
      registerWatchHome,
      // The one toast of the app, for another Pro write (a plan's) to say what it did.
      notify: toast.show,
      setStar,
      toggle: (kind, id, name) => setStar(
        kind, id, name, !({ area: sets.areaIds, date: sets.dateKeys }[kind] ?? sets.placeIds).has(id),
      ),
    };
  }, [pro, body, failed, sets, bookmarkedAreas, setStar, registerWatchHome, toast.show]);

  return (
    <FavouritesContext.Provider value={value}>
      {children}
      {pro && (
        <UndoToast toast={toast.toast} onDismiss={toast.dismiss} onPause={toast.pause} onResume={toast.resume} />
      )}
    </FavouritesContext.Provider>
  );
}

FavouritesProvider.propTypes = {
  pro: PropTypes.bool.isRequired,
  children: PropTypes.node,
};

/**
 * The reader's favourites. Outside a provider this is {@link OFF_FAVOURITES}, so a component that reads it renders
 * exactly what it did before favourites existed.
 *
 * @returns {typeof OFF_FAVOURITES}
 */
export function useFavourites() {
  return useContext(FavouritesContext);
}
