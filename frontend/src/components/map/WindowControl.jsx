import { useMemo, useRef } from 'react';
import { useOutsideDismiss } from '../../hooks/useOutsideDismiss.js';
import { useRowFocusRescue } from '../../hooks/useRowFocusRescue.js';
import { useFitToFrame } from '../../hooks/useFitToFrame.js';
import { verdictsScope } from '../../utils/mapVerdict.js';
import { verdictScopeText } from '../../utils/reachLens.js';
import { VERDICT_LABEL } from '../../utils/windowFirstCards.js';
import Caret from '../shared/Caret.jsx';
import Chevron from '../shared/Chevron.jsx';
import WindowMenu from './WindowControlMenu.jsx';
import {
  HighWaterVerdict, KindChip, Medallion, StepTick, VerdictCell,
} from './WindowControlParts.jsx';
import {
  useBetterFit, useFlashPhase, useMenuScroll, useOpenState, useWindowActions,
} from './useWindowControl.js';
import {
  noStoredLineOf, nightPillName, pillPopupProps, prevDescribedBy, prevLabel, showEarlierGroup, splitDayGroups,
  statusText, stepName, verdictOfRow, verdictAt, windowPosition, withPropDefaults,
} from './windowControlModel.js';
import {
  ControlViewPropTypes, StatusLinesPropTypes, StepButtonPropTypes, PillBodyPropTypes,
  ActivePillContentPropTypes, PillVerdictSlotPropTypes, WindowPillPropTypes, BetterLinePropTypes,
  WindowControlPropTypes
} from './windowControlPropTypes.js';

// Re-exported: the peek sheet, the window and region panels and the tests import these from here.
export { FADE_MS, FLASH_MS } from './useWindowControl.js';
export { KindChip, PICK_TEXT, RatedCell } from './WindowControlParts.jsx';

/**
 * The Map tab's single chronological window control — map-tab-v2-plan.md §3 P6,
 * docs/design/map-tab-v2/README.md "1. The window control".
 *
 * <p>One pill (kind chip · label · time · caret), flanked by `‹ ›` steppers, opening a day-grouped
 * dropdown that states each event's best achievable score — "choosing a window is then an informed
 * act rather than a guess" (README). This is the whole reason the menu computes a figure at all:
 * it is not decoration, it is what makes the choice informed.
 *
 * <p>Pure presentation over `utils/mapEvents.js`'s built EV list — this component owns no fetching
 * and derives no score; every row it draws is exactly what it was handed.
 *
 * <h2>Keyboard is scoped to this control, not the document</h2>
 *
 * <p>`←`/`→` step and `Esc` closes the dropdown, via a local `onKeyDown` on this component's own
 * wrapper — bubbling from whichever descendant has focus, never a `document` listener. The Map
 * pane is never unmounted (only hidden), so a global key listener would keep firing for a control
 * that is not on screen; a listener scoped to this subtree cannot.
 *
 * <p>The dropdown's own outside-click dismissal (a `document.mousedown` listener, matching this
 * app's existing disclosure idiom in `HealthIndicator.jsx`/`InfoTip.jsx`) is a different case and
 * does not carry the same risk: it can only ever close state that is not visible when it fires
 * from another tab, never act on anything.
 *
 * <h2>Optionally controlled, for menu exclusivity (map-tab-v2-plan.md §3 P7)</h2>
 *
 * <p>P7 adds a second popover to the same map pane (`FiltersPopover`), and "opening one closes the
 * others" needs one caller-owned source of truth. Passing both {@code open} and
 * {@code onOpenChange} puts this component in CONTROLLED mode — the caller's boolean becomes the
 * only truth and every internal open/close (pill click, row selection, a stepper closing the menu,
 * outside click, `Escape`) is reported upward instead of applied to local state. Omitting both
 * keeps the original uncontrolled behaviour byte-for-byte, which is what every test written before
 * P7 already exercises and what the Plan-tab overlay would fall back to if it ever mounted this
 * control (it does not, today).
 */
