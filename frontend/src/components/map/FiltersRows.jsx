import VerdictMark from './VerdictMark.jsx';
import { FLOORS, floorLabel } from '../../utils/ratingFace.js';
import PropTypes from 'prop-types';
import GuideLink, { GuideWhy } from '../guide/GuideLink.jsx';
import InfoTip from '../InfoTip.jsx';
import { DRIVE_TIME_TIERS } from '../../utils/driveTimeTiers.js';

/**
 * The Filters panel's rows, identical on every viewport: only the wrapper around them differs, a positioned popover
 * on desktop and tablet, a `BottomSheet` on the phone. Each is drawn from `FiltersPopover`'s own props and holds no
 * state.
 */

/** What the Plan door narrowed the map by, with its one control that lifts exactly what the door applied. */
function DoorLensRow({ text, onClear }) {
  return (
    <div className="wf-filters-row wf-filters-door" data-testid="wf-filters-door-lens">
      <span className="wf-filters-key">From the Plan</span>
      <span data-testid="wf-filters-door-lens-text" className="tabular-nums">{text}</span>
      <button
        type="button"
        data-testid="wf-filters-door-lens-clear"
        className="wf-filters-clear"
        onClick={onClear}
      >
        Clear
      </button>
    </div>
  );
}

DoorLensRow.propTypes = {
  text: PropTypes.string.isRequired,
  onClear: PropTypes.func.isRequired,
};

/**
 * Minimum rating: the three floors a stored value can be (`ratingFace.FLOORS`), in words for a sunrise or sunset to
 * come and for any night, and in stars for a past window. The Admin's two state toggles are its `children`, under the segments.
 */
