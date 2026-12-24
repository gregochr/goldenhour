import { useEffect, useRef } from 'react';
import { EVENT_KIND } from '../../utils/mapEvents.js';
import { dayName } from '../../utils/dayNames.js';
import { otherWindow } from '../../utils/mapPeek.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useOlderDayLanding({
  datesOut, dialogsOut, eventsOut, mapScreen, menusOut, props, rowWritersOut,
}) {
  const { activeEvIndex, activeMapEvent, evVerdicts, mapEvents } = eventsOut;
  const { applyEvRow } = rowWritersOut;
  const { canLoadOlder, emptyOlderDayDate, olderDayDate, olderDayLoading, onLoadOlderDay } = props;
  const { mapTodayStr } = datesOut;
  const { setOpenMapMenu } = menusOut;
  const { winPillRef } = dialogsOut;
  /**
   * The older-day fetch's selection landing (outcome-rating-plan.md §2 #2, §4 #11): when a day the
   * reader asked for lands, selection moves to that day's SUNSET window if it has one, else its
   * SUNRISE — from `‹`, `←` AND the Load row alike, so the next `‹` steps to that day's sunrise. A day
   * that comes back with no rows (a loaded-empty day, or a failed fetch) has no row to land on: it
   * moves nothing. A loaded-empty day is named by the menus and the status region instead (§4 #15 as
   * amended 2026-10-17); a failed fetch reports through `error`. And a reader who picked another window
   * while the fetch was out (a chip, the Ask handoff) keeps theirs — the landing is only for the window the press started from.
   *
   * <p>Choosing a row of the day that just landed is a lookup over the EV list the pill already holds —
   * the already-licensed filter/map/select class (CLAUDE.md Backend-heavy); it reads no rating.
   *
   * <p>`pending` is set by {@link startOlderLoad} and matched to `loadingDate`, the date this effect last
   * saw loading, so a press the hook refused (nothing loading ever follows) can never land on a later
   * day's arrival. Keyed on `olderDayLoading` alone: the render in which it goes null is the one that
   * already carries the merged rows, because the hook batches the two updates.
   */
  const olderLanding = useRef({ pending: null, loadingDate: null });
  useEffect(() => {
    const state = olderLanding.current;
    if (olderDayLoading) {
      state.loadingDate = olderDayLoading;
      return;
    }
    const loaded = state.loadingDate;
    state.loadingDate = null;
    const { pending } = state;
    if (!loaded || !pending || pending.date !== loaded) return;
    state.pending = null;
    // The async wrapper is this file's own idiom for `react-hooks/set-state-in-effect`.
    void (async () => {
      if ((activeMapEvent?.id ?? null) !== pending.fromId) return;
      const dayRows = mapEvents.filter((row) => row.kind === EVENT_KIND.SOLAR && row.date === loaded);
      const landing = dayRows.find((row) => row.eventType === 'SUNSET')
        ?? dayRows.find((row) => row.eventType === 'SUNRISE');
      // Not a press: the ‹ that asked for this day is, and it overtook the Ask choice then.
      if (landing) applyEvRow(landing);
    })();
    // The loading edge IS the trigger; the rows and the active window are read at the moment it fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [olderDayLoading]);

  /**
   * The Load row's, `‹`'s and `←`'s common start (outcome-rating-plan.md §2 #2). Records the window
   * the press started from, so a landing can tell the reader moved on, and hands the day to fetch to
   * the parent. The CALLERS close the menu and move focus to the pill first (the control's own handler,
   * and {@link loadOlderFromPeek}): this runs after that, on the same press.
   */
  function startOlderLoad() {
    if (!canLoadOlder || !olderDayDate || olderDayLoading || !onLoadOlderDay) return;
    olderLanding.current.pending = { date: olderDayDate, fromId: activeMapEvent?.id ?? null };
    mapScreen?.overtakeAsk?.();
    onLoadOlderDay(olderDayDate);
  }

  /** The phone sheet's Load row: close the sheet and move focus to the pill HERE, before the state change. */
  function loadOlderFromPeek() {
    winPillRef.current?.focus();
    setOpenMapMenu(null);
    startOlderLoad();
  }
  const olderDayLabel = olderDayDate ? dayName(olderDayDate, mapTodayStr).label : null;
  // The most recently loaded older day, if it had no rows: the calendar form (`Fri 16`), since the line
  // is a sentence about that one day (outcome-rating-plan.md §4 #15, amended 2026-10-17).
  const emptyOlderDayLabel = emptyOlderDayDate ? dayName(emptyOlderDayDate, mapTodayStr).date : null;
  const olderDayLoadingLabel = olderDayLoading ? dayName(olderDayLoading, mapTodayStr).label : null;

  /**
   * The peek sheet's "Other windows" button value (map-mobile-sheet-plan.md §3 M2 task 3) — a scan
   * over the SAME `mapEvents`/`evVerdicts` the pill and the Windows section both already read, never
   * a second roster. Phone only; harmless to compute on desktop (it is simply never rendered there).
   */
  const peekOtherWindow = otherWindow(mapEvents, activeEvIndex, evVerdicts);
  const peekOtherWindowVerdict = peekOtherWindow ? (evVerdicts.get(peekOtherWindow.id) ?? null) : null;

  return {
    emptyOlderDayLabel, loadOlderFromPeek, olderDayLabel, olderDayLoadingLabel, peekOtherWindow,
    peekOtherWindowVerdict, startOlderLoad,
  };
}