export default function WindowControl(props) {
  const { events, activeIndex, onSelect, open: openProp } = props;
  const {
    onOpenChange, verdicts, scopeIsArea,
    onOpenWindowPanel, pillRef: pillRefProp, pillOverride, registerStep, canLoadOlder,
    olderDayLabel, olderDayLoadingLabel, onLoadOlderDay, emptyOlderDayLabel, ratedCounts, thinCounts,
    betterNext, auroraDoor, shaped, auroraAlertNight, auroraAlertLevel, flashKey,
  } = withPropDefaults(props);
  const flashPhase = useFlashPhase(flashKey);
  const { open, setOpen } = useOpenState(openProp, onOpenChange);
  const rootRef = useRef(null);
  const menuRef = useRef(null);
  // Opens down from the pill, so the frame's bottom edge is the one it can run past.
  useFitToFrame(menuRef, rootRef, { direction: 'down', open });
  useMenuScroll(menuRef, open);
  /**
   * ⚠️ **The pill is this tab's return address, and `MapView` needs to reach it.** Two routes it
   * owns destroy their own trigger and must leave focus somewhere stable inside the pane, or it
   * falls to `<body>` where the pane's React `onKeyDown` never fires and `useDialogFocus` records
   * nothing to restore to: closing a drilldown panel with its ✕, and handing off to the four-day
   * sheet from a region row. The caller may therefore supply the ref; the internal uses below are
   * unchanged (map-landing-plan.md §4 #40).
   */
  const ownPillRef = useRef(null);
  const pillRef = pillRefProp ?? ownPillRef;
  /** The "is better" line, so a key pressed ON it can be told apart from one pressed on the pill. */
  const betterRef = useRef(null);

  // Stepping from "nowhere" is ambiguous — the map is on a date/event the list has no row for.
  // Both ends are disabled rather than guessing which direction "next" means. `loadable` is "one more
  // stored day can be fetched" (while true the control is NOT at its start even on the oldest window,
  // because `‹` there fetches rather than stepping); `loading` is the fetch in flight, which disables
  // both steppers and the Load row (outcome-rating-plan.md §2 #2, O3b, §4 #10).
  const position = windowPosition({
    events, activeIndex, canLoadOlder, onLoadOlderDay, olderDayLabel, olderDayLoadingLabel,
  });
  const { active, loadable, loading, atStart, atEnd, prevLoads } = position;
  const activeVerdict = verdictOfRow(active, verdicts);
  const listScope = verdictsScope(verdicts);
  const listScopeText = verdictScopeText(listScope);

  // A press on the MAP never dismisses — `useOutsideDismiss` carries that rule for all four map
  // panels, so they cannot drift apart. No `enabled` gate here: this dropdown is not a
  // `BottomSheet` on any viewport, so it is never portalled outside `rootRef`.
  useOutsideDismiss({ open, rootRef, onDismiss: () => setOpen(false) });
  const { showBetter, betterHadFocus } = useBetterFit({
    rootRef, pillRef, betterRef, noEvents: events.length === 0, active, activeVerdict, betterNext, thinCounts,
    loading, scopeIsArea,
  });

  // A row can leave this open menu with nobody pressing anything — the EV list is rebuilt against
  // the clock, so last night's rows go at dawn (D-14) and yesterday's filler solar rows at UK
  // midnight. The pill is where focus goes if the row holding it does; see the hook for why it only
  // ever acts on that transition.
  const rowFocus = useRowFocusRescue({
    active: open, rowIds: events.map((row) => row.id), fallbackRef: pillRef,
  });
  /**
   * Two sets of day groups, each grouped by date in the list's own order (the list is already
   * chronological): the EARLIER group (every PAST row) and the future groups (everything else).
   *
   * <p>⚠️ <b>One date can be in BOTH, and must not be deduped.</b> At Thu 08:15 today's elapsed
   * sunrise is a past row (under the EARLIER sub-header {@code Today}) and its sunset is not (under
   * the future group {@code THU 15 · today}), so a key of {@code group.date} alone would collide;
   * the keys carry their set. A night row of the SAME date as a past solar row (yesterday's astro
   * night, kept on screen until dawn) sits in the future set the same way.
   */
  const { earlierGroups, laterGroups } = useMemo(() => splitDayGroups(events), [events]);
  // The EARLIER header is drawn when there is anything under it: a past row, or a day to fetch.
  // So does a day that loaded empty: its line is the group's content when nothing else is (the T-4 floor).
  const noStoredLine = noStoredLineOf(emptyOlderDayLabel);
  const actions = useWindowActions({
    events, activeIndex, onSelect, setOpen, open, rootRef, pillRef, betterRef, betterNext,
    loadable, loading, prevLoads, atStart, atEnd, onLoadOlderDay, registerStep,
  });

  // Genuinely nothing to show — no briefing, no forecast domain, nothing fetched yet. Distinct
  // from `!active`: an EMPTY list has no dropdown to offer either, where a non-empty list
  // with no matching row still has somewhere useful for the pill to send the reader.
  if (events.length === 0) return null;

  return (
    <ControlView
      view={{
        events, activeIndex, verdicts, scopeIsArea, shaped, thinCounts, ratedCounts, betterNext, auroraDoor,
        olderDayLabel, olderDayLoadingLabel, onOpenWindowPanel, pillOverride, auroraAlertNight, auroraAlertLevel,
        ...position, activeVerdict, noStoredLine, listScope, listScopeText, earlierGroups, laterGroups,
        open, setOpen, rootRef, menuRef, pillRef, betterRef, betterHadFocus, flashPhase, showBetter, rowFocus, actions,
      }}
    />
  );
}

