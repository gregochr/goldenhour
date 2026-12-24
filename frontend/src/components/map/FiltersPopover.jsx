import { useCallback, useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { foreignModalOverPaneOf } from '../../utils/mapForeignModal.js';
import { useOutsideDismiss } from '../../hooks/useOutsideDismiss.js';
import { rampFor } from '../../utils/scoreRamp.js';
import { useTheme } from '../../hooks/useTheme.js';
import GuideLink, { GuideWhy } from '../guide/GuideLink.jsx';
import InfoTip from '../InfoTip.jsx';
import BottomSheet from '../BottomSheet.jsx';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { useFitToFrame } from '../../hooks/useFitToFrame.js';
import Caret from '../shared/Caret.jsx';

/** What can take focus in the panel; a disabled control cannot. */
const FIRST_CONTROL = 'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])';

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
 * component holds no filter state of its own. It owns exactly two things — its own open/close
 * plumbing (click-outside, `Escape`) and the row markup.
 *
 * <h2>Phone: the same rows, in a {@code BottomSheet} (map-tab-v2-plan.md §3 P12)</h2>
 *
 * <p>README "Responsive" table: the 318px popover becomes a bottom sheet under the app's own
 * {@code useIsMobile} breakpoint (≤639px — reconciled from the design bundle's 390px iPhone
 * viewport, per the plan's own note that {@code useIsMobile} is the breakpoint to carry, not the
 * bundle's literal figure). The row markup below is shared byte-for-byte between the two shapes —
 * only the OUTER wrapper changes — so a filter row can never drift between viewports. `modal={false}`
 * on the sheet: this is `FiltersPopover`'s own disclosure widget, exactly like the desktop popover
 * beside it (no `aria-modal` there either, and `useDialogFocus` never traps focus either way), not
 * a modal dialog that happens to render at the bottom of the screen. The outside-click listener
 * below is desktop-only — `BottomSheet` already dismisses on its own backdrop, and `rootRef` does
 * not contain the sheet's body once it is portalled to `document.body`, so leaving that listener
 * live on a phone would close the sheet on the FIRST tap inside it.
 */
export default function FiltersPopover({
  open, onOpenChange,
  minStars, onSelectMinStars,
  activeTypeFilters, onToggleType, subjectChips, seasonalFeatures, role,
  driveTimeFilter, onSelectDriveTime, driveLocked = false, driveUnmeasured = false,
  darkSkyFilter, onToggleDarkSky, darkSkyThreshold,
  hasHome, heatArea, onSelectScope, areaLabel,
  isAuroraMode, isAstroMode,
  showAdminRow, showStandDown, onToggleStandDown, hasStandDown,
  showUnrated, onToggleUnrated, hasUnrated,
  activeCount, filteredCount, scopeCount, onClearAll,
  chipHidden = false, restoreFallback = null, picksScope = null, doorLens = null,
}) {
  // The theme's ramp (F4a): a theme change re-renders this and re-colours the swatch.
  const ramp = rampFor(useTheme());
  const rootRef = useRef(null);
  const panelRef = useRef(null);
  const chipRef = useRef(null);
  const isMobile = useIsMobile();

  // Both Clears unmount the control that was pressed: hand focus to the panel's first control, or to the chip when
  // the panel is gone, never to <body> and never away from the open panel.
  const focusFirstControl = useCallback(() => {
    const first = panelRef.current?.querySelector(FIRST_CONTROL);
    (first ?? chipRef.current)?.focus({ preventScroll: true });
  }, []);

  const doorClearedRef = useRef(false);
  const hasDoorLens = Boolean(doorLens);
  useEffect(() => {
    if (hasDoorLens || !doorClearedRef.current) return;
    doorClearedRef.current = false;
    focusFirstControl();
  }, [hasDoorLens, focusFirstControl]);

  // "Clear all" goes once nothing is active. Only a focus actually lost is moved: were the button to stay (something
  // still active), a later toggle turning it off must keep the focus the reader has by then.
  const allClearedRef = useRef(false);
  const showClear = activeCount > 0;
  useEffect(() => {
    if (showClear || !allClearedRef.current) return;
    allClearedRef.current = false;
    if (document.activeElement === document.body) focusFirstControl();
  }, [showClear, focusFirstControl]);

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

  // The rows themselves — identical on every viewport (class doc's phone section). Only the
  // wrapper around this fragment differs: a positioned popover `<div>` on desktop/tablet, a
  // `BottomSheet` on the phone.
  const panelBody = (
    <>
      {/* What the Plan door narrowed the map by (Fell F5f: the old lens note's words, now listed here, with its one
          control that lifts exactly what the door applied). Door-sourced only. */}
      {doorLens && (
        <div className="wf-filters-row wf-filters-door" data-testid="wf-filters-door-lens">
          <span className="wf-filters-key">From the Plan</span>
          <span data-testid="wf-filters-door-lens-text" className="tabular-nums">{doorLens.text}</span>
          <button
            type="button"
            data-testid="wf-filters-door-lens-clear"
            className="wf-filters-clear"
            onClick={() => { doorClearedRef.current = true; doorLens.onClear(); }}
          >
            Clear
          </button>
        </div>
      )}
      {/* ── Minimum rating — a true "this and above" threshold, not the mock's Any/2+/3+/4+/5
          segment (plan §3 P7: "keep the persisted mapFilterMinStars default"). ── */}
      <div className="wf-filters-row">
        <span className="wf-filters-key">Minimum rating</span>
        <div className="wf-seg" role="group" aria-label="Minimum rating">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={`star-${star}`}
              type="button"
              data-testid={`star-filter-${star}`}
              aria-pressed={star >= minStars}
              title={`Show ${star}★ and above`}
              className={`wf-seg-btn${star >= minStars ? ' on' : ''}`}
              onClick={() => onSelectMinStars(star)}
            >
              <span aria-hidden="true" className="wf-filters-dot" style={{ width: 8, height: 8, backgroundColor: ramp.hex(star) }} />
              {star}&#9733;{star < 5 ? '+' : ''}
            </button>
          ))}
        </div>
        {showAdminRow && (
          <div className="wf-filters-admin-row">
            <span className="wf-filters-admin-tag">Admin</span>
            <button
              type="button"
              onClick={onToggleStandDown}
              disabled={!hasStandDown}
              data-testid="star-filter-standdown"
              title={!hasStandDown
                ? 'No stand-down locations in view'
                : showStandDown ? 'Hide stand-down locations' : 'Show stand-down locations'}
              className={`wf-filters-chip-btn${showStandDown ? ' on' : ''}${!hasStandDown ? ' disabled' : ''}`}
            >
              {/* The same hatch swatch the Legend panel keys stand-down with: the map paints stand-down as
                  that hatch, and no longer as a per-location colour. */}
              <span aria-hidden="true" className="wf-legend-swatch wf-legend-swatch-standdown" />
              &mdash; stand-down
            </button>
            <button
              type="button"
              onClick={onToggleUnrated}
              disabled={!hasUnrated}
              data-testid="star-filter-unrated"
              title={!hasUnrated ? 'No unknown-state locations in view' : 'Toggle locations with no evaluation'}
              className={`wf-filters-chip-btn${showUnrated ? ' on' : ''}${!hasUnrated ? ' disabled' : ''}`}
            >
              <span
                aria-hidden="true"
                className="wf-filters-dot"
                style={{ width: 8, height: 8, backgroundColor: 'transparent', border: '1px dashed var(--color-ink-3)' }}
              />
              ? unknown
            </button>
          </div>
        )}
      </div>

      {/* ── Subject — hidden in Aurora/Astro modes, matching the old drawer's own gate. ── */}
      {!isAuroraMode && !isAstroMode && (
        <div className="wf-filters-row">
          <span className="wf-filters-key">Subject</span>
          <div className="wf-filters-chips">
            {subjectChips.map(([type, { label, emoji }]) => (
              <button
                key={type}
                type="button"
                data-testid={`location-type-filter-${type}`}
                onClick={() => onToggleType(type)}
                className={`wf-filters-chip-btn${activeTypeFilters.has(type) ? ' on' : ''}`}
              >
                <span aria-hidden="true">{emoji}</span> {label}
              </button>
            ))}
            {seasonalFeatures.includes('BLUEBELL') && (
              <button
                key="BLUEBELL"
                type="button"
                data-testid="location-type-filter-BLUEBELL"
                onClick={() => (role !== 'LITE_USER' ? onToggleType('BLUEBELL') : undefined)}
                disabled={role === 'LITE_USER'}
                className={`wf-filters-chip-btn${activeTypeFilters.has('BLUEBELL') ? ' on' : ''}${role === 'LITE_USER' ? ' disabled' : ''}`}
                title={role === 'LITE_USER' ? 'Bluebell filter is part of Pro' : undefined}
              >
                🌸 Bluebell
              </button>
            )}
            {seasonalFeatures.includes('BLUEBELL') && role === 'LITE_USER' && (
              <GuideWhy section="mapFilters" testId="guide-why-bluebell" />
            )}
          </div>
        </div>
      )}

      {/* ── Drive time — the mock's three named tiers, segmented (plan §3 P7). ── */}
      <div className="wf-filters-row">
        <span className="wf-filters-key">Drive time</span>
        {(() => {
          const seg = (
            <div
              className={`wf-seg${driveLocked ? ' wf-lens-locked' : ''}`}
              role="group"
              aria-label="Maximum drive time"
              data-testid="drive-time-filter-group"
            >
              {DRIVE_TIME_TIERS.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  // A real `disabled` as well as the wrapper's `pointer-events: none`: that does not stop a keyboard.
                  disabled={driveLocked || driveUnmeasured}
                  data-testid={`drive-time-filter-${value}`}
                  aria-pressed={driveTimeFilter === value}
                  className={`wf-seg-btn${driveTimeFilter === value ? ' on' : ''}`}
                  onClick={() => onSelectDriveTime(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          );
          // Wrapped only when locked (the tide segment's wrapper), so the Pro DOM is unchanged.
          return driveLocked ? (
            <div className="wf-filters-drive-lock">
              <div className="wf-lens-controls">
                {seg}
                <span data-testid="drive-time-filter-upsell" className="wf-lens-pro">Pro</span>
              </div>
              {/* On its own line under the segments, so the four buttons keep their single row. */}
              <GuideWhy section="mapFilters" testId="guide-why-drive" />
            </div>
          ) : (driveUnmeasured ? (
            // The reader has no measured drive time, so no tier can act (reach-scoped-card-plan R3): the buttons are
            // disabled and say why, rather than showing a tier pressed that filters nothing.
            <div className="wf-filters-drive-lock">
              {seg}
              <span className="wf-filters-hint" data-testid="drive-time-filter-unmeasured">
                No drive times yet: set your home in Settings
              </span>
            </div>
          ) : seg);
        })()}
      </div>

      {/* ── Sky — dark-sky-only toggle, hidden in Aurora/Astro (the old drawer's own gate:
          those modes already narrow to a dark-sky-relevant roster by construction). ── */}
      {!isAuroraMode && !isAstroMode && (
        <div className="wf-filters-row">
          <span className="wf-filters-key">Sky</span>
          <div className="wf-filters-chips">
            <button
              type="button"
              onClick={onToggleDarkSky}
              data-testid="dark-sky-filter-toggle"
              title={`Show only locations with a light pollution rating of ${darkSkyThreshold} or lower — suitable for aurora, astrophotography, and stargazing.`}
              className={`wf-filters-chip-btn wf-filters-chip-btn--dark${darkSkyFilter ? ' on' : ''}`}
            >
              🔭 Dark sky only
            </button>
            <InfoTip text={`Shows locations with a light pollution rating of ${darkSkyThreshold} or lower — suitable for aurora, astrophotography, and stargazing.${role === 'ADMIN' ? '\n\nRun 🌌 Refresh Light Pollution in Location Management to populate ratings.' : ''}`} />
          </div>
        </div>
      )}

      {/* ── Scope — absent entirely without a home (heat.hasHome), matching the old toolbar's
          own rule (field-geography-glyphs-plan.md's coherence rule, NOT map-tab-v2-plan.md's
          D-6, which is the unrelated maxZoom-16 decision): with no postcode "My area" and
          "Everywhere" frame the same box over the same spots, and a control whose every
          press does nothing is banned outright. ── */}
      {/* Sub-regions S5a-2: for a body the server shaped by the reader's picks, with allowed places to frame, a
          second scope row. A reader with a home (or an away origin) keeps the My area / Everywhere row below as
          it always was. CAMERA ONLY: this one fits the allowed places or the roster, touches neither `heatArea`
          nor any count, and is pressed only after the reader presses it (`view` null: neither). */}
      {picksScope && (
        <div className="wf-filters-row" data-testid="wf-filters-picks-scope">
          <span className="wf-filters-key">Scope</span>
          <div className="wf-seg" role="group" aria-label="Map area">
            <button
              type="button"
              data-testid="wf-filters-scope-picks"
              aria-pressed={picksScope.view === 'picks'}
              className={`wf-seg-btn${picksScope.view === 'picks' ? ' on' : ''}`}
              onClick={() => picksScope.onSelect('picks')}
            >
              Your sub-regions
            </button>
            <button
              type="button"
              data-testid="wf-filters-scope-everywhere"
              aria-pressed={picksScope.view === 'all'}
              className={`wf-seg-btn${picksScope.view === 'all' ? ' on' : ''}`}
              onClick={() => picksScope.onSelect('all')}
            >
              Everywhere
            </button>
          </div>
        </div>
      )}
      {hasHome && (
        <div className="wf-filters-row">
          <span className="wf-filters-key">Scope</span>
          <div className="wf-seg" role="group" aria-label="Map area">
            <button
              type="button"
              data-testid="wf-filters-scope-home"
              aria-pressed={heatArea}
              className={`wf-seg-btn${heatArea ? ' on' : ''}`}
              onClick={() => onSelectScope(true)}
            >
              <span aria-hidden="true">◎ </span>
              {areaLabel || 'My area'}
            </button>
            <button
              type="button"
              data-testid="wf-filters-scope-all"
              aria-pressed={!heatArea}
              className={`wf-seg-btn${heatArea ? '' : ' on'}`}
              onClick={() => onSelectScope(false)}
            >
              Everywhere
            </button>
          </div>
        </div>
      )}

      <div className="wf-filters-foot">
        <span><b>{filteredCount}</b> of {scopeCount} shown</span>
        {showClear && (
          <button
            type="button"
            data-testid="clear-all-filters"
            className="wf-filters-clear"
            onClick={() => { allClearedRef.current = true; onClearAll(); }}
          >
            Clear all
          </button>
        )}
        <GuideLink section="mapFilters" label="How the map filters work" />
      </div>
    </>
  );

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={rootRef} data-testid="wf-filters" className="wf-filters" onKeyDown={onKeyDown}>
      {/* ⚠️ Withheld, not merely hidden, on the phone Layers section's host mount
          (map-mobile-sheet-plan.md §3 M2 task 6) — see `RegionsJump`'s identical note. */}
      {!chipHidden && (
        <button
          ref={chipRef}
          type="button"
          data-testid="wf-filters-chip"
          className={`wf-filters-chip${activeCount > 0 ? ' active' : ''}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls="wf-filters-panel"
          onClick={() => onOpenChange(!open)}
        >
          Filters
          {activeCount > 0 && (
            <>
              {' '}
              {/* The name is the content, "Filters N", which is what is drawn (WCAG 2.5.3). */}
              <span className="wf-filters-badge" data-testid="wf-filters-badge">{activeCount}</span>
            </>
          )}
          <Caret />
        </button>
      )}

      {isMobile ? (
        <BottomSheet
          open={open}
          onClose={() => onOpenChange(false)}
          label="Map filters"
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

/**
 * The design's three named drive-time tiers (README §4) — 45 min / 1h 30 / 2h 30 — replacing the
 * old drawer's six-option `<select>`. Distinct from `RING_TIERS`' 25/50-mile pair (field-geography
 * §5.2, `field-geography-glyphs-plan.md`): rings are a distance drawn on the field, this is a
 * minutes-based pool filter, and the two answer different questions even where their numbers are
 * close.
 */
export const DRIVE_TIME_TIERS = [
  [0, 'Any'],
  [45, '45 min'],
  [90, '1h 30'],
  [150, '2h 30'],
];

FiltersPopover.propTypes = {
  open: PropTypes.bool.isRequired,
  onOpenChange: PropTypes.func.isRequired,
  minStars: PropTypes.number.isRequired,
  onSelectMinStars: PropTypes.func.isRequired,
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
