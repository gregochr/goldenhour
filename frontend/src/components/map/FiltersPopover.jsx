import { useRef } from 'react';
import PropTypes from 'prop-types';
import { foreignModalOverPaneOf } from '../../utils/mapForeignModal.js';
import { useOutsideDismiss } from '../../hooks/useOutsideDismiss.js';
import { rampForKind } from '../../utils/kindRamp.js';
import { useTheme } from '../../hooks/useTheme.js';
import BottomSheet from '../BottomSheet.jsx';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { useFitToFrame } from '../../hooks/useFitToFrame.js';
import { useClearFocus } from '../../hooks/useClearFocus.js';
import FiltersChip from './FiltersChip.jsx';
import FiltersRows from './FiltersRows.jsx';

/**
 * The Map tab's filters popover — map-tab-v2-plan.md §3 P7,
 * docs/design/map-tab-v2/README.md "§4 Filters popover".
 *
 * <p>Replaces the tab's old slide-down drawer (the {@code advancedOpen}/`advanced-filters-panel`
 * pair, which only the Plan-tab overlay still used and which went with it in overlay convergence
 * C5). A single chip (`Filters`, with a count badge, `▾`) opens a 318px panel over
 * the map; the count excludes scope on purpose (§4: "N = count of active filters, scope not
 * counted") because switching "My area" ⇄ "Everywhere" reframes the camera rather than hiding
 * anything the reader asked to see.
 *
 * <p>Every row ports the OLD drawer's own semantics rather than the design mock's literal shape —
 * plan §3 P7 says so explicitly ("keep the persisted `mapFilterMinStars` default"): the minimum-
 * rating control stays a true "this-and-above" threshold (always a value, no "Any" state, unlike
 * the mock's five-way segment), and the drive-time control gains the mock's three named tiers
 * (45 min / 1h 30 / 2h 30) as a segmented control in place of the old `<select>`, because the two
 * live in separate `MapView` mounts (this one, and the untouched overlay) and so cannot disagree
 * with each other by construction.
 *
 * <p>Purely presentational and fully controlled: every value and every setter is a prop, and this
 * component holds no filter state of its own. It owns its own open/close plumbing (click-outside,
 * `Escape`) and the wrapper; the rows are {@code FiltersRows}.
 *
 * <h2>Phone: the same rows, in a {@code BottomSheet} (map-tab-v2-plan.md §3 P12)</h2>
 *
 * <p>README "Responsive" table: the 318px popover becomes a bottom sheet under the app's own
 * {@code useIsMobile} breakpoint (≤639px — reconciled from the design bundle's 390px iPhone
 * viewport, per the plan's own note that {@code useIsMobile} is the breakpoint to carry, not the
 * bundle's literal figure). {@code FiltersRows} is shared byte-for-byte between the two shapes —
 * only the OUTER wrapper changes — so a filter row can never drift between viewports. `modal={false}`
 * on the sheet: this is `FiltersPopover`'s own disclosure widget, exactly like the desktop popover
 * beside it (no `aria-modal` there either, and `useDialogFocus` never traps focus either way), not
 * a modal dialog that happens to render at the bottom of the screen. The outside-click listener
 * below is desktop-only — `BottomSheet` already dismisses on its own backdrop, and `rootRef` does
 * not contain the sheet's body once it is portalled to `document.body`, so leaving that listener
 * live on a phone would close the sheet on the FIRST tap inside it.
 */
