import { useMemo, useRef } from 'react';
import PropTypes from 'prop-types';
import { useOlderDayFailureLine } from '../../context/OlderDayFailureContext.jsx';
import { useOutsideDismiss } from '../../hooks/useOutsideDismiss.js';
import { useRowFocusRescue } from '../../hooks/useRowFocusRescue.js';
import { useFitToFrame } from '../../hooks/useFitToFrame.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { verdictsScope } from '../../utils/mapVerdict.js';
import { verdictScopeText } from '../../utils/reachLens.js';
import { VERDICT_LABEL } from '../../utils/windowFirstCards.js';
import Caret from '../shared/Caret.jsx';
import Chevron from '../shared/Chevron.jsx';
import { SunDown, SunUp } from '../shared/SunGlyphs.jsx';
import WindowMenu from './WindowControlMenu.jsx';
import RowClock from './RowClock.jsx';
import SunNightSwitch from './SunNightSwitch.jsx';
import {
  HighWaterVerdict, Medallion, StepTick, VerdictCell,
} from './WindowControlParts.jsx';
import { useShowerNames } from './useShowerNames.js';
import { nightSegment } from '../../utils/mapSequences.js';
import {
  useBetterFit, useClearOlderDayFailure, useFlashPhase, useMenuScroll, useOpenState, usePulldownFocus, useUnsaidLine,
  useWindowActions,
} from './useWindowControl.js';
import {
  kindText, noStoredLineOf, nightPillName, pillPopupProps, prevDescribedBy, prevLabel, showEarlierGroup,
  splitDayGroups, statusText, stepName, verdictOfRow, verdictAt, windowPosition, withPropDefaults,
} from './windowControlModel.js';
import {
  ControlViewPropTypes, StatusLinesPropTypes, StepButtonPropTypes, PillBodyPropTypes,
  ActivePillContentPropTypes, PillVerdictSlotPropTypes, WindowPillPropTypes, BetterLinePropTypes,
  WindowControlPropTypes
} from './windowControlPropTypes.js';

// Re-exported: the peek sheet, the window and region panels and the tests import these from here.
export { FADE_MS, FLASH_MS } from './useWindowControl.js';
export { KindChip, PICK_TEXT, RatedCell } from './WindowControlParts.jsx';

/** What the `›` stepper says on the last night (night-nav-plan.md "Navigation"). */
const LAST_NIGHT = 'Nights are forecast four days ahead';

