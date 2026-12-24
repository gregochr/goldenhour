import { askPeekMode, peekRestingHeight, peekTargetHeight } from '../askPeek.js';
import { NO_INSET } from '../askCamera.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function buildAskPanelState({
  askMayOpenPlace, askRefsOut, askRowOn, bigSeasOut, dockPickOn, isMobile, menusOut, placeOpenerRef,
  placePanelAny, placeSheetHeight, props, selectedLocationName, selectionOut, setSelectedLocationName,
  stepPlaceRef,
}) {
  const { askActive } = bigSeasOut;
  const { askMoveClockRef } = askRefsOut;
  const { askPhase, askPicks, askSelectedRank, onSelectAskPick } = props;
  const { askPlaceName } = selectionOut;
  const { openMapMenu, setOpenMapMenu } = menusOut;
  /**
   * The peek sheet's own open section — a VALUE of `openMapMenu`, not a second piece of state
   * (map-mobile-sheet-plan.md §5 D-1). `'peek:win' | 'peek:tide' | 'peek:lay'` strip down to
   * `'win' | 'tide' | 'lay'` for `MapPeekSheet`'s own prop; every other `openMapMenu` value (the
   * desktop dropdown, `'jump'`, `'filters'`, `'legend'`, `'window-panel'`) reads as collapsed here,
   * which is exactly the exclusivity rule §1 #9 draws attention to. Phone only — desktop never sets
   * a `'peek:'` value at all, so this is always null there regardless of the `isMobile` guard.
   */
  const sheetSection = isMobile && typeof openMapMenu === 'string' && openMapMenu.startsWith('peek:')
    && openMapMenu !== 'peek:ask'
    ? openMapMenu.slice(5)
    : null;

  // ── The Ask button and body of the sheet (F4, plan §2.7's phone paragraph; C2 moved Ask into the row) ──
  // Three facts, one derivation (`utils/askPeek.js`): is the Ask section EXPANDED (a value of
  // `openMapMenu`, D-1's one gate), is another section open, and is an answer SETTLED (Ask's state).
  // "Minimised" is no flag: it is a settled answer with nothing open. The button exists only on a phone,
  // and while Ask is offered.
  const askMode = askPeekMode({
    offered: askRowOn,
    expanded: askRowOn && openMapMenu === 'peek:ask',
    section: sheetSection,
    phase: askPhase,
  });
  /** What the sheet RESTS at — `--psh`, the place sheet's floor and the chrome's. See `peekRestingHeight`. */
  const peekResting = isMobile ? peekRestingHeight() : null;
  /** What the sheet is heading for — the camera's inset, and the label placer's obstacle. */
  const peekTarget = peekTargetHeight(askMode, sheetSection != null);

  /**
   * What the phone's peek sheet covers of the frame, for the camera (F4, plan §2.7): the sheet's TARGET
   * height — 470 with the Ask section open, 356 under another section, 74 at rest (the minimised line
   * included) — as a bottom inset, so the picks are fitted into what the reader can see. The camera clamps it to 60%
   * of the frame (`utils/askCamera.js`), and re-applies its last move when it changes, which is how the
   * map re-fits when the answer is minimised. Only while picks are on the map and the sheet is a phone's:
   * everywhere else it is no inset at all, which is what the camera was already being given.
   */
  const askInset = isMobile && askActive ? { ...NO_INSET, bottom: peekTarget } : NO_INSET;
  /** The place sheet's cover, which a move of Ask's camera pads by too (read when it moves, never a re-apply of its own). */
  const askPlaceCover = isMobile && selectedLocationName != null && placeSheetHeight > 0
    ? peekResting + placeSheetHeight : 0;

  /**
   * A peek button (or the phone pill override) was pressed — the ONE toggle rule both routes share
   * (map-mobile-sheet-plan.md §3 M2 task 4). Pressing the ACTIVE section's own button collapses it;
   * pressing a different one switches without collapsing (README rule 2).
   *
   * <p>⚠️ **Clears the selection FIRST** (§5 D-7's reverse-order clause, task 8) — the callout and
   * an open sheet must never coexist on the phone in EITHER order: every callout-opening route is a
   * map tap, which the map-touch listener below already collapses the sheet for, and this is the
   * reverse route — growing the sheet while a callout is up would otherwise place a card for the
   * RESTING sheet underneath an open one a beat later. Harmless to call with nothing selected.
   */
  function handlePeekPress(section) {
    setSelectedLocationName(null);
    setOpenMapMenu((cur) => (cur === `peek:${section}` ? null : `peek:${section}`));
  }

  /**
   * The Ask camera is about to make a move of its own, ending at {@code until}: stamped so the sheet's
   * map-touch listener can tell the zoom Leaflet fires for it from a hand (`SheetDismissOnMapTouch`).
   */
  function stampAskMove(until) {
    askMoveClockRef.current = until;
  }

  /**
   * A pick chip (or its pin) was pressed: choose the pick's card, and — on the phone — open the pick's own
   * callout over the minimised answer (docs/engineering/phone-pick-callout-plan.md §3 P1, which supersedes
   * the F4 rule that expanded the answer). Tablet and desktop choose the card and nothing else:
   * {@code onSelectAskPick(rank)}, no callout.
   *
   * <p>On the phone the press asks for the callout by {@code onSelectAskPick(rank, {callout: true})}: the
   * intent rides the choice (`AskContext.selectPick`, atomic with its nonce), and the window-follow effect
   * below opens the callout once the pick's row has been followed, so the card describes the pick's OWN
   * window. This handler does the other half, synchronously: it turns any open peek value (Windows, Tide,
   * Layers, or an EXPANDED answer) to null, so the sheet is already at its resting height when the camera
   * flies (`peekTarget` is then 74, not 470) and no commit holds a callout beside an open sheet. An
   * expanded answer is minimised on purpose: the callout opens and an expanded sheet never coexist, and
   * a reader who wants the cards back taps the line.
   *
   * <p>⚠️ **A drilldown, Regions or Filters stays open** — those are panels ABOUT the map that persist
   * under a press on it (map-landing L3), exactly as they do under an ordinary chip, which opens its
   * callout over them. ⚠️ **The standing selection is cleared only when the tapped place is a different
   * one**: a re-tap of a `1·2` place (one chip, two windows) steps to the other window and must not tear
   * its callout down and rebuild it. The window-follow effect clears it too, then installs the place, in
   * one batch.
   */
  function handleSelectAskPick(rank, { opener = null, step = false } = {}) {
    if (!askMayOpenPlace) {
      onSelectAskPick?.(rank);
      return;
    }
    onSelectAskPick?.(rank, { callout: true });
    const pick = askPicks.find((p) => p.rank === rank);
    const place = askPlaceName(pick?.locationId, pick?.name);
    // The panel's own ‹ › keep the panel (and the focus on the arrow) and let the window-follow effect swap the place in
    // the same batch; a card or a marker clears a different place first, as the phone's chips do.
    if (step) {
      stepPlaceRef.current = place;
    } else {
      stepPlaceRef.current = null;
      placeOpenerRef.current = opener ? { opener, place } : null;
    }
    if (!step && place !== selectedLocationName) setSelectedLocationName(null);
    setOpenMapMenu((cur) => (typeof cur === 'string' && cur.startsWith('peek:') ? null : cur));
  }

  /**
   * The two doors out of the Ask section's "Plan this" view (F5, plan §2.8) — the phone's version of what
   * the shell hands the dock and the sheet.
   *
   * <p>"Show on map ›" is {@link #handleSelectAskPick}: it follows the pick's window, opens its place's card and
   * collapses the peek, the very thing a tap on that pick's marker does.
   *
   * <p>Each door exists only when the host handed one over: a control that does nothing is not drawn.
   */
  /**
   * "Pick n of N" for the panel's bar: set when the place on screen is one of the current answer's picks and a card may
   * open a place (K5). The picks are taken in rank order and the arrows stop at the ends. A place that two picks share
   * (one chip, two windows) reads as the pick the answer has chosen, else its first.
   */
  const panelPickNav = (() => {
    if (!placePanelAny || !dockPickOn || askPicks.length === 0) return null;
    const sorted = [...askPicks].sort((a, b) => a.rank - b.rank);
    const here = sorted.filter((p) => askPlaceName(p.locationId, p.name) === selectedLocationName);
    if (here.length === 0) return null;
    const current = here.find((p) => p.rank === askSelectedRank) ?? here[0];
    const at = sorted.indexOf(current);
    return {
      n: at + 1,
      total: sorted.length,
      canPrev: at > 0,
      canNext: at < sorted.length - 1,
      onStep: (delta) => {
        const next = sorted[at + delta];
        if (next) handleSelectAskPick(next.rank, { step: true });
      },
    };
  })();

  return {
    askInset, askMode, askPlaceCover, handlePeekPress, handleSelectAskPick, panelPickNav, peekResting,
    peekTarget, sheetSection, stampAskMove,
  };
}