export default function FiltersPopover({
  open, onOpenChange, activeCount, onClearAll,
  chipHidden = false, restoreFallback = null, doorLens = null, eventType,
  ...rows
}) {
  // The theme's ramp (F4a): a theme change re-renders this and re-colours the swatch.
  const ramp = rampForKind(eventType, useTheme());
  const rootRef = useRef(null);
  const panelRef = useRef(null);
  const chipRef = useRef(null);
  const isMobile = useIsMobile();

  const showClear = activeCount > 0;
  const { clearDoorLens, clearAll } = useClearFocus({
    panelRef, chipRef, doorLens, showClear, onClearAll,
  });

  // The desktop/tablet panel must fit the map frame it opens in (owner report, 2026-10-08) — see
  // `useFitToFrame`. The phone's `BottomSheet` scrolls its own body, so the hook stands down there.
  useFitToFrame(panelRef, rootRef, { direction: 'down', open, disabled: isMobile });

  // Desktop/tablet only — see the class doc's phone section. `BottomSheet`'s own backdrop is the
  // phone's dismiss surface, and its content is portalled OUTSIDE `rootRef`, so this listener would
  // otherwise fire (and close the sheet) on the very first tap inside it. A press on the MAP
  // dismisses nothing on desktop and tablet — `useOutsideDismiss` carries that rule for all six map
  // panels so they cannot drift apart. (⚠️ The sentence was here twice, consecutively, saying the
  // same thing with the same stale count; L7's sweep merged them.)
  //
  // ⚠️ **The phone is genuinely different, and the rule does not hold there.** `enabled: !isMobile`
  // withholds the listener because the `BottomSheet` below is portalled outside `rootRef` and this
  // would close it on the first tap inside it — but that sheet's own backdrop is `fixed inset-0`
  // with `onClick={onClose}` and it locks body scroll, so a tap on the map DOES dismiss here and
  // the map cannot be panned at all while it is open. Pre-existing (the sheet's behaviour, not
  // L3's) and recorded rather than fixed, because changing it means changing `BottomSheet`'s own
  // dismiss surface — map-landing-plan.md §6 Q9.
  useOutsideDismiss({
    open, rootRef, onDismiss: () => onOpenChange(false), enabled: !isMobile,
  });

  function onKeyDown(e) {
    // ⚠️ Stand down entirely while a dialog from OUTSIDE the map pane is over it — the same
    // predicate `MapView`'s pane handler and the drilldown's two panels read. Without it this
    // operates the map BEHIND an open sheet: `map-landing-plan.md`
    // §4 #37 recorded that for the two panels, and an accessibility lens then found this control
    // is on the very route that reaches them — a keyboard reader gets here by Tabbing out of the
    // non-trapping sheet onto the pill, so the drilldown cannot be opened behind a sheet without
    // opening THIS first.
    if (foreignModalOverPaneOf(rootRef.current)) return;
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      // The desktop/tablet panel unmounts as it closes, so focus inside it goes back to the chip first. The phone's
      // sheet restores its own opener.
      if (panelRef.current?.contains(document.activeElement)) chipRef.current?.focus({ preventScroll: true });
      onOpenChange(false);
    }
  }

  // The rows themselves — identical on every viewport (class doc's phone section). Only the wrapper around them
  // differs: a positioned popover `<div>` on desktop/tablet, a `BottomSheet` on the phone.
  const panelBody = (
    <FiltersRows
      {...rows}
      eventType={eventType}
      ramp={ramp}
      doorLens={doorLens}
      onClearDoorLens={clearDoorLens}
      showClear={showClear}
      onClearAll={clearAll}
    />
  );

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={rootRef} data-testid="wf-filters" className="wf-filters" onKeyDown={onKeyDown}>
      {/* ⚠️ Withheld, not merely hidden, on the phone Layers section's host mount
          (map-mobile-sheet-plan.md §3 M2 task 6) — see `RegionsJump`'s identical note. */}
      {!chipHidden && (
        <FiltersChip chipRef={chipRef} open={open} onOpenChange={onOpenChange} activeCount={activeCount} />
      )}

      {isMobile ? (
        <BottomSheet
          open={open}
          onClose={() => onOpenChange(false)}
          label="Map filters"
          back="close"
          modal={false}
          reserveCloseStrip
          restoreFallback={restoreFallback}
        >
          <div ref={panelRef} id="wf-filters-panel" data-testid="wf-filters-panel" className="wf-filters-sheet">
            {panelBody}
          </div>
        </BottomSheet>
      ) : (
        open && (
          <div ref={panelRef} id="wf-filters-panel" data-testid="wf-filters-panel" className="wf-filters-panel" role="dialog" aria-label="Map filters">
            {panelBody}
          </div>
        )
      )}
    </div>
  );
}

export { DRIVE_TIME_TIERS } from '../../utils/driveTimeTiers.js';

FiltersPopover.propTypes = {
  open: PropTypes.bool.isRequired,
  eventType: PropTypes.string,
  onOpenChange: PropTypes.func.isRequired,
  minStars: PropTypes.number.isRequired,
  onSelectMinStars: PropTypes.func.isRequired,
  words: PropTypes.bool,
  activeTypeFilters: PropTypes.instanceOf(Set).isRequired,
  onToggleType: PropTypes.func.isRequired,
  subjectChips: PropTypes.arrayOf(PropTypes.array).isRequired,
  seasonalFeatures: PropTypes.arrayOf(PropTypes.string),
  role: PropTypes.string,
  driveTimeFilter: PropTypes.number.isRequired,
  driveLocked: PropTypes.bool,
  /** True when the reader's drives are unmeasured (not LITE): the tier buttons are disabled with a hint. */
  driveUnmeasured: PropTypes.bool,
  onSelectDriveTime: PropTypes.func.isRequired,
  darkSkyFilter: PropTypes.bool.isRequired,
  onToggleDarkSky: PropTypes.func.isRequired,
  darkSkyThreshold: PropTypes.number,
  hasHome: PropTypes.bool,
  heatArea: PropTypes.bool,
  onSelectScope: PropTypes.func,
  /**
   * The scope segment of a body shaped by the reader's picks (sub-regions S5a-2): present only when the
   * body is shaped and holds at least one pick. {@code view} is which camera frame is current ('picks' fits
   * the allowed places, 'all' the roster); {@code onSelect('picks' | 'all')} moves the camera and nothing
   * else. Absent, the home segment above is the only scope control, exactly as before.
   */
  picksScope: PropTypes.shape({
    view: PropTypes.oneOf(['picks', 'all']),
    onSelect: PropTypes.func.isRequired,
  }),
  areaLabel: PropTypes.string,
  isAuroraMode: PropTypes.bool,
  isAstroMode: PropTypes.bool,
  showAdminRow: PropTypes.bool,
  showStandDown: PropTypes.bool,
  onToggleStandDown: PropTypes.func,
  hasStandDown: PropTypes.bool,
  showUnrated: PropTypes.bool,
  onToggleUnrated: PropTypes.func,
  hasUnrated: PropTypes.bool,
  /** The chip's own `(N)` — active filters EXCLUDING scope (plan §3 P7, README §4). */
  activeCount: PropTypes.number.isRequired,
  /** The footer's "N of M shown" — the fully-filtered pool. */
  filteredCount: PropTypes.number.isRequired,
  /** The footer's "of M" — the scope-only pool, before every other filter. */
  scopeCount: PropTypes.number.isRequired,
  onClearAll: PropTypes.func.isRequired,
  /**
   * Withholds the standalone trigger chip while still mounting the sheet/popover — the phone
   * Layers section provides its own trigger row instead (map-mobile-sheet-plan.md §3 M2 task 6).
   */
  chipHidden: PropTypes.bool,
  /** Forwarded to `BottomSheet`'s own prop of the same name (phone only). */
  restoreFallback: PropTypes.func,
  /** The Plan door's standing narrowing, in words, with the one control that lifts it; null when no door applied one. */
  doorLens: PropTypes.shape({
    text: PropTypes.string.isRequired,
    onClear: PropTypes.func.isRequired,
  }),
};
