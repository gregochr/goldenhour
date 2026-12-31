import PropTypes from 'prop-types';

/**
 * The window control's PropTypes, kept apart from the components that carry them: declarations only, no logic, so the
 * component files hold nothing but behaviour. Each export is assigned to its component as `propTypes`.
 */

/** PropTypes of `ControlView` (`WindowControl.jsx`). */
export const ControlViewPropTypes = { view: PropTypes.object.isRequired };

/** PropTypes of `StatusLines` (`WindowControl.jsx`). */
export const StatusLinesPropTypes = { view: PropTypes.object.isRequired };

/** PropTypes of `StepButton` (`WindowControl.jsx`). */
export const StepButtonPropTypes = {
  testId: PropTypes.string.isRequired,
  label: PropTypes.string,
  describedBy: PropTypes.string,
  title: PropTypes.string,
  disabled: PropTypes.bool.isRequired,
  onPress: PropTypes.func.isRequired,
  glyph: PropTypes.string.isRequired,
  tickVerdict: PropTypes.object,
};

/** PropTypes of `PillBody` (`WindowControl.jsx`). */
export const PillBodyPropTypes = {
  loading: PropTypes.bool.isRequired,
  olderDayLoadingLabel: PropTypes.string,
  active: PropTypes.object,
  activeVerdict: PropTypes.object,
  scopeIsArea: PropTypes.bool,
  thinCounts: PropTypes.instanceOf(Map),
};

/** PropTypes of `ActivePillContent` (`WindowControl.jsx`). */
export const ActivePillContentPropTypes = {
  active: PropTypes.object.isRequired,
  activeVerdict: PropTypes.object,
  scopeIsArea: PropTypes.bool,
  thinCounts: PropTypes.instanceOf(Map),
};

/** PropTypes of `PillVerdictSlot` (`WindowControl.jsx`). */
export const PillVerdictSlotPropTypes = {
  active: PropTypes.object.isRequired,
  activeVerdict: PropTypes.object,
  scopeIsArea: PropTypes.bool,
  ratedCount: PropTypes.number,
};

/** PropTypes of `WindowPill` (`WindowControl.jsx`). */
export const WindowPillPropTypes = {
  pillRef: PropTypes.object.isRequired,
  pillOverride: PropTypes.shape({ expanded: PropTypes.bool, controlsId: PropTypes.string, onPress: PropTypes.func }),
  open: PropTypes.bool.isRequired,
  setOpen: PropTypes.func.isRequired,
  loading: PropTypes.bool.isRequired,
  olderDayLoadingLabel: PropTypes.string,
  active: PropTypes.object,
  activeVerdict: PropTypes.object,
  shaped: PropTypes.bool,
};

/** PropTypes of `BetterLine` (`WindowControl.jsx`). */
export const BetterLinePropTypes = {
  betterRef: PropTypes.object.isRequired,
  hadFocusRef: PropTypes.object.isRequired,
  betterNext: PropTypes.shape({ text: PropTypes.string.isRequired, tier: PropTypes.string.isRequired }).isRequired,
  tier: PropTypes.string,
  onPress: PropTypes.func.isRequired,
};

