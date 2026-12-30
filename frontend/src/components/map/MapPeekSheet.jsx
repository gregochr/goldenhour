import { useEffect, useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { useOlderDayFailureLine } from '../../context/OlderDayFailureContext.jsx';
import VerdictWord from '../shared/VerdictWord.jsx';
import { isNightRow } from '../../utils/mapPeek.js';
import { verdictScopeSpoken } from '../../utils/reachLens.js';
import { meridiemOf } from '../../utils/askModel.js';
import {
  PeekAuroraDoor, PeekDrilldownRow, PeekEarlierHeader, PeekLaterRow, PeekLayersButton, PeekListDoorRow,
  PeekLoadRow, PeekNoStoredLine, PeekPastDay, PeekScopeLine, PeekTideButton, PeekWindowsButton,
} from './MapPeekSheetParts.jsx';
import {
  applyDefaults, askShown, buttonsShown, loadRowState, noStoredLineFor, peekSheetDefaults, sheetClass,
  showEarlierHeader, splitWindowRows, tideButtonGate, verdictScopeLines, windowsSectionDefaults,
} from './mapPeekSheetModel.js';
import BestWord from './BestWord.jsx';
import { kindText } from './windowControlModel.js';

/**
 * The Map tab's phone peek sheet — map-mobile-sheet-plan.md §3 M2,
 * `docs/design/map-mobile-sheet/README.md` "Peek sheet".
 *
 * <p>Replaces the phone's floating map controls (the window pill's own dropdown, the tide strip,
 * `.wf-map-chrome-tr`'s Regions/Heat-Pins/Filters bar) with one bottom sheet that starts collapsed
 * (four summary buttons — Other windows · Tide · Ask · Layers — at 74px, which is also what a minimised
 * answer's one line rests at) and opens to one section at a time (356px; Ask's own section is 470px — see
 * `utils/askPeek.js` for every figure and `MapPeekAsk` for the Ask button and body).
 *
 * <h2>Why this is a NEW component rather than {@code BottomSheet}</h2>
 *
 * <p>{@code components/BottomSheet.jsx} has no detents (it returns {@code null} when closed, so it
 * cannot show a collapsed state), portals to {@code document.body} behind a backdrop that would
 * block the map, and is {@code role="dialog"}/{@code aria-modal} by default — every map Escape rule
 * (`utils/mapForeignModal.js`) would read it as a foreign dialog and stand down for it. The peek
 * sheet is the opposite on all counts: always mounted, in-frame, backdrop-free (the map must stay
 * touchable while it is open), and not a dialog at all (plan §1 #2).
 *
 * <h2>Phone only, and the four-button row</h2>
 *
 * <p>The Ask button (`map-mobile-compact-plan.md` C2) is 44px wide, like Layers, and is handed in through the
 * {@code askButton} slot because {@code MapPeekAsk} owns it (it reads Ask's availability, lock and refusal);
 * the Ask BODY (the field, the conversation) and the minimised line come in through {@code ask} and are
 * drawn BELOW the button row (S7). Every button focuses itself on press (S2): Safari and iOS do not focus
 * a button a pointer pressed, and switching section from an expanded Ask unmounts the field that held focus.
 *
 * <h2>The sheet owns no data</h2>
 *
 * <p>{@code section} is the single caller-owned value of `MapView`'s own {@code openMapMenu}
 * (stripped of its {@code 'peek:'} prefix) — this component has no state of its own beyond the
 * collapse/expand CSS transition. The peek row's button VALUES and the body content for each
 * section are handed in as props/children; this file only lays them out and wires the toggle
 * button presses back to the caller (map-mobile-sheet-plan.md §5 D-1).
 *
 * <h2>The Tide button (map-mobile-sheet-plan.md §3 M3 task 4)</h2>
 *
 * <p>Withheld entirely in M2 ("a released control must never open an empty panel") and mounted
 * here from M3 on, gated on {@code tideVisible} — through M3 that gate is
 * {@code stripModel.visible} (M5 replaces it with the fuller {@code tideVisible(...)} rule without
 * touching this component at all). Its key line is fixed, as the Windows
 * button's is (U3: that one no longer swaps to a close word; a chevron and {@code aria-expanded} carry the state):
 * {@code TIDE} (was {@code TIDE AT THIS LIGHT} before the compact design's 390px row).
 *
 * <p>⚠️ {@code data-testid="wf-map-peek"}, deliberately NOT {@code wf-peek}: the since-deleted `WindowSpotPeek.jsx`
 * already owns that class in `map.css` (`position: fixed`, a 280px width, an entry animation and
 * an {@code ::after} arrow), which a same-named sheet would silently inherit (a Codex finding on
 * the plan's M0 — every hook this component and its CSS use is `wf-map-peek-*`).
 *
 * @param {object} props
 * @param {?('win'|'tide'|'lay')} props.section the open section, or null when collapsed.
 * @param {Function} props.onPressWindows called when the "Other windows" button is pressed.
 * @param {Function} props.onPressLayers called when the "Layers" button is pressed.
 * @param {?Function} [props.onPressTide] called when the Tide button is pressed; the button is not
 *        rendered at all when this is null (M2's "a released control must never open an empty
 *        panel" rule still applies to every future gate, not only M2's own withholding of it).
 * @param {boolean} [props.tideVisible=false] gates the Tide button's presence, independent of
 *        `onPressTide` being handed in at all — M3 passed `stripModel.visible`; M5 replaces the
 *        gate's SOURCE with the fuller `tideVisible(...)` rule (`utils/mapPeek.js`), never this
 *        prop's shape (map-mobile-sheet-plan.md §3 M3 task 4, §3 M5 task 2).
 * @param {boolean} [props.tidePulse=false] plays the Tide button's one-shot pulse (§3 M5 task 3) —
 *        a false → true transition of `tideVisible` after the first bounds-backed evaluation, never
 *        on mount. Cleared by `onTidePulseEnd` on the animation's own `animationend`.
 * @param {?Function} [props.onTidePulseEnd] called on the pulse animation's `animationend`, so the
 *        class can be removed once it has played (never removed by a timer, which could race a
 *        SECOND transition arriving mid-animation).
 * @param {React.ReactNode} [props.otherWindowContent] the "Other windows" button's value line.
 * @param {?string} [props.otherWindowName] a night row's name, printed as that button's caption.
 * @param {React.ReactNode} [props.tideButtonContent] the Tide button's value line
 *        (`utils/mapPeek.js#tideSummary`, after the `TideWave` glyph).
 * @param {React.ReactNode} [props.windowsBody] the Windows section's body, rendered while
 *        {@code section === 'win'}.
 * @param {React.ReactNode} [props.tideBody] the Tide section's body (`MapPeekTideSection`),
 *        rendered while {@code section === 'tide'}.
 * @param {React.ReactNode} [props.layersBody] the Layers section's body, rendered while
 *        {@code section === 'lay'}.
 * @param {?object} [props.windowsButtonRef] the "Other windows" button's own ref — the rescue
 *        target when the Tide button disappears while its section is open and held focus (§3 M3
 *        task 4's close-and-rescue rule).
 * @param {?object} [props.tideButtonRef] the Tide button's own ref — `MapPeekTideSection`'s own
 *        next-fit jump reads it as the stable focus target a disappearing link hands focus to.
 * @param {?Function} [props.onTideButtonFocus] called on the Tide button's own `focus` event —
 *        `MapView` uses this (not a `document.activeElement` comparison) to track whether the
 *        button holds focus at the moment its own gate might unmount it (§3 M3 task 4's
 *        close-and-rescue rule, fixed at M5 — see `MapView`'s `tideButtonHadFocusRef` for why).
 * @param {?Function} [props.onTideButtonBlur] called on the Tide button's own `blur` event —
 *        the counterpart to `onTideButtonFocus`.
 * @param {('off'|'collapsed'|'expanded'|'minimised'|'section')} [props.askMode='off'] the sheet's Ask
 *        state (`utils/askPeek.js#askPeekMode`, derived by `MapView`: this component still holds none).
 *        `'off'` is the sheet before Ask existed (its transition is the README's .28s now, not .26s): no Ask
 *        button, no Ask body. Otherwise the four buttons are drawn, with {@code askButton} third, and
 *        {@code ask} BELOW them — the Ask section's field and conversation while {@code 'expanded'}. Only the
 *        {@code 'minimised'} answer REPLACES the buttons, with its one line (`map-mobile-compact-plan.md`
 *        D-4/D-5). It is `data-ask` on the root, which is what the stylesheet's 470px keys on.
 * @param {React.ReactNode} [props.askButton] `MapPeekAskButton` — the Ask peek button, placed between Tide
 *        and Layers; withheld with the rest of the row while the answer is minimised.
 * @param {React.ReactNode} [props.ask] `MapPeekAsk` — the Ask section's body and the minimised line, in one
 *        node, since the two share focus handling.
 * @param {?{current: ?HTMLElement}} [props.fallbackFocusRef] where focus goes when the button row is
 *        removed while one of its buttons — or, when the section closes, a control inside the open body —
 *        holds it: the minimised line's Layers door when the answer is minimised (`MapView` chooses), the
 *        Ask button (else the Other windows button) otherwise — see `PeekButtonRow` and `PeekBody`.
 */
export default function MapPeekSheet(props) {
  const {
    section, onPressWindows, onPressLayers, onPressTide, tideVisible, tidePulse, onTidePulseEnd,
    otherWindowContent, otherWindowName, tideButtonContent, windowsBody, tideBody, layersBody,
    layersButtonRef, windowsButtonRef, tideButtonRef, onTideButtonFocus, onTideButtonBlur,
    askMode, askButton, ask, fallbackFocusRef,
  } = applyDefaults(props, peekSheetDefaults());
  const open = section != null;
  // Set by the button row when it unmounts WHILE holding focus (see `PeekButtonRow`); acted on once the
  // commit that removed it has landed.
  const focusLostRef = useRef(false);
  useEffect(() => {
    if (!focusLostRef.current) return;
    focusLostRef.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) fallbackFocusRef?.current?.focus({ preventScroll: true });
  });
  return (
    <section
      data-testid="wf-map-peek"
      aria-label="Map panels"
      className={sheetClass(open)}
      data-ask={askMode}
    >
      <div className="wf-map-peek-hdl" aria-hidden="true"><i /></div>
      {/* Only the minimised answer's one line takes the buttons' place; an expanded Ask keeps them above its body. */}
      {buttonsShown(askMode) && (
        <PeekButtonRow onUnmountWithFocus={() => { focusLostRef.current = true; }}>
          <PeekWindowsButton
            buttonRef={windowsButtonRef}
            section={section}
            onPress={onPressWindows}
            content={otherWindowContent}
            nightName={otherWindowName}
          />
          {tideButtonGate(tideVisible, onPressTide) && (
            <PeekTideButton
              buttonRef={tideButtonRef}
              section={section}
              tidePulse={tidePulse}
              onPress={onPressTide}
              onPulseEnd={onTidePulseEnd}
              onFocus={onTideButtonFocus}
              onBlur={onTideButtonBlur}
              content={tideButtonContent}
            />
          )}
          {askShown(askMode) && askButton}
          <PeekLayersButton buttonRef={layersButtonRef} section={section} onPress={onPressLayers} />
        </PeekButtonRow>
      )}
      {askShown(askMode) && (
        <PeekAskSlot onUnmountWithFocus={() => { focusLostRef.current = true; }}>{ask}</PeekAskSlot>
      )}
      {/* Rendered only when open — the design's own rule ("Body (visible only when open)"), and
          what makes a section swap tear the PREVIOUS section's content down rather than leaving two
          panes stacked in the DOM. */}
      {open && (
        <PeekBody onUnmountWithFocus={() => { focusLostRef.current = true; }}>
          {section === 'win' && windowsBody}
          {section === 'tide' && tideBody}
          {section === 'lay' && layersBody}
        </PeekBody>
      )}
    </section>
  );
}