/**
 * The Map tab's single chronological window control — map-tab-v2-plan.md §3 P6,
 * docs/design/map-tab-v2/README.md "1. The window control".
 *
 * <p>The Sun / Night switch, then one pill (label · time · caret) flanked by `‹ ›` steppers, opening a day-grouped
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
    olderDayLabel, olderDayLoadingLabel, onLoadOlderDay, emptyOlderDayLabel, ratedCounts, thinCounts, todayStr,
    betterNext, shaped, nightNav, flashKey, pulldown,
  } = withPropDefaults(props);
  const showerNames = useShowerNames();
  const inNight = nightNav?.mode === 'night';
  const switchShown = Boolean(nightNav?.nightOffered);
  const flashPhase = useFlashPhase(flashKey);
  const { open, setOpen } = useOpenState(openProp, onOpenChange);
  const rootRef = useRef(null);
  const menuRef = useRef(null);
  // Opens down from the pill, so the frame's bottom edge is the one it can run past.
  // ⚠️ Phone: the dropdown is exactly what it was (one scroll box, no fit, no head/body split), so both stand down.
  const isMobile = useIsMobile();
  useFitToFrame(menuRef, rootRef, { direction: 'down', open, disabled: isMobile });
  useMenuScroll(menuRef, open, { split: !isMobile });
  /** The pill, so the menu's rows can hand focus back to the control that opened the menu. */
  /**
   * ⚠️ **The pill is this tab's return address, and `MapView` needs to reach it.** Two routes it
   * owns destroy their own trigger and must leave focus somewhere stable inside the pane, or it
   * falls to `<body>` where the pane's React `onKeyDown` never fires and `useDialogFocus` records
   * nothing to restore to: closing a drilldown panel with its ✕. The caller may therefore supply the ref; the internal uses below are
   * unchanged (map-landing-plan.md §4 #40).
   */
  const ownPillRef = useRef(null);
  const pillRef = pillRefProp ?? ownPillRef;
  /** The "is better" line, so a key pressed ON it can be told apart from one pressed on the pill. */
  const betterRef = useRef(null);

  // The list's position terms (active row, `loadable`, `loading`, either end, the one-window case, `prevLoads`):
  // see `windowPosition` for why each exists.
  const position = windowPosition({
    events, activeIndex, canLoadOlder, onLoadOlderDay, olderDayLabel, olderDayLoadingLabel,
  });
  const { active, loadable, loading, atStart, atEnd, prevLoads } = position;
  const activeVerdict = verdictOfRow(active, verdicts);
  // Verdicts are about Sun windows: Night carries none, and says no scope for them.
  const listScope = verdictsScope(inNight ? null : verdicts);
  const listScopeText = verdictScopeText(listScope);

  // A press on the MAP never dismisses — `useOutsideDismiss` carries that rule for all four map
  // panels, so they cannot drift apart. No `enabled` gate here: this dropdown is not a
  // `BottomSheet` on any viewport, so it is never portalled outside `rootRef`.
  useOutsideDismiss({ open, rootRef, onDismiss: () => setOpen(false) });
  // The phone's pull-down (Fell F5e): a non-modal popover on the stepper, closed by an outside press like the menu.
  const pulldownOpen = Boolean(pulldown?.phone && pulldown.open);
  const pulldownToggleRef = useRef(null);
  useOutsideDismiss({ open: pulldownOpen, rootRef, onDismiss: () => pulldown.onOpenChange(false) });
  usePulldownFocus(pulldownOpen, pulldownToggleRef);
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
  // Older stored days are Sun windows: Night says nothing about them.
  const noStoredLine = inNight ? null : noStoredLineOf(emptyOlderDayLabel);
  const actions = useWindowActions({
    events, activeIndex, onSelect, setOpen, open, rootRef, menuRef, pillRef, betterRef, betterNext,
    loadable, loading, prevLoads, atStart, atEnd, onLoadOlderDay, registerStep,
  });

  // A failed older-day load, said here until a retry, another window or the view closing.
  useClearOlderDayFailure(active?.id, loading);
  const failedLine = useOlderDayFailureLine({ loadable, loading, olderDayLabel, todayStr });

  const unsaidLine = useUnsaidLine(noStoredLine, failedLine, atStart);

  // Genuinely nothing to show — no briefing, no forecast domain, nothing fetched yet. Distinct
  // from `!active` below: an EMPTY list has no dropdown to offer either, where a non-empty list
  // with no matching row still has somewhere useful for the pill to send the reader. The Sun / Night
  // switch stays, or a Night with nothing to show would have no way back to Sun.
  if (events.length === 0 && !switchShown) return null;

  return (
    <ControlView
      view={{
        events, activeIndex, verdicts, scopeIsArea, shaped, thinCounts, ratedCounts, betterNext, todayStr,
        olderDayLabel, olderDayLoadingLabel, onOpenWindowPanel, pillOverride, nightNav, inNight, switchShown,
        showerNames,
        ...position, activeVerdict, noStoredLine, listScope, listScopeText, earlierGroups, laterGroups,
        pulldown, pulldownOpen, pulldownToggleRef,
        isMobile, open, setOpen, rootRef, menuRef, pillRef, betterRef, betterHadFocus, flashPhase, showBetter, rowFocus, actions,
        failedLine, unsaidLine,
      }}
    />
  );
}

/** Draws the control from the view model {@link WindowControl} builds; owns no state of its own. */
function ControlView({ view }) {
  const {
    events, setOpen, rootRef, flashPhase, showBetter, actions, failedLine, isMobile, switchShown, nightNav, todayStr,
  } = view;
  // The failure takes the "is better" line's slot, on the widths that draw it.
  const showFailed = Boolean(failedLine) && !isMobile;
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
      data-better={showBetter || showFailed ? '' : undefined}
      data-flash={flashPhase}
      onKeyDown={actions.onKeyDown}
    >
      {switchShown && <ModeSwitch nightNav={nightNav} todayStr={todayStr} setOpen={setOpen} pillRef={view.pillRef} />}
      {events.length > 0 && <EventControls view={view} />}
    </div>
  );
}