/** PropTypes of `WindowControl` (`WindowControl.jsx`). */
export const WindowControlPropTypes = {
  /** The night the aurora alert describes, and its level: that night's aurora chip follows the level. */
  /** Changes on each day-dot jump from the Hot topics row; the control flashes for {@link FLASH_MS}. */
  flashKey: PropTypes.number,
  events: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired,
    kind: PropTypes.string.isRequired,
    eventType: PropTypes.string.isRequired,
    date: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    /**
     * Day-only form of `label` with the trailing SUNRISE/SUNSET word stripped (kind-chip dedup).
     * Optional rather than required: every row `utils/mapEvents.js` builds carries it, but the
     * component falls back to `label` for a caller that predates the field.
     */
    dayLabel: PropTypes.string,
    time: PropTypes.string,
    bestRating: PropTypes.number,
    scored: PropTypes.bool,
    /**
     * A solar window that has gone (outcome-rating-plan.md §2 #2): the pill wears a `Past` tag where
     * a verdict would be, and the steppers name it "past".
     */
    past: PropTypes.bool,
    badges: PropTypes.array,
    rosterNote: PropTypes.string,
    /** `'best'` / `'also'` when this window is one of the forecast's two served picks. */
    pickKind: PropTypes.oneOf(['best', 'also']),
  })).isRequired,
  /** Index into `events` of the currently-shown row; -1 when nothing matches yet. */
  activeIndex: PropTypes.number.isRequired,
  /** Called with the chosen row — never an index, so the caller never has to re-look it up. */
  onSelect: PropTypes.func.isRequired,
  /**
   * Controlled dropdown state (map-tab-v2-plan.md §3 P7's menu exclusivity). Omit both this and
   * `onOpenChange` for the original uncontrolled behaviour.
   */
  open: PropTypes.bool,
  /** Fired on every open/close this component would otherwise have applied to local state. */
  onOpenChange: PropTypes.func,
  /**
   * Row id → that window's verdict, from `utils/mapVerdict.buildEvVerdicts`. Optional: omitting it
   * renders the control exactly as it did before this phase, which is what the frozen Plan-tab
   * overlay would get if it ever mounted this control (it does not).
   */
  verdicts: PropTypes.instanceOf(Map),
  /**
   * Row id to the thin-sample `· N rated` count (`utils/mapThinSample.buildThinCounts`). Optional:
   * absent or a missing row draws nothing, which is every window but a thinly-rated one.
   */
  thinCounts: PropTypes.instanceOf(Map),
  /**
   * The "<day> <event> is better" line (`utils/mapLanding.betterNextWindow`, map-landing-nocard-plan.md
   * P2): the second solar window to select on a press, the sentence, and its tier word. Null (the
   * default, and what the phone passes) draws nothing.
   */
  betterNext: PropTypes.shape({
    row: PropTypes.object.isRequired,
    text: PropTypes.string.isRequired,
    tier: PropTypes.string.isRequired,
  }),
  /**
   * The Sun / Night state (`hooks/useNightNav.js`): the switch in the control, and in Night the last-night
   * description. Null draws no switch (and the control behaves as in Sun).
   */
  nightNav: PropTypes.shape({
    mode: PropTypes.oneOf(['sun', 'night']),
    nightOffered: PropTypes.bool,
    nights: PropTypes.arrayOf(PropTypes.object),
    activeRow: PropTypes.shape({ date: PropTypes.string }),
    setMode: PropTypes.func,
  }),
  /**
   * The body was shaped by the reader's picks (sub-regions S5a-2): a window row with no served best star
   * draws nothing in place of the dash, and a night pill's name leaves out "not scored yet". Default false.
   */
  shaped: PropTypes.bool,
  /** Whether the scope segment reads "My area" — decides only the all-in-scope wording. */
  scopeIsArea: PropTypes.bool,
  /** Opens the window panel on the row in force (map-landing-plan.md §3 L5). Null withholds it. */
  onOpenWindowPanel: PropTypes.func,
  /** A ref the caller attaches to the pill, to return focus to it from a route it owns. */
  pillRef: PropTypes.object,
  /** Called with this control's own `step(delta)` (-1 or 1) after every render, and with null when it unmounts. */
  registerStep: PropTypes.func,
  /**
   * Whether one more stored past day can be fetched (outcome-rating-plan.md §2 #2, O3b) — derived in
   * `WindowFirstMapPane` from the dates it holds against the T-4 floor, and false under a rewind.
   * Turns `‹` on the oldest window into the fetch and draws the Load row.
   */
  canLoadOlder: PropTypes.bool,
  /** The map's UK civil today, so the menu's day headings share the rows' clock; absent reads the app clock. */
  todayStr: PropTypes.string,
  /** The day {@code canLoadOlder} would fetch, as the control names it: {@code Thu 13}. */
  olderDayLabel: PropTypes.string,
  /** The day being fetched right now ({@code Thu 13}), or null. Non-null puts the control in its loading state. */
  olderDayLoadingLabel: PropTypes.string,
  /**
   * The most recently loaded older day, as {@code Fri 16}, when it came back with no rows
   * (outcome-rating-plan.md §4 #15, amended 2026-10-17). Draws the quiet `No stored forecast for …` line
   * in the Load row's place and has the status region say it. It stays at the T-4 floor, where no Load
   * row follows, so the disabled `‹` is explained.
   */
  emptyOlderDayLabel: PropTypes.string,
  /** Fetches the next older day. The caller owns the fetch and what selection does when it lands. */
  onLoadOlderDay: PropTypes.func,
  /**
   * Row id to the number of locations the signed-in reader has rated for that PAST window
   * (outcome-rating-plan.md §2 #6, O4b; built in the pane by {@code utils/outcomeRatingJoin}). A
   * zero prints {@code Not rated}; an id the map LACKS — and a null map — is unknown (not read yet, a
   * failed read, a rewind) and prints nothing in the cell.
   */
  ratedCounts: PropTypes.instanceOf(Map),
  /**
   * Phone-only: replaces the pill body's dropdown-opening behaviour and popup semantics with the
   * peek sheet's Windows section (map-mobile-sheet-plan.md §3 M2 task 4). Null keeps the original
   * listbox dropdown, unchanged — every desktop/tablet caller omits this.
   */
  pillOverride: PropTypes.shape({
    /** Called on a pill press instead of toggling the local/controlled dropdown. */
    onPress: PropTypes.func.isRequired,
    /** Whether the peek sheet's Windows section is open — replaces the dropdown's own `open`. */
    expanded: PropTypes.bool.isRequired,
    /** The element the pill's `aria-controls` should name instead of `wf-win-listbox`. */
    controlsId: PropTypes.string.isRequired,
  }),
  /**
   * The map view's pull-down (Fell F5e): the window's light, "Tide this window" and, on the phone, the origin, as one
   * rendered block. On desktop and tablet it heads the dropdown, outside the listbox; with {@code phone} it is a
   * non-modal popover on a new stepper button, opened and closed by the caller's {@code onOpenChange}. Null draws
   * neither the block nor the button.
   */
  pulldown: PropTypes.shape({
    content: PropTypes.node,
    phone: PropTypes.bool,
    open: PropTypes.bool,
    onOpenChange: PropTypes.func,
  }),
};