/**
 * Calls {@code onLost} when its component unmounts while focus is inside {@code selector}. A layout-effect cleanup runs
 * before the DOM is removed, while the focused node is still {@code document.activeElement}; no blur event is reliable
 * for a removed node, and a ref is already detached by then, so the selector is the test.
 *
 * @param {string} selector what counts as "inside"
 * @param {Function} onLost called during the commit that removes it
 */
function useReportFocusLoss(selector, onLost) {
  const report = useRef(onLost);
  useEffect(() => { report.current = onLost; });
  useLayoutEffect(() => () => {
    if (document.activeElement?.closest?.(selector)) report.current?.();
  }, [selector]);
}

/**
 * The peek buttons' row, which is UNMOUNTED whenever Ask's minimised answer replaces it (an answer lands,
 * a section closes back onto the minimised line). A focused control that is
 * removed takes focus to {@code <body>} with it, after which the pane's Escape rule — which runs only
 * while focus is inside the pane — goes quiet: the defect this tab's panels have had five times. So the
 * row reports, from its layout-effect CLEANUP (which runs before the DOM is removed, while the focused
 * button is still {@code document.activeElement}; no blur event is reliable for a removed node), that
 * it held focus, and {@code MapPeekSheet} hands focus to {@code fallbackFocusRef} — the minimised
 * line's Layers door, the only mode the row can vanish into — once the commit has landed.
 */
