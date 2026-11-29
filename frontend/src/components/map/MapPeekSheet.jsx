import { useEffect, useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { rampHex } from '../../utils/scoreRamp.js';
import { auroraRampHex } from '../../utils/auroraRamp.js';
import { VERDICT_LABEL } from '../../utils/windowFirstCards.js';
import VerdictWord from '../shared/VerdictWord.jsx';
import { isNightRow } from '../../utils/mapPeek.js';
import { verdictsScope } from '../../utils/mapVerdict.js';
import { verdictScopeSpoken, verdictScopeText } from '../../utils/reachLens.js';
import { EVENT_KIND } from '../../utils/mapEvents.js';
import { meridiemOf } from '../../utils/askModel.js';
import { KindChip, RatedCell } from './WindowControl.jsx';
import BoltIcon from './BoltIcon.jsx';
import { noStoredForecast } from './outcomeRatingCopy.js';
import ProUpsellDoor, { AURORA_UPSELL_BODY, AURORA_UPSELL_HEADING } from '../shared/ProUpsell.jsx';
import Chevron from '../shared/Chevron.jsx';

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
 * already owns that class in `index.css` (`position: fixed`, a 280px width, an entry animation and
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
export default function MapPeekSheet({
  section, onPressWindows, onPressLayers, onPressTide = null, tideVisible = false,
  tidePulse = false, onTidePulseEnd = null,
  otherWindowContent = null, tideButtonContent = null,
  windowsBody = null, tideBody = null, layersBody = null,
  layersButtonRef = null, windowsButtonRef = null, tideButtonRef = null,
  onTideButtonFocus = null, onTideButtonBlur = null,
  askMode = 'off', askButton = null, ask = null, fallbackFocusRef = null,
}) {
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
  // Only the minimised answer's one line takes the buttons' place; an expanded Ask keeps them above its body.
  const buttonsShown = askMode !== 'minimised';
  return (
    <section
      data-testid="wf-map-peek"
      aria-label="Map panels"
      className={`wf-map-peek${open ? ' wf-map-peek-open' : ''}`}
      data-ask={askMode}
    >
      <div className="wf-map-peek-hdl" aria-hidden="true"><i /></div>
      {buttonsShown && (
        <PeekButtonRow onUnmountWithFocus={() => { focusLostRef.current = true; }}>
          <button
            ref={windowsButtonRef}
            type="button"
            data-testid="wf-map-peek-btn-win"
            className={`wf-map-peek-btn${section === 'win' ? ' wf-map-peek-btn-on' : ''}`}
            aria-expanded={section === 'win'}
            aria-controls="wf-map-peek-body"
            onClick={(event) => pressAndFocus(event, onPressWindows)}
          >
            {/* Tapping the ACTIVE button collapses. The key is fixed ("OTHER WINDOWS", like Tide's): the name never
                carries a close word, `aria-expanded` carries the state and the chevron (docked at the bottom, so
                it points up when closed) is the visible cue (ui-controls-plan.md C3). */}
            <span className="wf-map-peek-k">
              OTHER WINDOWS
              <Chevron open={section === 'win'} docked="bottom" size={12} />
            </span>
            <span className="wf-map-peek-v">{otherWindowContent}</span>
          </button>
          {tideVisible && onPressTide && (
            <button
              ref={tideButtonRef}
              type="button"
              data-testid="wf-map-peek-btn-tide"
              className={`wf-map-peek-btn wf-map-peek-btn-tide${section === 'tide' ? ' wf-map-peek-btn-on' : ''}${tidePulse ? ' wf-map-peek-btn-pulse' : ''}`}
              aria-expanded={section === 'tide'}
              aria-controls="wf-map-peek-body"
              onClick={(event) => pressAndFocus(event, onPressTide)}
              onAnimationEnd={onTidePulseEnd}
              onFocus={onTideButtonFocus}
              onBlur={onTideButtonBlur}
            >
              {/* Fixed key — unlike Other windows, Tide never swaps to CLOSE (design README "Peek
                  row" table gives it one key throughout). */}
              <span className="wf-map-peek-k">TIDE</span>
              <span className="wf-map-peek-v">{tideButtonContent}</span>
            </button>
          )}
          {askMode !== 'off' && askButton}
          <button
            ref={layersButtonRef}
            type="button"
            data-testid="wf-map-peek-btn-lay"
            className={`wf-map-peek-btn wf-map-peek-btn-lay${section === 'lay' ? ' wf-map-peek-btn-on' : ''}`}
            aria-expanded={section === 'lay'}
            aria-controls="wf-map-peek-body"
            onClick={(event) => pressAndFocus(event, onPressLayers)}
          >
            <span className="wf-map-peek-k">LAYERS</span>
            <span className="wf-map-peek-v" aria-hidden="true">&#9776;</span>
          </button>
        </PeekButtonRow>
      )}
      {askMode !== 'off' && ask}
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
 * A peek button was pressed: take focus first (S2), then run its handler. Safari and iOS do not focus a
 * button a pointer pressed, so a field, ✕ or pick card inside an expanded Ask that the press is about to
 * unmount would otherwise take focus to {@code <body>} with it; a button that already holds focus (a key)
 * is unaffected.
 *
 * @param {object} event the click
 * @param {?Function} handler the button's own press handler
 */
function pressAndFocus(event, handler) {
  event.currentTarget.focus({ preventScroll: true });
  handler?.(event);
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
 *
 * <p>The row's own class is the test for "was focus inside me", so it needs no ref (a ref is already
 * detached by the time a cleanup could read it) and no listener.
 */
function PeekButtonRow({ onUnmountWithFocus, children }) {
  const report = useRef(onUnmountWithFocus);
  useEffect(() => { report.current = onUnmountWithFocus; });
  useLayoutEffect(() => () => {
    if (document.activeElement?.closest?.('.wf-map-peek-row')) report.current?.();
  }, []);
  return <div className="wf-map-peek-row">{children}</div>;
}

/**
 * The open section's body, which is UNMOUNTED whenever the section closes (Escape, a map touch, the
 * section's own button). A control inside it that held focus — Tide mode, Heat / Pins, a window row —
 * takes focus to {@code <body>} with it, and the pane's Escape rule goes quiet; the button row's report
 * above does not see it (focus is not inside the row). Same mechanism: report from the layout-effect
 * cleanup, while the focused node is still {@code document.activeElement}, and {@code MapPeekSheet}
 * hands focus to {@code fallbackFocusRef} once the commit has landed — the minimised line's Layers door
 * with an answer standing, the Ask button otherwise.
 */
function PeekBody({ onUnmountWithFocus, children }) {
  const report = useRef(onUnmountWithFocus);
  useEffect(() => { report.current = onUnmountWithFocus; });
  useLayoutEffect(() => () => {
    if (document.activeElement?.closest?.('.wf-map-peek-body')) report.current?.();
  }, []);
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
 * The peek row's "Other windows" value — `{dayLabel} {AM|PM}` plus the verdict word for a solar
 * row, or `{dayLabel}` plus the licensed `bestOfNight` figure for a night row (plan §4 #3 — never a
 * synthesised verdict word for a kind that carries no per-region rollup).
 *
 * <p>The day text truncates (`min-width: 0`, CSS); the verdict/star clause never does
 * (`flex: none`, CSS) — README Verify 5, "the verdict never cuts".
 *
 * @param {object} props
 * @param {?object} props.row from {@link module:utils/mapPeek.otherWindow}, or null
 * @param {?{tier: string}} props.verdict the row's own verdict, solar rows only
 */
export function OtherWindowValue({ row, verdict = null }) {
  if (!row) return <span className="wf-map-peek-v-empty" data-testid="wf-map-peek-other-empty">&mdash;</span>;
  const night = isNightRow(row);
  return (
    <>
      <span className="wf-map-peek-v-day">
        {row.dayLabel ?? row.label}
        {!night && ` ${meridiemOf(row.eventType)}`}
      </span>
      {night ? (
        row.scored && row.bestRating != null ? (
          <b className="wf-map-peek-v-verdict" data-testid="wf-map-peek-other-best">
            {row.bestRating}&#9733; best
          </b>
        ) : null
      ) : (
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
 *        drilldown row and before {@code topics}; null (Pro, Admin) draws nothing
 * @param {?Map<string, number>} [props.ratedCounts] row id to the reader's rated-location count for
 *        that PAST window (outcome-rating-plan.md §2 #6, O4b) — the dropdown's own {@code {n} rated} /
 *        {@code Not rated}. An id it lacks is unknown (not read yet, a failed read) and the row keeps
 *        the {@code Past} tag it wore before the counts existed, never a false {@code Not rated}
 */
export function MapPeekWindowsSection({
  heading, rows, verdicts = null, activeId = null, onSelect, onOpenDrilldown = null, listDoor = null,
  canLoadOlder = false, olderDayLabel = null, olderDayLoadingLabel = null, onLoadOlderDay = null,
  emptyOlderDayLabel = null,
  ratedCounts = null, topics = null, auroraDoor = null, shaped = false,
  auroraAlertNight = null, auroraAlertLevel = null,
}) {
  // The same EARLIER group the dropdown draws (WindowControl): every PAST row under a sub-header per
  // day, the Load row first. ⚠️ The Load row and the header sit OUTSIDE the listbox (it chooses no
  // window); the future rows keep their flat list and per-row day label, so a date that is in both
  // sets needs no heading disambiguation here.
  const pastRows = rows.filter((row) => row.past === true);
  const laterRows = rows.filter((row) => row.past !== true);
  const pastDays = [];
  for (const row of pastRows) {
    if (pastDays.length === 0 || pastDays[pastDays.length - 1].date !== row.date) {
      pastDays.push({ date: row.date, rows: [] });
    }
    pastDays[pastDays.length - 1].rows.push(row);
  }
  const loadable = Boolean(canLoadOlder && onLoadOlderDay && olderDayLabel);
  const loading = Boolean(olderDayLoadingLabel);
  // Not announced from here: the window control's `role="status"` region (mounted on the phone too, under
  // the pill override) says it once.
  const noStoredLine = emptyOlderDayLabel ? noStoredForecast(emptyOlderDayLabel) : null;
  return (
    <div data-testid="wf-map-peek-windows" className="wf-map-peek-pane">
      <h3 className="wf-map-peek-h3">{heading}</h3>
      {verdictScopeText(verdictsScope(verdicts)) && (
        // The verdict words below are for the active drive tier (reach-scoped-card-plan R3, D6): printed short, spoken long.
        <div className="wf-map-peek-scope" data-testid="wf-map-peek-scope">
          <span aria-hidden="true">{`Verdicts ${verdictScopeText(verdictsScope(verdicts))}`}</span>
          <span className="sr-only">{`Verdicts ${verdictScopeSpoken(verdictsScope(verdicts))}`}</span>
        </div>
      )}
      {(pastRows.length > 0 || loadable || noStoredLine) && (
        <div data-testid="wf-map-peek-earlier" className="wf-map-peek-earlier">
          EARLIER
          <span className="wf-map-peek-earlier-hint">rate how it went</span>
        </div>
      )}
      {noStoredLine && (
        <div data-testid="wf-map-peek-none" className="wf-map-peek-none">{noStoredLine}</div>
      )}
      {loadable && (
        <button
          type="button"
          data-testid="wf-map-peek-load"
          className="wf-map-peek-wr wf-map-peek-load"
          disabled={loading}
          onClick={onLoadOlderDay}
        >
          <span className="wf-hc-sun wf-win-load-chip" aria-hidden="true">&#8593;</span>
          <span className="wf-map-peek-load-txt">
            <b className="wf-win-load-title">{`Load ${olderDayLabel}`}</b>
            {' '}
            <span className="wf-win-load-sub">
              {`or press ‹ past the oldest window · fetches ${olderDayLabel}`}
            </span>
          </span>
        </button>
      )}
      <div role="listbox" aria-label="Choose an event" className="wf-map-peek-wlist">
        {pastDays.map((day) => (
          <div key={`earlier:${day.date}`}>
            <div data-testid="wf-map-peek-sub" className="wf-map-peek-sub">
              {day.rows[0].dayLabel ?? day.date}
            </div>
            {day.rows.map((row) => (
              <button
                key={row.id}
                type="button"
                role="option"
                aria-selected={row.id === activeId}
                data-testid="wf-map-peek-win-row"
                data-ev-id={row.id}
                data-past="true"
                className={`wf-map-peek-wr${row.id === activeId ? ' on' : ''}`}
                onClick={() => onSelect(row)}
              >
                <KindChip row={row} auroraAlertNight={auroraAlertNight} auroraAlertLevel={auroraAlertLevel} />
                <span className="wf-map-peek-wr-day wf-map-peek-wr-pasttime">
                  <span className="sr-only">{`${row.dayLabel ?? row.label} `}</span>
                  {row.time}
                </span>
                {/* `{n} rated` / `Not rated` where a verdict would be (outcome-rating-plan.md §2 #6),
                    the dropdown's own cell. Unknown to the reader's ratings yet: the pill's own `PAST`
                    tag, which states only what is known of the row. */}
                <span className="wf-map-peek-wr-verdict">
                  {ratedCounts?.has(row.id)
                    ? <RatedCell ratedCount={ratedCounts.get(row.id)} />
                    : <span className="wf-win-past" data-testid="wf-map-peek-wr-past">Past</span>}
                </span>
              </button>
            ))}
          </div>
        ))}
        {laterRows.map((row) => {
          const night = isNightRow(row);
          const verdict = night ? null : (verdicts?.get(row.id) ?? null);
          return (
            <button
              key={row.id}
              type="button"
              role="option"
              aria-selected={row.id === activeId}
              data-testid="wf-map-peek-win-row"
              data-ev-id={row.id}
              className={`wf-map-peek-wr${row.id === activeId ? ' on' : ''}`}
              onClick={() => onSelect(row)}
            >
              <KindChip row={row} auroraAlertNight={auroraAlertNight} auroraAlertLevel={auroraAlertLevel} />
              <span className="wf-map-peek-wr-day">
                {row.dayLabel ?? row.label}
                {/* The daylight High-water row (hot-topics-by-day M3): the bolt is decoration, so the
                    row's name carries the fact itself. */}
                {row.kind === EVENT_KIND.HW && <span className="sr-only">, big seas</span>}
              </span>
              <span className="wf-map-peek-wr-time">{row.time}</span>
              {night ? (
                row.scored && row.bestRating != null ? (
                  <b className="wf-map-peek-wr-verdict" data-testid="wf-map-peek-wr-best-of-night">
                    <i aria-hidden="true" style={{ background: row.kind === EVENT_KIND.AURORA ? auroraRampHex(row.bestRating) : rampHex(row.bestRating) }} />
                    {row.bestRating}&#9733; best
                  </b>
                ) : shaped ? null : (
                  // A shaped body (sub-regions S5a-2) draws no dash: an unscored night there may be one whose
                  // places are outside the reader's sub-regions, which is not "unscored".
                  <span className="wf-map-peek-wr-verdict wf-map-peek-wr-unscored">&mdash;</span>
                )
              ) : row.kind === EVENT_KIND.HW ? (
                // No score on the High-water row: a dash and the bolt (aria-hidden), like the week menu.
                <span className="wf-map-peek-wr-verdict wf-map-peek-wr-unscored" data-testid="wf-map-peek-wr-hw">
                  &mdash;
                  {' '}
                  <span className="wf-win-row-bigseas" aria-hidden="true"><BoltIcon /></span>
                </span>
              ) : (
                verdict ? (
                  <b className="wf-map-peek-wr-verdict" data-tier={verdict.tier}>
                    {VERDICT_LABEL[verdict.tier] || VERDICT_LABEL.AWAITING}
                  </b>
                ) : (
                  <span className="wf-map-peek-wr-verdict wf-map-peek-wr-unscored">&mdash;</span>
                )
              )}
            </button>
          );
        })}
      </div>
      {onOpenDrilldown && (
        <button
          type="button"
          data-testid="wf-map-peek-drilldown"
          className="wf-map-peek-wr wf-map-peek-drilldown"
          aria-haspopup="dialog"
          onClick={onOpenDrilldown}
        >
          <span aria-hidden="true">&#9636; </span>
          This window, region by region
        </button>
      )}
      {/* "See all N" (glance-to-map-plan.md G1): the ranked spot list for the window on screen, the phone's door to the
          button the desktop Map carries beside Regions. A row in this section, never a fifth peek button. Hosted by the
          shell in a bottom sheet. Withheld where no card exists (the caller passes null). */}
      {listDoor && (
        <button
          type="button"
          data-testid="wf-map-peek-list"
          className="wf-map-peek-wr wf-map-peek-drilldown"
          aria-haspopup="dialog"
          onClick={listDoor.onOpen}
        >
          <span aria-hidden="true">&#9776; </span>
          {listDoor.count > 0
            ? `See all ${listDoor.count} ${listDoor.count === 1 ? 'spot' : 'spots'}`
            : 'Open the list'}
        </button>
      )}
      {/* The Lite aurora door (aurora-pro-door-plan.md §2.2): after the list and its drilldown row, before the
          topics strip so it sits next to the aurora hot topic. Not inside the listbox: it is no option. */}
      {auroraDoor && (
        <div data-testid="wf-map-peek-aurora-door" className="wf-map-peek-aurora-door">
          <ProUpsellDoor
            label={auroraDoor.label}
            heading={AURORA_UPSELL_HEADING}
            body={AURORA_UPSELL_BODY}
            testIdPrefix="wf-aurora-upsell"
            className="wf-pro-upsell-door--inline"
            // Focus must fall to <body> when the section closes: `PeekBody`'s fallback acts only there.
            skipUnmountHandoff
            guide={{ section: 'auroraMap' }}
          />
        </div>
      )}
      {/* The four-day hot-topics strip, sheet variant (hot-topics-by-day M4): the phone's way to topics. */}
      {topics}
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
  /** The phone's four-day hot-topics section (`MapTopicStrip variant="sheet"`), after the list; null when none. */
  topics: PropTypes.node,
  /** The Lite reader's aurora Pro door (aurora-pro-door-plan.md §2.2); null draws nothing. */
  auroraDoor: PropTypes.shape({ label: PropTypes.string.isRequired }),
};