function RatingRow({
  minStars, onSelectMinStars, words, eventType, ramp, children,
}) {
  return (
    <div className="wf-filters-row">
      <span className="wf-filters-key">Minimum rating</span>
      <div className="wf-seg" role="group" aria-label="Minimum rating">
        {FLOORS.map((floor) => (
          <button
            key={floor}
            type="button"
            data-testid={`star-filter-${floor}`}
            aria-pressed={floor === minStars}
            className={`wf-seg-btn${floor === minStars ? ' on' : ''}`}
            onClick={() => onSelectMinStars(floor)}
          >
            {/* "Any" wears no mark where the floors are words: it asks for none of them. */}
            {words && floor > FLOORS[0] && <VerdictMark rating={floor} color={ramp.hex(floor)} eventType={eventType} />}
            {!words && (
              <i aria-hidden="true" className="wf-filters-dot wf-filters-dot-key" style={{ background: ramp.hex(floor) }} />
            )}
            {floorLabel(floor, words)}
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}

RatingRow.propTypes = {
  minStars: PropTypes.number.isRequired,
  onSelectMinStars: PropTypes.func.isRequired,
  words: PropTypes.bool,
  eventType: PropTypes.string,
  ramp: PropTypes.shape({ hex: PropTypes.func.isRequired }).isRequired,
  children: PropTypes.node,
};

/** The stand-down toggle's tooltip: what it would do, or why it cannot. */
function standDownTitle(hasStandDown, showStandDown) {
  if (!hasStandDown) return 'No stand-down locations in view';
  if (showStandDown) return 'Hide stand-down locations';
  return 'Show stand-down locations';
}

/** The Admin's two state toggles: stand-down locations, and locations with no evaluation. */
function AdminStates({
  showStandDown, onToggleStandDown, hasStandDown, showUnrated, onToggleUnrated, hasUnrated,
}) {
  return (
    <div className="wf-filters-admin-row">
      <span className="wf-filters-admin-tag">Admin</span>
      <button
        type="button"
        onClick={onToggleStandDown}
        disabled={!hasStandDown}
        data-testid="star-filter-standdown"
        title={standDownTitle(hasStandDown, showStandDown)}
        className={`wf-filters-chip-btn${showStandDown ? ' on' : ''}${hasStandDown ? '' : ' disabled'}`}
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
        title={hasUnrated ? 'Toggle locations with no evaluation' : 'No unknown-state locations in view'}
        className={`wf-filters-chip-btn${showUnrated ? ' on' : ''}${hasUnrated ? '' : ' disabled'}`}
      >
        <span
          aria-hidden="true"
          className="wf-filters-dot"
          style={{ width: 8, height: 8, backgroundColor: 'transparent', border: '1px dashed var(--color-ink-3)' }}
        />
        ? unknown
      </button>
    </div>
  );
}

AdminStates.propTypes = {
  showStandDown: PropTypes.bool,
  onToggleStandDown: PropTypes.func,
  hasStandDown: PropTypes.bool,
  showUnrated: PropTypes.bool,
  onToggleUnrated: PropTypes.func,
  hasUnrated: PropTypes.bool,
};

/** Subject chips, with the season's Bluebell chip, which a Lite reader sees locked. */
function SubjectRow({
  subjectChips, activeTypeFilters, onToggleType, seasonalFeatures, role,
}) {
  const locked = role === 'LITE_USER';
  return (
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
            onClick={() => (locked ? undefined : onToggleType('BLUEBELL'))}
            disabled={locked}
            className={`wf-filters-chip-btn${activeTypeFilters.has('BLUEBELL') ? ' on' : ''}${locked ? ' disabled' : ''}`}
            title={locked ? 'Bluebell filter is part of Pro' : undefined}
          >
            🌸 Bluebell
          </button>
        )}
        {seasonalFeatures.includes('BLUEBELL') && locked && (
          <GuideWhy section="mapFilters" testId="guide-why-bluebell" />
        )}
      </div>
    </div>
  );
}

SubjectRow.propTypes = {
  subjectChips: PropTypes.arrayOf(PropTypes.array).isRequired,
  activeTypeFilters: PropTypes.instanceOf(Set).isRequired,
  onToggleType: PropTypes.func.isRequired,
  seasonalFeatures: PropTypes.arrayOf(PropTypes.string),
  role: PropTypes.string,
};

/** The drive-time segment as this reader gets it: locked, unmeasured, or plain. */
function DriveControl({ locked, unmeasured, children }) {
  // Wrapped only when locked (the tide segment's wrapper), so the Pro DOM is unchanged.
  if (locked) {
    return (
      <div className="wf-filters-drive-lock">
        <div className="wf-lens-controls">
          {children}
          <span data-testid="drive-time-filter-upsell" className="wf-lens-pro">Pro</span>
        </div>
        {/* On its own line under the segments, so the four buttons keep their single row. */}
        <GuideWhy section="mapFilters" testId="guide-why-drive" />
      </div>
    );
  }
  // The reader has no measured drive time, so no tier can act (reach-scoped-card-plan R3): the buttons are
  // disabled and say why, rather than showing a tier pressed that filters nothing.
  if (unmeasured) {
    return (
      <div className="wf-filters-drive-lock">
        {children}
        <span className="wf-filters-hint" data-testid="drive-time-filter-unmeasured">
          No drive times yet: set your home in Settings
        </span>
      </div>
    );
  }
  return children;
}

DriveControl.propTypes = {
  locked: PropTypes.bool.isRequired,
  unmeasured: PropTypes.bool.isRequired,
  children: PropTypes.node.isRequired,
};

/** Drive time — the mock's three named tiers, segmented (plan §3 P7). */
function DriveTimeRow({
  driveTimeFilter, onSelectDriveTime, driveLocked = false, driveUnmeasured = false,
}) {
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
  return (
    <div className="wf-filters-row">
      <span className="wf-filters-key">Drive time</span>
      <DriveControl locked={driveLocked} unmeasured={driveUnmeasured}>{seg}</DriveControl>
    </div>
  );
}

DriveTimeRow.propTypes = {
  driveTimeFilter: PropTypes.number.isRequired,
  onSelectDriveTime: PropTypes.func.isRequired,
  driveLocked: PropTypes.bool,
  driveUnmeasured: PropTypes.bool,
};

/** Sky — the dark-sky-only toggle and what it means. */
function SkyRow({
  darkSkyFilter, onToggleDarkSky, darkSkyThreshold, role,
}) {
  return (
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
  );
}

SkyRow.propTypes = {
  darkSkyFilter: PropTypes.bool.isRequired,
  onToggleDarkSky: PropTypes.func.isRequired,
  darkSkyThreshold: PropTypes.number,
  role: PropTypes.string,
};

/** One of a scope row's two buttons, pressed when it names the area in force. */
function ScopeButton({
  testId, pressed, onClick, children,
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={pressed}
      className={`wf-seg-btn${pressed ? ' on' : ''}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

ScopeButton.propTypes = {
  testId: PropTypes.string.isRequired,
  pressed: PropTypes.bool.isRequired,
  onClick: PropTypes.func.isRequired,
  children: PropTypes.node.isRequired,
};

/** A "Scope" row around its two buttons. */
function ScopeRow({ testId = undefined, children }) {
  return (
    <div className="wf-filters-row" data-testid={testId}>
      <span className="wf-filters-key">Scope</span>
      <div className="wf-seg" role="group" aria-label="Map area">
        {children}
      </div>
    </div>
  );
}

ScopeRow.propTypes = {
  testId: PropTypes.string,
  children: PropTypes.node.isRequired,
};

/**
 * Sub-regions S5a-2: for a body the server shaped by the reader's picks, with allowed places to frame, a second
 * scope row. A reader with a home (or an away origin) keeps the My area / Everywhere row below as it always was.
 * CAMERA ONLY: this one fits the allowed places or the roster, touches neither `heatArea` nor any count, and is
 * pressed only after the reader presses it (`view` null: neither).
 */
function PicksScopeRow({ picksScope }) {
  return (
    <ScopeRow testId="wf-filters-picks-scope">
      <ScopeButton testId="wf-filters-scope-picks" pressed={picksScope.view === 'picks'} onClick={() => picksScope.onSelect('picks')}>
        Your sub-regions
      </ScopeButton>
      <ScopeButton testId="wf-filters-scope-everywhere" pressed={picksScope.view === 'all'} onClick={() => picksScope.onSelect('all')}>
        Everywhere
      </ScopeButton>
    </ScopeRow>
  );
}

PicksScopeRow.propTypes = {
  picksScope: PropTypes.shape({
    view: PropTypes.oneOf(['picks', 'all']),
    onSelect: PropTypes.func.isRequired,
  }).isRequired,
};

/** The reader's own area, or Everywhere. */
function HomeScopeRow({ heatArea, onSelectScope, areaLabel }) {
  return (
    <ScopeRow>
      <ScopeButton testId="wf-filters-scope-home" pressed={heatArea} onClick={() => onSelectScope(true)}>
        <span aria-hidden="true">◎ </span>
        {areaLabel || 'My area'}
      </ScopeButton>
      <ScopeButton testId="wf-filters-scope-all" pressed={!heatArea} onClick={() => onSelectScope(false)}>
        Everywhere
      </ScopeButton>
    </ScopeRow>
  );
}

HomeScopeRow.propTypes = {
  heatArea: PropTypes.bool,
  onSelectScope: PropTypes.func,
  areaLabel: PropTypes.string,
};

/** The footer: "N of M shown", Clear all while anything is active, and the guide door. */
function FiltersFoot({
  filteredCount, scopeCount, showClear, onClearAll,
}) {
  return (
    <div className="wf-filters-foot">
      <span><b>{filteredCount}</b> of {scopeCount} shown</span>
      {showClear && (
        <button
          type="button"
          data-testid="clear-all-filters"
          className="wf-filters-clear"
          onClick={onClearAll}
        >
          Clear all
        </button>
      )}
      <GuideLink section="mapFilters" label="How the map filters work" />
    </div>
  );
}

FiltersFoot.propTypes = {
  filteredCount: PropTypes.number.isRequired,
  scopeCount: PropTypes.number.isRequired,
  showClear: PropTypes.bool.isRequired,
  onClearAll: PropTypes.func.isRequired,
};

/**
 * Every row in order. `rows` is `FiltersPopover`'s own filter props, passed on whole.
 *
 * @param {object} props
 * @param {?{text: string}} props.doorLens the Plan door's narrowing, or null
 * @param {function} props.onClearDoorLens the door row's Clear
 * @param {boolean} props.showClear whether "Clear all" is drawn
 * @param {function} props.onClearAll the footer's "Clear all"
 */
export default function FiltersRows({
  doorLens = null, onClearDoorLens, showClear, onClearAll, ...rows
}) {
  // Subject and Sky are hidden in Aurora/Astro modes, matching the old drawer's own gate: those modes already
  // narrow to a dark-sky-relevant roster by construction.
  const daylight = !rows.isAuroraMode && !rows.isAstroMode;
  return (
    <>
      {/* Door-sourced only. */}
      {doorLens && <DoorLensRow text={doorLens.text} onClear={onClearDoorLens} />}
      <RatingRow minStars={rows.minStars} onSelectMinStars={rows.onSelectMinStars} words={rows.words} eventType={rows.eventType} ramp={rows.ramp}>
        {rows.showAdminRow && (
          <AdminStates
            showStandDown={rows.showStandDown}
            onToggleStandDown={rows.onToggleStandDown}
            hasStandDown={rows.hasStandDown}
            showUnrated={rows.showUnrated}
            onToggleUnrated={rows.onToggleUnrated}
            hasUnrated={rows.hasUnrated}
          />
        )}
      </RatingRow>
      {daylight && (
        <SubjectRow
          subjectChips={rows.subjectChips}
          activeTypeFilters={rows.activeTypeFilters}
          onToggleType={rows.onToggleType}
          seasonalFeatures={rows.seasonalFeatures}
          role={rows.role}
        />
      )}
      <DriveTimeRow
        driveTimeFilter={rows.driveTimeFilter}
        onSelectDriveTime={rows.onSelectDriveTime}
        driveLocked={rows.driveLocked}
        driveUnmeasured={rows.driveUnmeasured}
      />
      {daylight && (
        <SkyRow
          darkSkyFilter={rows.darkSkyFilter}
          onToggleDarkSky={rows.onToggleDarkSky}
          darkSkyThreshold={rows.darkSkyThreshold}
          role={rows.role}
        />
      )}
      {/* Scope — absent entirely without a home (heat.hasHome), matching the old toolbar's own rule
          (field-geography-glyphs-plan.md's coherence rule, NOT map-tab-v2-plan.md's D-6, which is the unrelated
          maxZoom-16 decision): with no postcode "My area" and "Everywhere" frame the same box over the same spots,
          and a control whose every press does nothing is banned outright. */}
      {rows.picksScope && <PicksScopeRow picksScope={rows.picksScope} />}
      {rows.hasHome && (
        <HomeScopeRow heatArea={rows.heatArea} onSelectScope={rows.onSelectScope} areaLabel={rows.areaLabel} />
      )}
      <FiltersFoot
        filteredCount={rows.filteredCount}
        scopeCount={rows.scopeCount}
        showClear={showClear}
        onClearAll={onClearAll}
      />
    </>
  );
}

FiltersRows.propTypes = {
  doorLens: PropTypes.shape({ text: PropTypes.string.isRequired }),
  onClearDoorLens: PropTypes.func.isRequired,
  isAuroraMode: PropTypes.bool,
  isAstroMode: PropTypes.bool,
  showAdminRow: PropTypes.bool,
  hasHome: PropTypes.bool,
  picksScope: PicksScopeRow.propTypes.picksScope,
  ...RatingRow.propTypes, // carries `ramp`
  ...AdminStates.propTypes,
  ...SubjectRow.propTypes,
  ...DriveTimeRow.propTypes,
  ...SkyRow.propTypes,
  ...HomeScopeRow.propTypes,
  ...FiltersFoot.propTypes,
};