function PeekButtonRow({ onUnmountWithFocus, children }) {
  useReportFocusLoss('.wf-map-peek-row', onUnmountWithFocus);
  return <div className="wf-map-peek-row">{children}</div>;
}

/**
 * The Ask part and the Ask button, which go together when Ask is switched off (the flag or the reader's role) with
 * focus in either. Reported like {@link PeekButtonRow}: React runs this cleanup before it removes the row's button.
 */
function PeekAskSlot({ onUnmountWithFocus, children }) {
  useReportFocusLoss('.wf-map-peek-ask, .wf-map-peek-btn-ask', onUnmountWithFocus);
  return children;
}

PeekAskSlot.propTypes = {
  onUnmountWithFocus: PropTypes.func.isRequired,
  children: PropTypes.node,
};

/**
 * The open section's body, which is UNMOUNTED whenever the section closes (Escape, a map touch, the
 * section's own button). A control inside it that held focus — Tide mode, Heat / Pins, a window row —
 * takes focus to {@code <body>} with it, and the pane's Escape rule goes quiet; the button row's report
 * above does not see it (focus is not inside the row). Same mechanism, and {@code MapPeekSheet}
 * hands focus to {@code fallbackFocusRef} once the commit has landed — the minimised line's Layers door
 * with an answer standing, the Ask button otherwise.
 */
