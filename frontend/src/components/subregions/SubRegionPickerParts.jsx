import PropTypes from 'prop-types';
import Chevron from '../shared/Chevron.jsx';
import {
  boxClass, describedByFor, isRowBlocked, labelClass, nameClass, rowMeta,
} from './subRegionPickerModel.js';

/**
 * The count line ("2 of 3 chosen", or "2 chosen" read-only) in a polite live region. The picker draws it
 * itself; a bottom sheet that pins it in its header draws it there and passes {@code showCount={false}}.
 *
 * @param {object} props
 * @param {number} props.count
 * @param {number} props.limit
 * @param {boolean} [props.read]
 * @param {string} [props.testId]
 */
export function SubRegionCount({ count, limit, read = false, testId = 'sub-region-picker-count' }) {
  return (
    <p className="tabular-nums text-xs text-plex-text" aria-live="polite" data-testid={testId}>
      {read ? `${count} chosen` : `${count} of ${limit} chosen`}
    </p>
  );
}

SubRegionCount.propTypes = {
  count: PropTypes.number.isRequired,
  limit: PropTypes.number.isRequired,
  read: PropTypes.bool,
  testId: PropTypes.string,
};

/**
 * The picker's top block: the count line (unless a sheet pins it elsewhere), the chosen chips and, when adds
 * are blocked, the limit line the unchosen rows point at.
 *
 * @param {object} props
 * @param {boolean} props.showCount
 * @param {number} props.count
 * @param {number} props.limit
 * @param {boolean} props.read
 * @param {string} props.testIdPrefix
 * @param {{id: string, text: string}|null} props.limitLine null when adds are not blocked
 * @param {import('react').ReactNode} props.children the chosen chips
 */
export function PickerHeader({
  showCount, count, limit, read, testIdPrefix, limitLine, children,
}) {
  return (
    <div>
      {showCount && (
        <SubRegionCount count={count} limit={limit} read={read} testId={`${testIdPrefix}-count`} />
      )}
      {children}
      {limitLine && (
        <p
          id={limitLine.id}
          className="text-xs text-plex-text-secondary mt-2"
          data-testid={`${testIdPrefix}-limit-line`}
        >
          {limitLine.text}
        </p>
      )}
    </div>
  );
}

PickerHeader.propTypes = {
  showCount: PropTypes.bool.isRequired,
  count: PropTypes.number.isRequired,
  limit: PropTypes.number.isRequired,
  read: PropTypes.bool.isRequired,
  testIdPrefix: PropTypes.string.isRequired,
  limitLine: PropTypes.shape({ id: PropTypes.string, text: PropTypes.string }),
  children: PropTypes.node.isRequired,
};

/**
 * One region's disclosure button: its name, how many are chosen (or how many sub-regions it holds), a chevron.
 *
 * @param {object} props
 * @param {{regionId: number, regionName: string, subRegions: Array<object>}} props.region
 * @param {boolean} props.regionOpen
 * @param {string} props.panelId
 * @param {number} props.k how many of the region's sub-regions are chosen
 * @param {() => void} props.onToggle
 */
export function RegionHeader({ region, regionOpen, panelId, k, onToggle }) {
  return (
    <button
      type="button"
      className="flex w-full min-h-12 items-center justify-between gap-3 px-3 bg-plex-surface-light text-left text-sm font-medium text-plex-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-plex-gold"
      aria-expanded={regionOpen}
      aria-controls={panelId}
      onClick={onToggle}
    >
      <span className="min-w-0">{region.regionName}</span>
      <span className="flex shrink-0 items-center gap-2 whitespace-nowrap tabular-nums text-xs">
        {k > 0 ? (
          <span className="text-verdict-marginal">{k} chosen</span>
        ) : (
          <span className="text-plex-text-muted">{region.subRegions.length} sub-regions</span>
        )}
        <Chevron open={regionOpen} className="text-plex-text-secondary" />
      </span>
    </button>
  );
}

RegionHeader.propTypes = {
  region: PropTypes.shape({
    regionName: PropTypes.string.isRequired,
    subRegions: PropTypes.arrayOf(PropTypes.object).isRequired,
  }).isRequired,
  regionOpen: PropTypes.bool.isRequired,
  panelId: PropTypes.string.isRequired,
  k: PropTypes.number.isRequired,
  onToggle: PropTypes.func.isRequired,
};

/** The tick drawn inside a chosen row's box. */
function Tick() {
  return (
    <svg
      width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"
    >
      <path d="m5 12 5 5L20 7" />
    </svg>
  );
}

/**
 * One sub-region row: the (sr-only) checkbox, its drawn box, name and meta line, and the nudge under it.
 *
 * @param {object} props
 * @param {{areaId: number, name: string}} props.option
 * @param {object} props.view the picker's shared row state (chosen, locked, read, addsBlocked, ids, prefix)
 * @param {{areaId: number, text: string}|null} props.nudge
 * @param {(areaId: number, el: Element|null) => void} props.setRowRef
 * @param {(areaId: number) => void} props.onToggle
 */