ControlView.propTypes = ControlViewPropTypes;

/** Everything but the switch: drawn only when there is a window list. */
function EventControls({ view }) {
  const { open, setOpen, betterRef, betterHadFocus, showBetter, actions, failedLine, isMobile } = view;
  // The failure takes the "is better" line's slot, on the widths that draw it.
  const showFailed = Boolean(failedLine) && !isMobile;
  return (
    <>
      <StatusLines view={view} />
      <PrevStep view={view} />

      <WindowPill {...pillProps(view)} />

      {showFailed && (
        <span data-testid="wf-win-failed" className="wf-win-failed">{failedLine}</span>
      )}

      {showBetter && !showFailed && (
        <BetterLine
          betterRef={betterRef}
          hadFocusRef={betterHadFocus}
          betterNext={view.betterNext}
          tier={view.activeVerdict?.tier}
          onPress={actions.pressBetter}
        />
      )}

      <NextStep view={view} />

      {view.pulldown?.phone && <PulldownDoor view={view} />}

      {open && <WindowMenu {...menuProps(view)} setOpen={setOpen} />}
    </>
  );
}

EventControls.propTypes = { view: PropTypes.object.isRequired };

/** The `‹` stepper. */
function PrevStep({ view }) {
  const {
    events, activeIndex, verdicts, atStart, onlyOneWindow, prevLoads, olderDayLabel, noStoredLine, loading, actions,
  } = view;
  return (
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
  );
}

PrevStep.propTypes = { view: PropTypes.object.isRequired };

/** The `›` stepper. On the last night it says how far ahead nights go. */
function NextStep({ view }) {
  const { events, activeIndex, verdicts, atEnd, onlyOneWindow, loading, inNight, actions } = view;
  const lastNight = inNight && atEnd && !loading;
  const onlyId = onlyOneWindow ? 'wf-win-only' : undefined;
  return (
    <>
      <StepButton
        testId="wf-win-next"
        label={stepName('Next event', activeIndex + 1, atEnd, events, verdicts)}
        describedBy={lastNight ? 'wf-win-last-night' : onlyId}
        title={lastNight ? LAST_NIGHT : undefined}
        disabled={atEnd}
        onPress={() => actions.step(1)}
        glyph={'\u203A'}
        tickVerdict={atEnd ? null : verdictAt(events, verdicts, activeIndex + 1)}
      />
      {lastNight && <span id="wf-win-last-night" className="sr-only" data-testid="wf-win-last-night">{LAST_NIGHT}</span>}
    </>
  );
}

NextStep.propTypes = { view: PropTypes.object.isRequired };

/** The Sun / Night switch, naming the night of the date on screen; a press also closes the window menu. */
function ModeSwitch({ nightNav, todayStr, setOpen, pillRef }) {
  const date = nightNav.activeRow?.date ?? todayStr;
  const segment = nightSegment(nightNav.nights, date, todayStr);
  return (
    <SunNightSwitch
      mode={nightNav.mode}
      onChange={(mode) => { setOpen(false); nightNav.setMode(mode); }}
      nightName={segment.name}
      nightKind={segment.kind}
      unmountFocusRef={pillRef}
    />
  );
}

ModeSwitch.propTypes = {
  nightNav: PropTypes.shape({
    mode: PropTypes.string,
    nights: PropTypes.arrayOf(PropTypes.object),
    activeRow: PropTypes.shape({ date: PropTypes.string }),
    setMode: PropTypes.func,
  }).isRequired,
  todayStr: PropTypes.string,
  setOpen: PropTypes.func.isRequired,
  pillRef: PropTypes.shape({ current: PropTypes.any }),
};