function PeekBody({ onUnmountWithFocus, children }) {
  useReportFocusLoss('.wf-map-peek-body', onUnmountWithFocus);
  return (
    <div id="wf-map-peek-body" data-testid="wf-map-peek-body" className="wf-map-peek-body">
      {children}
    </div>
  );
}

PeekBody.propTypes = {
  onUnmountWithFocus: PropTypes.func.isRequired,
  children: PropTypes.node,
};

PeekButtonRow.propTypes = {
  onUnmountWithFocus: PropTypes.func.isRequired,
  children: PropTypes.node,
};

MapPeekSheet.propTypes = {
  section: PropTypes.oneOf(['win', 'tide', 'lay']),
  onPressWindows: PropTypes.func.isRequired,
  onPressLayers: PropTypes.func.isRequired,
  onPressTide: PropTypes.func,
  tideVisible: PropTypes.bool,
  tidePulse: PropTypes.bool,
  onTidePulseEnd: PropTypes.func,
  otherWindowContent: PropTypes.node,
  otherWindowName: PropTypes.string,
  tideButtonContent: PropTypes.node,
  windowsBody: PropTypes.node,
  tideBody: PropTypes.node,
  layersBody: PropTypes.node,
  /** Attached to the Layers button — the phone Regions/Filters `BottomSheet` hosts' own restore
   * target, since both unmount their trigger the instant they open (map-mobile-sheet-plan.md
   * §3 M2 task 6). */
  layersButtonRef: PropTypes.object,
  /** The "Other windows" button's own ref — the Tide close-and-rescue's fallback target (§3 M3
   * task 4). */
  windowsButtonRef: PropTypes.object,
  /** The Tide button's own ref — handed to `MapPeekTideSection` as its next-fit jump's stable
   * focus target (§3 M3 task 3). */
  tideButtonRef: PropTypes.object,
  /** Tracks whether the Tide button holds focus, via real DOM `focus`/`blur` events (§3 M3 task 4,
   * fixed at M5) — never removed via a `document.activeElement` comparison after the fact. */
  onTideButtonFocus: PropTypes.func,
  onTideButtonBlur: PropTypes.func,
  askMode: PropTypes.oneOf(['off', 'collapsed', 'expanded', 'minimised', 'section']),
  askButton: PropTypes.node,
  ask: PropTypes.node,
  /** Where focus goes when the buttons unmount while holding it — the minimised line's Layers door
   * (answer minimised) or the Ask button. */
  fallbackFocusRef: PropTypes.shape({ current: PropTypes.any }),
};