/** PropTypes of `Medallion` (`WindowControlParts.jsx`). */
export const MedallionPropTypes = { kind: PropTypes.oneOf(['best', 'also']) };

/** PropTypes of `VerdictLine` (`WindowControlParts.jsx`). */
export const VerdictLinePropTypes = {
  verdict: PropTypes.shape({ tier: PropTypes.string.isRequired }).isRequired,
  ratedCount: PropTypes.number,
};

/** PropTypes of `VerdictScopedSub` (`WindowControlParts.jsx`). */
export const VerdictScopedSubPropTypes = {
  verdict: PropTypes.shape({ scope: PropTypes.shape({ tierMinutes: PropTypes.number }) }).isRequired,
  region: PropTypes.string,
  scopeText: PropTypes.string.isRequired,
};

/** PropTypes of `VerdictCell` (`WindowControlParts.jsx`). */
export const VerdictCellPropTypes = {
  verdict: PropTypes.shape({
    tier: PropTypes.string.isRequired,
    regionName: PropTypes.string,
    sharingCount: PropTypes.number,
    allInScope: PropTypes.bool,
    scope: PropTypes.shape({ tierMinutes: PropTypes.number }),
  }),
  scopeIsArea: PropTypes.bool,
  ratedCount: PropTypes.number,
};

/** PropTypes of `StepTick` (`WindowControlParts.jsx`). */
export const StepTickPropTypes = {
  verdict: PropTypes.shape({ tier: PropTypes.string }),
};

/** PropTypes of `KindChip` (`WindowControlParts.jsx`). */
export const KindChipPropTypes = {
  row: PropTypes.shape({
    kind: PropTypes.string,
    eventType: PropTypes.string,
  }).isRequired,
};

/** PropTypes of `NightWindowRow` (`WindowControlParts.jsx`). */
export const NightWindowRowPropTypes = {
  row: PropTypes.shape({
    id: PropTypes.string.isRequired,
    date: PropTypes.string.isRequired,
    eventType: PropTypes.string,
    scored: PropTypes.bool,
    verdict: PropTypes.string,
    nightEvent: PropTypes.shape({ kind: PropTypes.string }),
    rosterNote: PropTypes.string,
  }).isRequired,
  active: PropTypes.bool.isRequired,
  onSelect: PropTypes.func.isRequired,
  showerName: PropTypes.string,
  todayStr: PropTypes.string,
};

/** PropTypes of `WindowRowMain` (`WindowControlParts.jsx`). */
export const WindowRowMainPropTypes = {
  row: PropTypes.shape({
    dayLabel: PropTypes.string,
    label: PropTypes.string,
    time: PropTypes.string,
    pickKind: PropTypes.oneOf(['best', 'also']),
    bigSeasAligned: PropTypes.bool,
    kind: PropTypes.string,
  }).isRequired,
};

/** PropTypes of `WindowRowScore` (`WindowControlParts.jsx`). */
export const WindowRowScorePropTypes = {
  row: PropTypes.shape({
    scored: PropTypes.bool,
    bestRating: PropTypes.number,
    kind: PropTypes.string,
  }).isRequired,
  shaped: PropTypes.bool,
  verdict: PropTypes.shape({ tier: PropTypes.string }),
};

