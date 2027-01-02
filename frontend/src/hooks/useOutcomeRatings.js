import {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import { fetchMyRatings, putRating } from '../api/outcomeRatingApi.js';
import {
  coversDate, entriesFromRows, keepLocalWrites, optimisticMine, rolledBackMine, rowKey, settledSeen, starSeen,
  stillFailed, storedMine, toggledSet, wasReadDate,
} from './outcomeRatingsModel.js';
import { isProRole } from '../utils/roles.js';

export { rowKey, settledSeen };

/**
 * The refs an async continuation must read fresh (the state is what renders), the `useRef` cells
 * themselves, and the two callbacks that write the ones a render-time caller needs: {@code commitMine}
 * (the `mine` ref and state together) and {@code touch} (a key's last touch). The bag handed back is
 * memoised on the refs, which never change, so its identity is stable; it is passed only to effects and
 * async callbacks, which are the places the cells are written.
 *
 * @param {Map} mine the current `mine` map
 * @param {function} setMine the state setter for `mine`
 * @param {boolean} canRate
 * @param {boolean} rewound
 * @returns {{refs: object, commitMine: function, touch: function, beginRead: function}}
 */
function useRatingRefs(mine, setMine, canRate, rewound) {
  const mineRef = useRef(mine);
  const aliveRef = useRef(true);
  const canRateRef = useRef(canRate);
  const rewoundRef = useRef(rewound);
  const writeSeqRef = useRef(0);
  const readSeqRef = useRef(0);
  /** Per key, the sequence of the newest `rate` — a response carrying an older one is dropped. */
  const latestWriteRef = useRef(new Map());
  /** Per key, the value to restore if the in-flight write(s) fail — the one held BEFORE the first. */
  const restoreToRef = useRef(new Map());
  /** A counter bumped when any write starts or settles; a key's last touch, compared with a read's start. */
  const touchClockRef = useRef(0);
  const touchedAtRef = useRef(new Map());
  /** Per key, the newest write queued or in flight: the tail the next write waits behind. */
  const queueRef = useRef(new Map());

  useEffect(() => {
    canRateRef.current = canRate;
    rewoundRef.current = rewound;
  }, [canRate, rewound]);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const commitMine = useCallback((next) => {
    mineRef.current = next;
    setMine(next);
  }, [setMine]);
  const touch = useCallback((key) => {
    touchClockRef.current += 1;
    touchedAtRef.current.set(key, touchClockRef.current);
  }, []);

  /**
   * Starts a read: takes the next read token and returns the touch clock it began at, and a `settle`
   * that says, once, whether this read may still apply (it has not settled, the hook is mounted and no
   * newer read has begun).
   */
  const beginRead = useCallback(() => {
    readSeqRef.current += 1;
    const token = readSeqRef.current;
    const startedAt = touchClockRef.current;
    let settled = false;
    const settle = () => {
      if (settled || !aliveRef.current || token !== readSeqRef.current) return false;
      settled = true;
      return true;
    };
    return { startedAt, settle };
  }, []);

  const refs = useMemo(() => ({
    mine: mineRef,
    alive: aliveRef,
    canRate: canRateRef,
    rewound: rewoundRef,
    writeSeq: writeSeqRef,
    readSeq: readSeqRef,
    latestWrite: latestWriteRef,
    restoreTo: restoreToRef,
    touchClock: touchClockRef,
    touchedAt: touchedAtRef,
    queue: queueRef,
  }), []);
  return {
    refs, commitMine, touch, beginRead,
  };
}

/**
 * Reads the range, and re-reads it when it (or the refresh key) changes. A key written, or still being
 * written, since the read began keeps its local value; a read overtaken by a newer read is dropped.
 *
 * @param {object} range `{rewound, from, to, refresh}`: the range to read, `rewound` suppressing it
 * @param {object} ctx `{refs, commitMine, beginRead, setLoadedRange, setReadFailed, setFailed, setTagFailed}`
 */
function useRangeRead({
  rewound, from, to, refresh,
}, {
  refs, commitMine, beginRead, setLoadedRange, setReadFailed, setFailed, setTagFailed,
}) {
  useEffect(() => {
    if (rewound || !from || !to) return undefined;
    const { startedAt, settle } = beginRead();
    fetchMyRatings(from, to).then((rows) => {
      if (!settle()) return;
      // A key written since this read began keeps what the writes decided.
      const before = refs.mine.current;
      const next = keepLocalWrites(
        entriesFromRows(rows),
        refs.touchedAt.current,
        refs.latestWrite.current,
        startedAt,
        before,
      );
      commitMine(next);
      setFailed((current) => stillFailed(current, before, next));
      setTagFailed((current) => stillFailed(current, before, next));
      setLoadedRange({ from, to });
      setReadFailed(false);
    }).catch(() => {
      // A failed read says nothing about what was rated; the block stays usable, the PUT is an upsert.
      // `readFailed` is how the counts and the badge, which DO state what was rated, know to stay quiet.
      if (settle()) {
        setLoadedRange({ from, to });
        setReadFailed(true);
      }
    });
    return undefined;
    // refs, commitMine and the setters never change identity: listed for the rules, not to re-run.
  }, [rewound, from, to, refresh, commitMine, refs, beginRead, setLoadedRange, setReadFailed, setFailed,
    setTagFailed]);
}

/**
 * Which in-flight and failed sets a write of this kind reports on: a star save is {@code 'rating'} (the
 * block shows its saving layout), a tag save {@code 'tag'} (the block stays where it is).
 *
 * @param {string} kind
 * @param {object} ctx
 * @returns {{setBusy: function, setFail: function, setOtherFail: function}}
 */
function setsFor(kind, ctx) {
  const isTag = kind === 'tag';
  return {
    setBusy: isTag ? ctx.setTagSaving : ctx.setSaving,
    setFail: isTag ? ctx.setTagFailed : ctx.setFailed,
    setOtherFail: isTag ? ctx.setFailed : ctx.setTagFailed,
  };
}

/**
 * The bookkeeping when a write starts: its sequence, the value to restore on failure, the touch, the
 * busy flag and the optimistic `mine`.
 *
 * @param {object} ctx
 * @param {object} job `{key, value, seen, setBusy}`
 * @returns {{seq: number, before: ?object}}
 */
function beginWrite(ctx, {
  key, value, seen, setBusy,
}) {
  const { refs } = ctx;
  refs.writeSeq.current += 1;
  const seq = refs.writeSeq.current;
  refs.latestWrite.current.set(key, seq);
  if (!refs.restoreTo.current.has(key)) refs.restoreTo.current.set(key, refs.mine.current.get(key) ?? null);
  ctx.touch(key);
  ctx.flag(setBusy, key, true);
  const before = refs.mine.current.get(key);
  ctx.commitMine(optimisticMine(refs.mine.current, key, before, value, seen));
  return { seq, before };
}

/**
 * The newest write for a slot has landed: store what the server said, and clear the slot's busy flags
 * and failures.
 *
 * @param {object} ctx
 * @param {object} sets from {@link setsFor}
 * @param {object} job `{key, before, dto, value, seen}`
 */
function settleStored(ctx, sets, {
  key, before, dto, value, seen,
}) {
  const { refs } = ctx;
  ctx.touch(key);
  refs.restoreTo.current.delete(key);
  refs.latestWrite.current.delete(key);
  ctx.commitMine(storedMine(refs.mine.current, key, before, { dto, value, seen }));
  // The newest write for the slot has settled, so NOTHING is in flight for it: clear both busy flags.
  // A write that was overtaken returns without clearing its own, so clearing only this kind's would
  // leave a tag save overtaken by a star stuck "saving" for good.
  ctx.flag(ctx.setSaving, key, false);
  ctx.flag(ctx.setTagSaving, key, false);
  ctx.flag(sets.setFail, key, false);
  // A save that lands clears the other kind's stale failure too: the record is current again.
  ctx.flag(sets.setOtherFail, key, false);
}

/**
 * The newest write for a slot failed: put back what the key held before, clear the busy flags and report
 * the failure for this kind.
 *
 * @param {object} ctx
 * @param {object} sets from {@link setsFor}
 * @param {string} key
 */
function settleFailed(ctx, sets, key) {
  const { refs } = ctx;
  ctx.touch(key);
  const previous = refs.restoreTo.current.get(key) ?? null;
  refs.restoreTo.current.delete(key);
  refs.latestWrite.current.delete(key);
  ctx.commitMine(rolledBackMine(refs.mine.current, key, previous));
  ctx.flag(ctx.setSaving, key, false);
  ctx.flag(ctx.setTagSaving, key, false);
  ctx.flag(sets.setFail, key, true);
}

/**
 * Runs one PUT and settles it, unless it was overtaken (a newer write for the key started, or the hook
 * unmounted), in which case the response is dropped whole.
 *
 * @param {object} ctx
 * @param {object} job `{kind, locationId, eventDate, eventType, requested, seen}`
 * @returns {Promise<boolean>} whether it landed; never rejects
 */
async function executeWrite(ctx, job) {
  const {
    kind, locationId, eventDate, eventType, requested, seen,
  } = job;
  const { refs } = ctx;
  if (!refs.canRate.current || refs.rewound.current) return false;
  const key = rowKey(locationId, eventDate, eventType);
  // A tag tap carries the star the slot holds NOW, read when its turn comes: it may have queued behind a
  // star save, and the star it was pressed against is no longer the one to send.
  const value = kind === 'tag' ? refs.mine.current.get(key)?.rating : requested;
  if (kind === 'tag' && value == null) return false;
  const sets = setsFor(kind, ctx);
  const { seq, before } = beginWrite(ctx, {
    key, value, seen, setBusy: sets.setBusy,
  });
  const overtaken = () => !refs.alive.current || refs.latestWrite.current.get(key) !== seq;
  try {
    const dto = await putRating({
      locationId, eventDate, eventType, rating: value, seen,
    });
    if (overtaken()) return false;
    settleStored(ctx, sets, {
      key, before, dto, value, seen,
    });
    return true;
  } catch {
    if (overtaken()) return false;
    settleFailed(ctx, sets, key);
    return false;
  }
}

/**
 * Writes are SERIALISED per slot: a tag tap while a star save is in flight (or the reverse) waits for
 * it and then runs, so two PUTs for one slot are never in the air together and the server can never
 * see them cross. With nothing pending the write starts at once (synchronously as far as its first
 * await), so the optimistic value shows without a tick's delay. {@link executeWrite} never rejects, so
 * the chain never breaks.
 *
 * @param {object} ctx
 * @param {object} job as for {@link executeWrite}
 * @returns {Promise<boolean>}
 */
function queueWrite(ctx, job) {
  const { queue } = ctx.refs;
  const key = rowKey(job.locationId, job.eventDate, job.eventType);
  const pending = queue.current.get(key);
  const run = pending
    ? pending.then(() => executeWrite(ctx, job))
    : executeWrite(ctx, job);
  queue.current.set(key, run);
  run.then(() => {
    if (queue.current.get(key) === run) queue.current.delete(key);
  });
  return run;
}

/**
 * The two write callbacks, {@code rate} and {@code rateTag}.
 *
 * @param {object} ctx `{refs, commitMine, touch, flag, setSaving, setFailed, setTagSaving, setTagFailed}`
 * @returns {{rate: function, rateTag: function}}
 */
function useRatingWrites(ctx) {
  const write = useCallback((job) => queueWrite(ctx, job), [ctx]);

  /**
   * Saves a star (or "didn't see it" with null) — and, for "didn't see it", the NOT_SEEN tag that goes
   * with it, so the record says so in its own words. {@code seen} left undefined keeps the earlier tag
   * (the server drops one the new rating contradicts).
   */
  const rate = useCallback((locationId, eventDate, eventType, value, seen) => write({
    kind: 'rating',
    locationId,
    eventDate,
    eventType,
    requested: value,
    seen: starSeen(value, seen),
  }), [write]);

  /**
   * Saves the "what did you see" tag: the SAME rating again, with {@code tag} (a name, or null to
   * clear). Refuses — resolving false, asking nothing — for a slot that holds no star: a tag needs
   * one, and "didn't see it" carries NOT_SEEN on its own.
   */
  const rateTag = useCallback(async (locationId, eventDate, eventType, tag) => {
    const held = ctx.refs.mine.current.get(rowKey(locationId, eventDate, eventType));
    if (held?.rating == null) return false;
    return write({
      kind: 'tag',
      locationId,
      eventDate,
      eventType,
      requested: held.rating,
      seen: tag ?? null,
    });
  }, [ctx, write]);

  return { rate, rateTag };
}

/**
 * The reader's own outcome ratings for the Map tab's past windows (`docs/engineering/outcome-rating-
 * plan.md` §2 #5, "The data").
 *
 * <p>Mounted in `WindowFirstMapPane`, beside the forecasts the ratings join to. Held in component
 * state ALONE — nothing in `swrCache`, `localStorage` or module scope — so a logout, which unmounts
 * the tree, cannot carry one user's ratings to the next.
 *
 * <h2>The map</h2>
 * <p>{@code mine}: {@code Map<"locationId|date|type", {rating: ?number, updatedAt: ?string}>}. A row's
 * existence is the answer: {@code rating: null} is "didn't see it", an absent key is unrated.
 *
 * <h2>Optimistic, with a rollback</h2>
 * <p>{@link rate} writes {@code mine} first, then PUTs. On failure it restores the value the key held
 * before — or deletes the key when there was none — and reports {@code saveError} for that key. The
 * error stays through the retry's own saving and clears on the next success or when
 * {@link clearSaveError} is called (the block's "Change"). Closing the card keeps it, so that the reader learns on
 * reopening that the save failed. A response
 * that has been overtaken (a newer {@code rate} for the same key started after it) is dropped whole,
 * the Ask `send` rule, so a slow answer can never repaint what a later tap decided.
 *
 * <h2>A read cannot clobber a write</h2>
 * <p>The range is re-read on mount, when the oldest known past date changes (an older day landed) and
 * when {@code refreshKey} changes (the forecasts refreshed). A key written, or still being written,
 * since a read began keeps its local value whatever that read says: the GET may have been served
 * before the PUT committed. A read overtaken by a newer read is dropped.
 *
 * <h2>Roles and the rewind</h2>
 * <p>Only ADMIN and PRO_USER ever call the PUT (the server refuses LITE with 403). A LITE account
 * makes the initial read only, once — it has no rows, a downgraded one may — and never re-reads.
 * While {@code rewound} nothing is asked for at all and {@code mine} is empty: a rewind is a
 * screenshot of the forecast as it stood, and a rating recorded later would contradict the picture
 * (plan §5 #6).
 *
 * <h2>The seen tag</h2>
 * <p>An optional "what did you see" tag (valley-mist-plan M3) rides each record as {@code seen}. {@link
 * rateTag} saves it by PUTting the SAME rating again with the tag, and it has its OWN in-flight and
 * failed sets ({@code tagSaving}, {@code tagSaveError}) so a tag save never flips the block out of its
 * "You rated" layout the way a star save does. A failed tag save rolls the record back to what it was
 * before the tag — the star was never in question — and the failure shows beside the chips.
 *
 * <p>The pure steps (keys, entries, the merge and rollback of {@code mine}) live in
 * {@code outcomeRatingsModel.js}; the write path (queue, optimistic update, settle) is the private
 * helpers above.
 *
 * @param {object} args
 * @param {?string} args.role `'ADMIN' | 'PRO_USER' | 'LITE_USER'`
 * @param {boolean} [args.rewound] whether an admin rewind is in force
 * @param {?string} args.from first event date to read, `YYYY-MM-DD`
 * @param {?string} args.to last event date to read
 * @param {*} [args.refreshKey] any value whose change means "the forecasts refreshed"
 * @returns {{
 *   mine: Map<string, {rating: ?number, updatedAt: ?string, seen?: string}>,
 *   saving: Set<string>,
 *   saveError: Set<string>,
 *   tagSaving: Set<string>,
 *   tagSaveError: Set<string>,
 *   loaded: boolean,
 *   readFailed: boolean,
 *   covers: function(string): boolean,
 *   wasRead: function(string): boolean,
 *   canRate: boolean,
 *   rate: function(number, string, string, ?number, (string|null)=): Promise<boolean>,
 *   rateTag: function(number, string, string, ?string): Promise<boolean>,
 *   clearSaveError: function(string): void
 * }}
 */
export function useOutcomeRatings({
  role, rewound = false, from, to, refreshKey = null,
}) {
  const canRate = isProRole(role);
  const isLite = role === 'LITE_USER';

  // One empty map per hook instance (never shared module state), returned while rewound.
  const [emptyMine] = useState(() => new Map());
  const [mine, setMine] = useState(() => new Map());
  const [saving, setSaving] = useState(() => new Set());
  const [failed, setFailed] = useState(() => new Set());
  const [tagSaving, setTagSaving] = useState(() => new Set());
  const [tagFailed, setTagFailed] = useState(() => new Set());
  // The range a read has landed for. A date outside it has NOT been read: its absent keys mean
  // "not asked yet", never "unrated".
  const [loadedRange, setLoadedRange] = useState(null);
  // Whether the NEWEST read that settled failed. {@code loaded} and {@code covers} count a failed read
  // as read (the block stays usable, the PUT is an upsert), but a COUNT or a BADGE states a fact about
  // what the reader has rated, and an empty {@code mine} after a failed read says nothing of the kind
  // — so a reader of those two (outcome-rating-plan.md §2 #6) stays silent while this is true.
  const [readFailed, setReadFailed] = useState(false);

  const {
    refs, commitMine, touch, beginRead,
  } = useRatingRefs(mine, setMine, canRate, rewound);
  const flag = useCallback((setter, key, on) => {
    setter((current) => toggledSet(current, key, on));
  }, []);

  // A LITE account reads once, with the range and refresh key it mounted with — never again.
  const [initial] = useState(() => ({ from, to, refreshKey }));
  useRangeRead({
    rewound,
    from: isLite ? initial.from : from,
    to: isLite ? initial.to : to,
    refresh: isLite ? initial.refreshKey : refreshKey,
  }, {
    refs, commitMine, beginRead, setLoadedRange, setReadFailed, setFailed, setTagFailed,
  });

  const writeCtx = useMemo(() => ({
    refs, commitMine, touch, flag, setSaving, setFailed, setTagSaving, setTagFailed,
  }), [refs, commitMine, touch, flag]);
  const { rate, rateTag } = useRatingWrites(writeCtx);

  /**
   * Whether the reader's ratings for an event date have been read. Not the same as {@code loaded}: an
   * older day that lands after the first read widens the range, and until that range's own read
   * returns, a slot there has no record HERE only because nobody has asked — a block offered for it
   * would show an empty grid over a rating the reader may already have made, and a tap would
   * overwrite it. A failed read counts as read (the PUT is an upsert and nothing better is known); a
   * LITE reader, who cannot write, needs only the first read.
   */
  const covers = useCallback(
    (date) => coversDate(rewound, isLite, loadedRange, date),
    [rewound, isLite, loadedRange],
  );

  /**
   * Whether the server was actually ASKED about an event date: the date lies in the range a read
   * has landed for, for every role. Stricter than {@link covers}, which says "a block may be offered"
   * and so is true for a LITE reader's every date after the first read (a LITE reader cannot write
   * and re-reads nothing). A count or a badge states a fact about what was rated, so it needs this:
   * an older day a LITE reader has since loaded was never read, and "Not rated" there would be a guess.
   */
  const wasRead = useCallback(
    (date) => wasReadDate(rewound, loadedRange, date),
    [rewound, loadedRange],
  );

  const clearSaveError = useCallback((key) => {
    flag(setFailed, key, false);
    flag(setTagFailed, key, false);
  }, [flag]);

  return useMemo(() => ({
    mine: rewound ? emptyMine : mine,
    saving,
    saveError: failed,
    tagSaving,
    tagSaveError: tagFailed,
    loaded: !rewound && loadedRange != null,
    readFailed: !rewound && readFailed,
    covers,
    wasRead,
    canRate,
    rate,
    rateTag,
    clearSaveError,
  }), [rewound, emptyMine, mine, saving, failed, tagSaving, tagFailed, loadedRange, readFailed, covers, wasRead,
    canRate, rate, rateTag, clearSaveError]);
}