/**
 * The name a rated night row's "Other windows" button prints as its caption (`{kind} {dayLabel}`), or null where the
 * button keeps "Other windows". The value line has no room for the kind beside the mark and the word at 320px.
 *
 * @param {?object} row from {@link module:utils/mapPeek.otherWindow}, or null
 * @returns {?string}
 */
export function otherWindowNightName(row) {
  if (!row || !isNightRow(row) || !row.scored || row.bestRating == null) return null;
  return `${kindText(row)} ${row.dayLabel ?? row.label}`;
}

/**
 * The peek row's "Other windows" value — `{dayLabel} {AM|PM}` plus the verdict word for a solar
 * row, or the licensed `bestOfNight` place's mark and word for a night row (plan §4 #3: a night carries no per-region
 * rollup, so this is the best place's own rating, never a window verdict). A night with such a rating is named by the
 * button's caption instead ({@link otherWindowNightName}); one without keeps `{kind} {dayLabel}` here.
 *
 * <p>The day text truncates (`min-width: 0`, CSS); the verdict clause never does
 * (`flex: none`, CSS) — README Verify 5, "the verdict never cuts".
 *
 * @param {object} props
 * @param {?object} props.row from {@link module:utils/mapPeek.otherWindow}, or null
 * @param {?{tier: string}} props.verdict the row's own verdict, solar rows only
 */
export function OtherWindowValue({ row, verdict = null }) {
  if (!row) return <span className="wf-map-peek-v-empty" data-testid="wf-map-peek-other-empty">&mdash;</span>;
  const night = isNightRow(row);
  // A rated night's mark and word take the whole line: its name is the caption's (`otherWindowNightName`), and "best"
  // is spoken only.
  if (otherWindowNightName(row)) {
    return (
      <b className="wf-map-peek-v-verdict" data-testid="wf-map-peek-other-best">
        <BestWord rating={row.bestRating} eventType={row.eventType} quiet />
      </b>
    );
  }
  return (
    <>
      <span className="wf-map-peek-v-day">
        {/* A night names its kind ahead of the day: "Tonight" alone reads as tonight's sunset. First, so the day is
            what the ellipsis cuts. */}
        {night && `${kindText(row)} `}
        {row.dayLabel ?? row.label}
        {!night && ` ${meridiemOf(row.eventType)}`}
      </span>
      {!night && (
        verdict && (
          // ⚠️ The SHORT form for UNRATED (unrated-verdict-plan.md U2, review F4): this cell is
          // `flex: none` ("the verdict never cuts"), so the full word took the room the day label
          // needs and crushed it to 12px at 320px. The full word is spoken (`VerdictWord`).
          <b className="wf-map-peek-v-verdict" data-tier={verdict.tier} data-testid="wf-map-peek-other-verdict">
            <VerdictWord tier={verdict.tier} />
            {/* The drive tier the word is true within, spoken only: this cell never cuts, and the sheet's
                Windows section and the pill carry the visible words (reach-scoped-card-plan R3, D6). */}
            {verdictScopeSpoken(verdict.scope) && <span className="sr-only">{`, ${verdictScopeSpoken(verdict.scope)}`}</span>}
          </b>
        )
      )}
    </>
  );
}