/** Draws the control from the view model {@link WindowControl} builds; owns no state of its own. */
function ControlView({ view }) {
  const {
    events, activeIndex, verdicts, atStart, atEnd, onlyOneWindow, prevLoads, olderDayLabel, noStoredLine, loading,
    open, setOpen, rootRef, betterRef, betterHadFocus, flashPhase, showBetter, actions,
  } = view;
  return (
    // The div itself is not interactive — every real affordance inside it (the pill, the two
    // steppers, each dropdown row) is a native `<button>`. `onKeyDown` here exists purely to
    // catch `ArrowLeft`/`ArrowRight`/`Escape` bubbling up from whichever of those has focus, which
    // is what "scoped to the map pane, never document-global" (map-tab-v2-plan.md §3 P6) means in
    // practice — a `document` listener would keep firing for a control that is not on screen,
    // since the Map pane is never unmounted (only hidden).
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      ref={rootRef}
      data-testid="wf-win-control"
      className="wf-win-control"
      data-better={showBetter ? '' : undefined}
      data-flash={flashPhase}
      onKeyDown={actions.onKeyDown}
    >
      <StatusLines view={view} />
      <StepButton
        testId="wf-win-prev"
        /* On the oldest window with a day to fetch, `‹` does a different thing and says so: the name
           is what it will fetch, not "Previous event" (outcome-rating-plan.md §2 #2, §4 #17). */
        label={prevLabel({ prevLoads, olderDayLabel, activeIndex, atStart, events, verdicts })}
        /* At the T-4 floor the disabled `‹` is explained by the status line (the same sentence the menu
           shows), so a reader who lands on it with the menu closed is told why. */
        describedBy={prevDescribedBy({ atStart, noStoredLine, loading, onlyOneWindow })}
        disabled={atStart}
        onPress={() => actions.step(-1)}
        glyph={'\u2039'}
        tickVerdict={atStart ? null : verdictAt(events, verdicts, activeIndex - 1)}
      />

      <WindowPill {...pillProps(view)} />

      {showBetter && (
        <BetterLine
          betterRef={betterRef}
          hadFocusRef={betterHadFocus}
          betterNext={view.betterNext}
          tier={view.activeVerdict?.tier}
          onPress={actions.pressBetter}
        />
      )}

      <StepButton
        testId="wf-win-next"
        label={stepName('Next event', activeIndex + 1, atEnd, events, verdicts)}
        describedBy={onlyOneWindow ? 'wf-win-only' : undefined}
        disabled={atEnd}
        onPress={() => actions.step(1)}
        glyph={'\u203A'}
        tickVerdict={atEnd ? null : verdictAt(events, verdicts, activeIndex + 1)}
      />

      {open && <WindowMenu {...menuProps(view)} setOpen={setOpen} />}
    </div>
  );
}