/** PropTypes of `RatedCell` (`WindowControlParts.jsx`). */
export const RatedCellPropTypes = { ratedCount: PropTypes.number };

/** PropTypes of `PastWindowRow` (`WindowControlParts.jsx`). */
export const PastWindowRowPropTypes = {
  row: PropTypes.shape({
    id: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    dayLabel: PropTypes.string,
    time: PropTypes.string,
  }).isRequired,
  active: PropTypes.bool.isRequired,
  onSelect: PropTypes.func.isRequired,
  ratedCount: PropTypes.number,
};

/** PropTypes of `WindowRow` (`WindowControlParts.jsx`). */
export const WindowRowPropTypes = {
  showerName: PropTypes.string,
  todayStr: PropTypes.string,
  shaped: PropTypes.bool,
  verdict: PropTypes.shape({ tier: PropTypes.string }),
  row: PropTypes.shape({
    id: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    /** See `events[].dayLabel` above — same optional-with-fallback contract. */
    dayLabel: PropTypes.string,
    time: PropTypes.string,
    bestRating: PropTypes.number,
    scored: PropTypes.bool,
    /** A window that has gone — drawn by {@link PastWindowRow}, in the EARLIER group. */
    past: PropTypes.bool,
    badges: PropTypes.array,
    rosterNote: PropTypes.string,
    /** `'best'` / `'also'` when this window is one of the forecast's two served picks. */
    pickKind: PropTypes.oneOf(['best', 'also']),
    /** The served big-seas high water lands on this event (big-seas plan F1): draws the big-seas wave. */
    bigSeasAligned: PropTypes.bool,
    /** `'hw'` for the daylight High-water row (draws the wave and says "big seas, high water"). */
    kind: PropTypes.string,
  }).isRequired,
  active: PropTypes.bool.isRequired,
  onSelect: PropTypes.func.isRequired,
  /** The count a PAST row's `{n} rated` reads: 0 prints `Not rated`, null (unknown) prints nothing. */
  ratedCount: PropTypes.number,
};

/** PropTypes of `EarlierHead` (`WindowControlMenu.jsx`). */
export const EarlierHeadPropTypes = {
  showEarlier: PropTypes.bool.isRequired,
  noStoredLine: PropTypes.string,
  loadable: PropTypes.bool.isRequired,
  loading: PropTypes.bool.isRequired,
  olderDayLabel: PropTypes.string,
  onLoadOlder: PropTypes.func.isRequired,
};

/** PropTypes of `ScopeNote` (`WindowControlMenu.jsx`). */
export const ScopeNotePropTypes = {
  listScope: PropTypes.object,
  listScopeText: PropTypes.string.isRequired,
};

/** PropTypes of `EarlierDays` (`WindowControlMenu.jsx`). */
export const EarlierDaysPropTypes = {
  earlierGroups: PropTypes.array.isRequired,
  rowProps: PropTypes.object.isRequired,
  ratedCounts: PropTypes.instanceOf(Map),
};

/** PropTypes of `LaterDays` (`WindowControlMenu.jsx`). */
export const LaterDaysPropTypes = {
  earlierGroups: PropTypes.array.isRequired,
  laterGroups: PropTypes.array.isRequired,
  rowProps: PropTypes.object.isRequired,
};

/** PropTypes of `MoreRow` (`WindowControlMenu.jsx`). */
export const MoreRowPropTypes = {
  onOpenWindowPanel: PropTypes.func.isRequired,
  setOpen: PropTypes.func.isRequired,
  pillRef: PropTypes.object.isRequired,
};

/** PropTypes of `WindowMenu` (`WindowControlMenu.jsx`). */
export const WindowMenuPropTypes = {
  menuRef: PropTypes.object.isRequired,
  split: PropTypes.bool,
  pulldown: PropTypes.node,
  head: PropTypes.shape(EarlierHeadPropTypes).isRequired,
  list: PropTypes.shape({
    earlierGroups: PropTypes.array.isRequired,
    laterGroups: PropTypes.array.isRequired,
    listScope: PropTypes.object,
    listScopeText: PropTypes.string,
  }).isRequired,
  rowProps: PropTypes.object.isRequired,
  rowFocus: PropTypes.shape({
    onFocus: PropTypes.func,
    onBlur: PropTypes.func,
    onPointerDown: PropTypes.func,
  }).isRequired,
  ratedCounts: PropTypes.instanceOf(Map),
  onOpenWindowPanel: PropTypes.func,
  setOpen: PropTypes.func.isRequired,
  pillRef: PropTypes.object.isRequired,
};