OtherWindowValue.propTypes = {
  row: PropTypes.shape({
    label: PropTypes.string,
    dayLabel: PropTypes.string,
    eventType: PropTypes.string,
    kind: PropTypes.string,
    bestRating: PropTypes.number,
    scored: PropTypes.bool,
  }),
  verdict: PropTypes.shape({ tier: PropTypes.string }),
};

/**
 * The Windows section's body — heading from {@code utils/mapLanding.js#landingHeader}'s own
 * served-derived header (plan §4 #2, never the design's fixed "Tonight, or tomorrow?" string,
 * which is wrong two mornings a week), the pill's own roster, and the drilldown's only phone entry
 * as the last row (plan §1 #13, §4 #4).
 *
 * @param {object} props
 * @param {string} props.heading `landingHeader(landingRows(...))`
 * @param {Array<object>} props.rows the EV list (`utils/mapEvents.js`'s rows)
 * @param {?Map<string, {tier: string}>} props.verdicts row id → verdict, solar rows only
 * @param {?string} props.activeId the row id on screen, or null
 * @param {Function} props.onSelect `(row) => void` — picks a row; the sheet stays open (rule 2)
 * @param {?Function} props.onOpenDrilldown opens `MapWindowPanel`; null withholds the row entirely
 *        (the same "no window to drill into" gate `WindowControl`'s own row observes)
 * @param {boolean} [props.canLoadOlder] whether one more stored past day can be fetched (the EARLIER
 *        group's Load row; outcome-rating-plan.md §2 #2, O3b)
 * @param {?string} [props.olderDayLabel] the day the Load row fetches, {@code Thu 13}
 * @param {?string} [props.emptyOlderDayLabel] the most recently loaded older day, {@code Fri 16}, when it
 *   returned no rows; drawn as a quiet line in the Load row's place
 * @param {?string} [props.olderDayLoadingLabel] the day being fetched now; the Load row is disabled
 * @param {?Function} [props.onLoadOlderDay] the Load row's press; the caller closes the sheet and
 *        moves focus to the pill before it starts the fetch
 * @param {?{label: string}} [props.auroraDoor] the Lite aurora Pro door, drawn after the list and its
 *        drilldown row; null (Pro, Admin) draws nothing
 * @param {?Map<string, number>} [props.ratedCounts] row id to the reader's rated-location count for
 *        that PAST window (outcome-rating-plan.md §2 #6, O4b) — the dropdown's own {@code {n} rated} /
 *        {@code Not rated}. An id it lacks is unknown (not read yet, a failed read) and the row keeps
 *        the {@code Past} tag it wore before the counts existed, never a false {@code Not rated}
 */