export function SubRegionRow({ option, view, nudge, setRowRef, onToggle }) {
  const { chosen, locked, read, addsBlocked, lockedReason, limitId, lockedId, testIdPrefix } = view;
  const isChosen = chosen.has(option.areaId);
  const isLocked = isChosen && locked.has(option.areaId);
  const blocked = isRowBlocked({ read, isLocked, isChosen, addsBlocked });
  const describedBy = describedByFor({ read, isLocked, isChosen, addsBlocked, lockedReason, limitId, lockedId });
  return (
    <li className="border-t border-plex-border">
      <label className={labelClass(blocked)}>
        <input
          ref={(el) => setRowRef(option.areaId, el)}
          type="checkbox"
          className="peer sr-only"
          checked={isChosen}
          aria-disabled={blocked ? 'true' : undefined}
          aria-describedby={describedBy}
          onChange={() => onToggle(option.areaId)}
          data-testid={`${testIdPrefix}-row-${option.areaId}`}
        />
        <span aria-hidden="true" className={boxClass({ isChosen, read, isLocked, blocked })}>
          {isChosen && <Tick />}
        </span>
        <span className="flex flex-col min-w-0">
          <span className={nameClass(isChosen, blocked)}>
            {option.name}
          </span>
          <span className="text-xs text-plex-text-secondary">{rowMeta(option)}</span>
        </span>
      </label>
      {nudge?.areaId === option.areaId && (
        <p
          role="status"
          className="px-3 pb-2 pl-[42px] text-xs text-verdict-marginal"
          data-testid={`${testIdPrefix}-nudge`}
        >
          {nudge.text}
        </p>
      )}
    </li>
  );
}

SubRegionRow.propTypes = {
  option: PropTypes.shape({
    areaId: PropTypes.number.isRequired,
    name: PropTypes.string.isRequired,
  }).isRequired,
  view: PropTypes.shape({
    chosen: PropTypes.instanceOf(Set).isRequired,
    locked: PropTypes.instanceOf(Set).isRequired,
    read: PropTypes.bool.isRequired,
    addsBlocked: PropTypes.bool.isRequired,
    lockedReason: PropTypes.string,
    limitId: PropTypes.string.isRequired,
    lockedId: PropTypes.string.isRequired,
    testIdPrefix: PropTypes.string.isRequired,
  }).isRequired,
  nudge: PropTypes.shape({ areaId: PropTypes.number, text: PropTypes.string }),
  setRowRef: PropTypes.func.isRequired,
  onToggle: PropTypes.func.isRequired,
};

/**
 * One region: its disclosure header and, when open, its rows.
 *
 * @param {object} props
 * @param {{regionId: number, regionName: string, subRegions: Array<object>}} props.region
 * @param {boolean} props.regionOpen
 * @param {string} props.panelId
 * @param {object} props.view the picker's shared row state
 * @param {{areaId: number, text: string}|null} props.nudge
 * @param {(areaId: number, el: Element|null) => void} props.setRowRef
 * @param {(areaId: number) => void} props.onToggle toggles a row
 * @param {(regionId: number) => void} props.onToggleRegion
 */
export function RegionSection({ region, regionOpen, panelId, view, nudge, setRowRef, onToggle, onToggleRegion }) {
  const k = region.subRegions.filter((s) => view.chosen.has(s.areaId)).length;
  return (
    <div
      className="rounded-lg border border-plex-border overflow-hidden"
      data-testid={`${view.testIdPrefix}-region-${region.regionId}`}
    >
      <RegionHeader
        region={region}
        regionOpen={regionOpen}
        panelId={panelId}
        k={k}
        onToggle={() => onToggleRegion(region.regionId)}
      />
      {regionOpen && (
        <ul id={panelId}>
          {region.subRegions.map((option) => (
            <SubRegionRow
              key={option.areaId}
              option={option}
              view={view}
              nudge={nudge}
              setRowRef={setRowRef}
              onToggle={onToggle}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

RegionSection.propTypes = {
  region: PropTypes.shape({
    regionId: PropTypes.number.isRequired,
    regionName: PropTypes.string.isRequired,
    subRegions: PropTypes.arrayOf(PropTypes.object).isRequired,
  }).isRequired,
  regionOpen: PropTypes.bool.isRequired,
  panelId: PropTypes.string.isRequired,
  view: PropTypes.shape({
    chosen: PropTypes.instanceOf(Set).isRequired,
    testIdPrefix: PropTypes.string.isRequired,
  }).isRequired,
  nudge: PropTypes.shape({ areaId: PropTypes.number, text: PropTypes.string }),
  setRowRef: PropTypes.func.isRequired,
  onToggle: PropTypes.func.isRequired,
  onToggleRegion: PropTypes.func.isRequired,
};