ControlView.propTypes = ControlViewPropTypes;

/** The pill's props, picked from the view model. */
function pillProps(view) {
  const {
    pillRef, pillOverride, open, setOpen, loading, olderDayLoadingLabel, active, activeVerdict, shaped, scopeIsArea,
    thinCounts, auroraAlertNight, auroraAlertLevel,
  } = view;
  return {
    pillRef, pillOverride, open, setOpen, loading, olderDayLoadingLabel, active, activeVerdict, shaped, scopeIsArea,
    thinCounts, auroraAlertNight, auroraAlertLevel,
  };
}

/** The open menu's props, picked from the view model. */
function menuProps(view) {
  const { actions, active, loadable, loading, noStoredLine, olderDayLabel } = view;
  return {
    menuRef: view.menuRef,
    head: {
      showEarlier: showEarlierGroup(view.earlierGroups, loadable, noStoredLine),
      noStoredLine, loadable, loading, olderDayLabel, onLoadOlder: actions.loadOlder,
    },
    list: {
      earlierGroups: view.earlierGroups, laterGroups: view.laterGroups, listScope: view.listScope, listScopeText: view.listScopeText,
    },
    rowProps: {
      activeId: active?.id,
      selectRow: actions.selectRow,
      shaped: view.shaped,
      verdicts: view.verdicts,
      auroraAlertNight: view.auroraAlertNight,
      auroraAlertLevel: view.auroraAlertLevel,
    },
    rowFocus: view.rowFocus,
    ratedCounts: view.ratedCounts,
    onOpenWindowPanel: view.onOpenWindowPanel,
    auroraDoor: view.auroraDoor,
    pillRef: view.pillRef,
  };
}

/**
 * The fetch's one announcement. The pill keeps focus while its text changes to `Loading …`, and a
 * content change under focus is not reliably spoken, so this region (mounted ALWAYS, since a
 * live region must exist before its text changes) says it. It also says an older day that loaded
 * with no rows (`No stored forecast for Fri 16`), the one other thing the press does. The one-window
 * reason beside it is what the two disabled steppers point at.
 */
function StatusLines({ view }) {
  const { loading, olderDayLoadingLabel, noStoredLine, onlyOneWindow } = view;
  return (
    <>
      <span role="status" id="wf-win-status" className="sr-only" data-testid="wf-win-status">
        {statusText(loading, olderDayLoadingLabel, noStoredLine)}
      </span>
      {onlyOneWindow && (
        <span id="wf-win-only" className="sr-only" data-testid="wf-win-only">Only one window</span>
      )}
    </>
  );
}

StatusLines.propTypes = StatusLinesPropTypes;

/** A `‹` / `›` stepper: its glyph and the verdict tick of the neighbour it would step to. */
function StepButton({ testId, label, describedBy, disabled, onPress, glyph, tickVerdict }) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={label}
      className="wf-win-step"
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={onPress}
    >
      {glyph}
      <StepTick verdict={tickVerdict} />
    </button>
  );
}

StepButton.propTypes = StepButtonPropTypes;

/**
 * What the pill holds, by state: the older-day fetch in flight (§2 #2, §4 #10; not timed, it lasts as long as the
 * request does), the active window's content, or "No forecast" (the map is on a date/event this list has no row
 * for — an ordinary state, not an error, which still opens the dropdown exactly like the retired `<select>`'s own
 * `No forecast window` option did, so the reader is never stuck with no way back).
 */