export function MapPeekWindowsSection(props) {
  const {
    heading, rows, verdicts, activeId, onSelect, onOpenDrilldown, listDoor,
    canLoadOlder, olderDayLabel, olderDayLoadingLabel, onLoadOlderDay, emptyOlderDayLabel,
    ratedCounts, auroraDoor, shaped, auroraAlertNight, auroraAlertLevel,
  } = applyDefaults(props, windowsSectionDefaults());
  // The same EARLIER group the dropdown draws (WindowControl): every PAST row under a sub-header per
  // day, the Load row first. ⚠️ The Load row and the header sit OUTSIDE the listbox (it chooses no
  // window); the future rows keep their flat list and per-row day label, so a date that is in both
  // sets needs no heading disambiguation here.
  const { pastRows, laterRows, pastDays } = splitWindowRows(rows);
  const { loadable, loading } = loadRowState({ canLoadOlder, onLoadOlderDay, olderDayLabel, olderDayLoadingLabel });
  // Not announced from here: the window control's `role="status"` region (mounted on the phone too, under
  // the pill override) says it once.
  const noStoredLine = noStoredLineFor(emptyOlderDayLabel);
  const failedLine = useOlderDayFailureLine({ loadable, loading, olderDayLabel });
  const scopeLines = verdictScopeLines(verdicts);
  const alert = { auroraAlertNight, auroraAlertLevel };
  const pastRowProps = { activeId, onSelect, ratedCounts, ...alert };
  return (
    <div data-testid="wf-map-peek-windows" className="wf-map-peek-pane">
      <h3 className="wf-map-peek-h3">{heading}</h3>
      {/* The verdict words below are for the active drive tier (reach-scoped-card-plan R3, D6): printed short, spoken long. */}
      {scopeLines && <PeekScopeLine lines={scopeLines} />}
      {showEarlierHeader(pastRows.length, loadable, noStoredLine) && <PeekEarlierHeader />}
      {noStoredLine && <PeekNoStoredLine line={noStoredLine} />}
      {failedLine && <PeekNoStoredLine line={failedLine} testId="wf-map-peek-failed" />}
      {loadable && <PeekLoadRow olderDayLabel={olderDayLabel} loading={loading} onLoad={onLoadOlderDay} />}
      <div role="listbox" aria-label="Choose an event" className="wf-map-peek-wlist">
        {pastDays.map((day) => (
          <PeekPastDay key={`earlier:${day.date}`} day={day} rowProps={pastRowProps} />
        ))}
        {laterRows.map((row) => (
          <PeekLaterRow
            key={row.id}
            row={row}
            verdicts={verdicts}
            activeId={activeId}
            onSelect={onSelect}
            shaped={shaped}
            {...alert}
          />
        ))}
      </div>
      {onOpenDrilldown && <PeekDrilldownRow onOpen={onOpenDrilldown} />}
      {listDoor && <PeekListDoorRow listDoor={listDoor} />}
      {auroraDoor && <PeekAuroraDoor auroraDoor={auroraDoor} />}
    </div>
  );
}

MapPeekWindowsSection.propTypes = {
  /** The night the aurora alert describes, and its level (see `WindowControl`). */
  auroraAlertNight: PropTypes.string,
  auroraAlertLevel: PropTypes.string,
  /** The body was shaped by the reader's picks (S5a-2): an unscored night row draws no dash. */
  shaped: PropTypes.bool,
  heading: PropTypes.string.isRequired,
  rows: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired,
    kind: PropTypes.string,
    label: PropTypes.string,
    dayLabel: PropTypes.string,
    time: PropTypes.string,
    bestRating: PropTypes.number,
    scored: PropTypes.bool,
    date: PropTypes.string,
    /** A window that has gone — drawn under the EARLIER group with a `Past` tag for its verdict. */
    past: PropTypes.bool,
  })).isRequired,
  verdicts: PropTypes.instanceOf(Map),
  activeId: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  onOpenDrilldown: PropTypes.func,
  /** The ranked spot list's door: how many spots, and the press. Null draws no row. */
  listDoor: PropTypes.shape({ count: PropTypes.number.isRequired, onOpen: PropTypes.func.isRequired }),
  canLoadOlder: PropTypes.bool,
  olderDayLabel: PropTypes.string,
  olderDayLoadingLabel: PropTypes.string,
  emptyOlderDayLabel: PropTypes.string,
  onLoadOlderDay: PropTypes.func,
  /** Row id to the reader's rated-location count for a PAST window; an absent id is unknown. */
  ratedCounts: PropTypes.instanceOf(Map),
  /** The Lite reader's aurora Pro door (aurora-pro-door-plan.md §2.2); null draws nothing. */
  auroraDoor: PropTypes.shape({ label: PropTypes.string.isRequired }),
};