/** The pill's props, picked from the view model. */
function pillProps(view) {
  const {
    pillRef, pillOverride, open, setOpen, loading, olderDayLoadingLabel, active, activeVerdict, shaped, scopeIsArea,
    thinCounts,
  } = view;
  return {
    pillRef, pillOverride, open, setOpen, loading, olderDayLoadingLabel, active, activeVerdict, shaped, scopeIsArea,
    thinCounts,
  };
}

/** The open menu's props, picked from the view model. */
function menuProps(view) {
  const { actions, active, loadable, loading, noStoredLine, olderDayLabel, failedLine } = view;
  return {
    menuRef: view.menuRef,
    split: !view.isMobile,
    head: {
      showEarlier: showEarlierGroup(view.earlierGroups, loadable, noStoredLine),
      noStoredLine, failedLine, loadable, loading, olderDayLabel, onLoadOlder: actions.loadOlder,
    },
    list: {
      earlierGroups: view.earlierGroups, laterGroups: view.laterGroups, listScope: view.listScope, listScopeText: view.listScopeText,
    },
    rowProps: {
      activeId: active?.id,
      todayStr: view.todayStr,
      selectRow: actions.selectRow,
      shaped: view.shaped,
      verdicts: view.verdicts,
      showerNames: view.showerNames,
    },
    rowFocus: view.rowFocus,
    ratedCounts: view.ratedCounts,
    onOpenWindowPanel: view.onOpenWindowPanel,
    pillRef: view.pillRef,
    // Desktop: the pull-down block heads the menu, outside the listbox (the phone's rides its own popover).
    pulldown: view.pulldown && !view.pulldown.phone ? view.pulldown.content : null,
  };
}

/**
 * The fetch's one announcement. The pill keeps focus while its text changes to `Loading …`, and a
 * content change under focus is not reliably spoken, so this region (mounted ALWAYS, since a
 * live region must exist before its text changes) says it. It also says an older day that loaded
 * with no rows (`No stored forecast for Fri 16`), the one other thing the press does. The one-window
 * reason beside it is what the two disabled steppers point at.
 */
/**
 * The phone's pull-down (Fell F5e): a chevron button after the `›` stepper and the non-modal popover it opens, which
 * holds the window's light, "Tide this window" (the Pro tide line and the big-seas line) and the origin (`MapPulldownBlock`). It is not a dialog: no
 * `aria-modal`, no focus trap, no history entry; the map's Escape ladder closes it (one rung, before the callout) and
 * so does a press outside it.
 */
function PulldownDoor({ view }) {
  const { pulldown, pulldownOpen, pulldownToggleRef } = view;
  return (
    <>
      <button
        ref={pulldownToggleRef}
        type="button"
        data-testid="wf-win-pull"
        className="wf-win-step wf-win-pull"
        aria-label="More about this window"
        aria-expanded={pulldownOpen}
        aria-controls={pulldownOpen ? 'wf-win-pulldown' : undefined}
        onClick={() => pulldown.onOpenChange(!pulldownOpen)}
      >
        <Chevron open={pulldownOpen} />
      </button>
      {pulldownOpen && (
        <div
          id="wf-win-pulldown"
          data-testid="wf-win-pulldown"
          role="group"
          aria-label="More about this window"
          className="wf-win-menu wf-win-pulldown"
        >
          {pulldown.content}
        </div>
      )}
    </>
  );
}

PulldownDoor.propTypes = { view: PropTypes.object.isRequired };

function StatusLines({ view }) {
  const { loading, olderDayLoadingLabel, unsaidLine, onlyOneWindow, failedLine } = view;
  return (
    <>
      <span role="status" id="wf-win-status" className="sr-only" data-testid="wf-win-status">
        {statusText(loading, olderDayLoadingLabel, unsaidLine, failedLine)}
      </span>
      {onlyOneWindow && (
        <span id="wf-win-only" className="sr-only" data-testid="wf-win-only">Only one window</span>
      )}
    </>
  );
}

StatusLines.propTypes = StatusLinesPropTypes;

/** A `‹` / `›` stepper: its glyph and the verdict tick of the neighbour it would step to. */
function StepButton({ testId, label, describedBy, title, disabled, onPress, glyph, tickVerdict }) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-label={label}
      className="wf-win-step"
      aria-describedby={describedBy}
      title={title}
      disabled={disabled}
      onClick={onPress}
    >
      {glyph}
      <StepTick verdict={tickVerdict} />
    </button>
  );
}