function PillBody({
  loading, olderDayLoadingLabel, active, activeVerdict, scopeIsArea, thinCounts, auroraAlertNight, auroraAlertLevel,
}) {
  if (loading) {
    // The label class keeps the pill's flex/overflow behaviour; `wf-win-loading` is the
    // state's own hook.
    return (
      <span className="wf-win-label wf-win-loading" data-testid="wf-win-loading">
        {`Loading ${olderDayLoadingLabel}…`}
      </span>
    );
  }
  if (!active) return <span className="wf-win-label" data-testid="wf-win-no-match">No forecast</span>;
  return (
    <ActivePillContent
      active={active}
      activeVerdict={activeVerdict}
      scopeIsArea={scopeIsArea}
      thinCounts={thinCounts}
      auroraAlertNight={auroraAlertNight}
      auroraAlertLevel={auroraAlertLevel}
    />
  );
}

PillBody.propTypes = PillBodyPropTypes;

/** The pill's content for the window on screen: kind chip, day, time, pick medallion, and past tag or verdict. */
function ActivePillContent({
  active, activeVerdict, scopeIsArea, thinCounts, auroraAlertNight, auroraAlertLevel,
}) {
  return (
    <>
      <KindChip row={active} auroraAlertNight={auroraAlertNight} auroraAlertLevel={auroraAlertLevel} />
      {' '}
      {/* The kind chip already reads SUNRISE/SUNSET, so the pill text is the day-only
          form — `dayLabel`, never `label` (map-tab-v2-plan.md's kind-chip dedup). Falls
          back to `label` for a caller that predates the field, rather than rendering
          nothing. */}
      <span className="wf-win-label">{active.dayLabel ?? active.label}</span>
      {' '}
      {active.time && <span className="wf-win-time">{active.time}</span>}
      {/* ⚠️ Defensive, not load-bearing in a browser. The glued reading "20:28Also goodWorth
          iteverywhere in your area" is jsdom's: it computes no layout, so these flex items
          read as `display: inline` to it. In a browser `.wf-win-pill` is `display: flex` at
          every width — no media query changes it — so these are flex items, blockified
          whatever their own display, and every engine spaces them itself: removing each of
          these separators changed no accessible name (measured 2026-09-11 at 1280px and
          375px by Playwright's accessible-name algorithm over Chromium's, WebKit's and
          Firefox's layout; Chromium's native accessibility tree agreed on 2026-09-14, at
          1400px and 375px). The breakpoint rules that do change a
          `display` or `position` in here (hiding the region at ≤639px and the pick at
          ≤389px, taking the pick's words out of flow at ≤811px) leave the pill flex.
          They stay because they state the boundary in the DOM and jsdom's reading needs
          them. Rule and method: `WindowGlanceLanes`'s class doc. */}
      {' '}
      <Medallion kind={active.pickKind} />
      {' '}
      <PillVerdictSlot
        active={active}
        activeVerdict={activeVerdict}
        scopeIsArea={scopeIsArea}
        ratedCount={thinCounts?.get(active.id) ?? null}
      />
    </>
  );
}

ActivePillContent.propTypes = ActivePillContentPropTypes;

/**
 * Where a verdict would be: a PAST window (outcome-rating-plan.md §2 #2) wears a `Past` tag — it is
 * `served: false`, so it has no verdict, tint or tick, and the pill states what it IS. The DOM text is "Past" —
 * the stylesheet uppercases it — so the accessible name says "past" in words. The High-water row wears its
 * neutral "Big seas"; every other window its verdict cell.
 */
function PillVerdictSlot({ active, activeVerdict, scopeIsArea, ratedCount }) {
  if (active.past) return <span className="wf-win-past" data-testid="wf-win-past">Past</span>;
  if (active.kind === 'hw') return <HighWaterVerdict />;
  return <VerdictCell verdict={activeVerdict} scopeIsArea={scopeIsArea} ratedCount={ratedCount} />;
}