StepButton.propTypes = StepButtonPropTypes;

/** What the pill holds, by state: the older-day fetch in flight, the active window's content, or "No forecast". */
function PillBody({
  loading, olderDayLoadingLabel, active, activeVerdict, scopeIsArea, thinCounts,
}) {
  if (loading) {
    // The fetch in flight (§2 #2, §4 #10). Not timed: it lasts as long as the request does.
    // The label class keeps the pill's flex/overflow behaviour; `wf-win-loading` is the
    // state's own hook.
    return (
      <span className="wf-win-label wf-win-loading" data-testid="wf-win-loading">
        {`Loading ${olderDayLoadingLabel}…`}
      </span>
    );
  }
  // The map is on a date/event this list has no row for — an ordinary state (the map's
  // own domain can reach further than the briefing, or further than any night on record),
  // not an error. Still opens the dropdown, exactly like the retired `<select>`'s own
  // `No forecast window` option did, so the reader is never stuck with no way back.
  if (!active) return <span className="wf-win-label" data-testid="wf-win-no-match">No forecast</span>;
  return (
    <ActivePillContent
      active={active}
      activeVerdict={activeVerdict}
      scopeIsArea={scopeIsArea}
      thinCounts={thinCounts}
    />
  );
}

PillBody.propTypes = PillBodyPropTypes;

/** The pill's content for the window on screen: day, time, pick medallion, and past tag or verdict. */
function ActivePillContent({ active, activeVerdict, scopeIsArea, thinCounts }) {
  // A Sun row also draws which it is: the glyph at every width, the word where the frame has room (map.css).
  const solar = active.kind === 'solar';
  const Glyph = active.eventType === 'SUNRISE' ? SunUp : SunDown;
  return (
    <>
      {/* The kind, spoken in its place at the head of the name; the drawn word and glyph below are aria-hidden. */}
      <span className="sr-only">{kindText(active)}</span>
      {' '}
      {/* The day-only form, `dayLabel`: the kind is said above (`label` repeats it). Falls back to `label` for a
          caller that predates the field, rather than rendering nothing. */}
      <span className="wf-win-label">
        {active.dayLabel ?? active.label}
        {solar && <span className="wf-win-kind" aria-hidden="true">{` ${kindText(active).toLowerCase()}`}</span>}
      </span>
      {' '}
      {/* The phone clips the label, so it draws the kind as its own line over the time. */}
      {solar && active.time && <span className="wf-win-kindline" aria-hidden="true">{kindText(active)}</span>}
      {solar && <Glyph className="wf-win-sun" />}
      <RowClock time={active.time} pending={active.timePending} className="wf-win-time" />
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

/** Where a verdict would be: the Past tag, the High-water row's "Big seas", or the verdict cell. */
function PillVerdictSlot({ active, activeVerdict, scopeIsArea, ratedCount }) {
  // A PAST window (outcome-rating-plan.md §2 #2) wears this tag where a verdict would be:
  // it is `served: false`, so it has no verdict, tint or tick, and the pill states what it
  // IS. The DOM text is "Past" — the stylesheet uppercases it — so the accessible name
  // says "past" in words.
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
      // On a phone the pill shrinks to the time (`map.css`); with none (or while loading) it keeps its words.
      data-time={!loading && (active?.time || active?.timePending) ? '' : undefined}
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

/** The "is better" line and the tier word it is described by. */
function BetterLine({ betterRef, hadFocusRef, betterNext, tier, onPress }) {
  return (
    <>
      {/* A SIBLING of the pill, never inside it: the pill is itself a `<button>`. Its accessible name is
          its text (the `›` is aria-hidden; no `aria-label`, which would replace the content), and the
          tier word rides `aria-describedby` so a screen reader hears the reason the stepper tick gives
          a sighted reader. `data-tier` is the ACTIVE window's, so the border matches the pill's tint.
          The description span is OUTSIDE the button: inside it, it would join the button's name. */}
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
        // does not, which is exactly the case the rescue in `useBetterFit` is for.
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