PillVerdictSlot.propTypes = PillVerdictSlotPropTypes;

/**
 * The pill button. ⚠️ **The phone override carries the pill's popup semantics with it**
 * (map-mobile-sheet-plan.md §3 M2 task 4) — on the phone the pill body opens the peek
 * sheet's Windows section instead of this dropdown, so `aria-haspopup="listbox"`,
 * `aria-controls="wf-win-listbox"` and an `aria-expanded` derived from THIS component's own
 * `open` would all be false claims: there is no listbox to open, nothing here controls
 * `wf-win-listbox`, and `open` never turns true on the phone (nothing sets `openMapMenu` to
 * `'window'` there). `pillOverride` is the small contract that replaces all three at once
 * rather than leaving two of them stale beside a correct third.
 *
 * <p>The default's `aria-controls` names the LISTBOX, not the popup box around it. The popup holds rows that
 * choose no window (the EARLIER header and Load row, the drilldown row) beside the listbox, so
 * `role="listbox"` sits on an inner element — and a trigger declaring `aria-haspopup="listbox"` while
 * `aria-controls` pointed at a generic container left JAWS's "move to controlled element" landing on an unnamed
 * div. The id and the role belong on one element.
 */
function WindowPill({
  pillRef, pillOverride, open, setOpen, loading, olderDayLoadingLabel, active, activeVerdict, shaped, ...bodyProps
}) {
  return (
    <button
      ref={pillRef}
      type="button"
      data-testid="wf-win-pill"
      /* The tint is an inset left bar plus a matching border, keyed off the tier. A night row and
         an unscored one both carry no tier and so no tint, which is the design's own rule. */
      data-tier={activeVerdict?.tier || undefined}
      className="wf-win-pill"
      aria-label={loading ? undefined : nightPillName(active, shaped)}
      title={active?.rosterNote || undefined}
      /* The older-day fetch in flight: the pill says so (below) and is the one busy element. */
      aria-busy={loading || undefined}
      {...pillPopupProps(pillOverride, open, setOpen)}
    >
      <PillBody
        loading={loading}
        olderDayLoadingLabel={olderDayLoadingLabel}
        active={active}
        activeVerdict={activeVerdict}
        {...bodyProps}
      />
      {pillOverride
        ? <Chevron open={Boolean(pillOverride.expanded)} docked="bottom" />
        : <Caret />}
    </button>
  );
}

WindowPill.propTypes = WindowPillPropTypes;

/**
 * The "is better" line: a SIBLING of the pill, never inside it, since the pill is itself a `<button>`. Its
 * accessible name is its text (the `›` is aria-hidden; no `aria-label`, which would replace the content), and the
 * tier word rides `aria-describedby` so a screen reader hears the reason the stepper tick gives a sighted reader.
 * `data-tier` is the ACTIVE window's, so the border matches the pill's tint. The description span is OUTSIDE the
 * button: inside it, it would join the button's name.
 */
function BetterLine({ betterRef, hadFocusRef, betterNext, tier, onPress }) {
  return (
    <>
      <button
        ref={betterRef}
        type="button"
        data-testid="wf-win-better"
        className="wf-win-better"
        data-tier={tier || undefined}
        aria-describedby="wf-win-better-why"
        onClick={onPress}
        onFocus={() => { hadFocusRef.current = true; }}
        // Focus moving to another element clears it; a blur to nowhere (the node leaving the DOM)
        // does not, which is exactly the case the rescue is for.
        onBlur={(e) => { if (e.relatedTarget) hadFocusRef.current = false; }}
      >
        {betterNext.text}
        <span aria-hidden="true">{'\u00a0›'}</span>
      </button>
      <span id="wf-win-better-why" data-testid="wf-win-better-why" className="sr-only">
        {VERDICT_LABEL[betterNext.tier]}
      </span>
    </>
  );
}

BetterLine.propTypes = BetterLinePropTypes;

WindowControl.propTypes = WindowControlPropTypes;
