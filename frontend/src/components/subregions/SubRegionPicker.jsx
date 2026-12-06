import { useEffect, useId, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { PickerHeader, RegionSection, SubRegionCount } from './SubRegionPickerParts.jsx';
import {
  chipClass, flipRegion, hintTextFor, indexOptions, initialOpenRegions, toggleOutcome,
} from './subRegionPickerModel.js';

export { SubRegionCount };

/**
 * The chosen sub-regions as chips, each with a remove button unless the picker is read-only or the pick is locked.
 *
 * @param {object} props
 * @param {number[]} props.chips chosen ids that exist in the options
 * @param {Map<number, object>} props.byId
 * @param {boolean} props.read
 * @param {Set<number>} props.locked
 * @param {string} props.testIdPrefix
 * @param {(areaId: number) => void} props.onRemove
 */
function ChosenChips({ chips, byId, read, locked, testIdPrefix, onRemove }) {
  return (
    <ul className="flex flex-wrap gap-2 mt-2" aria-label="Chosen sub-regions" data-testid={`${testIdPrefix}-chips`}>
      {chips.length === 0 && (
        <li className="text-xs text-plex-text-muted py-1">None chosen yet</li>
      )}
      {chips.map((id) => {
        const isLocked = locked.has(id);
        return (
          <li key={id} className={chipClass(read || isLocked)} data-testid={`${testIdPrefix}-chip-${id}`}>
            <span>{byId.get(id).name}</span>
            {!read && !isLocked && (
              <button
                type="button"
                className="relative inline-flex items-center justify-center w-6 h-6 pointer-coarse:w-8 pointer-coarse:h-8 max-[639px]:before:absolute max-[639px]:before:-inset-1.5 max-[639px]:before:content-[''] rounded-full text-plex-text-secondary hover:text-plex-text focus-visible:outline-2 focus-visible:outline-plex-gold"
                aria-label={`Remove ${byId.get(id).name}`}
                onClick={() => onRemove(id)}
              >
                <span aria-hidden="true">&times;</span>
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

ChosenChips.propTypes = {
  chips: PropTypes.arrayOf(PropTypes.number).isRequired,
  byId: PropTypes.instanceOf(Map).isRequired,
  read: PropTypes.bool.isRequired,
  locked: PropTypes.instanceOf(Set).isRequired,
  testIdPrefix: PropTypes.string.isRequired,
  onRemove: PropTypes.func.isRequired,
};

/**
 * The shared sub-region picker (sub-regions-plan §5.4 S4; design handoff A1): registration, the sign-in
 * prompt and Settings all render this one component. It holds no rule of its own: what the reader may do
 * comes in as props, decided by the server's state.
 *
 * <p><b>The limit never uses {@code disabled}.</b> An unchosen row at the limit is {@code aria-disabled}
 * so it stays focusable and a keyboard or screen-reader reader can reach it and be told why; activating it
 * changes nothing and shows the reason under the row until the next change.
 *
 * <p>{@code lockedIds} are picks that cannot be removed (plan §4.3: while locked, adding under the limit is
 * still allowed, removing is not). {@code removalsOnly} is the over-limit case: the saved picks exceed a
 * lowered limit, so only removals are allowed. {@code mode="read"} makes every row inert and the chips
 * plain.
 *
 * <p>Focus: toggling a checkbox leaves it where it was (the element is stable); removing a pick from its
 * chip, which unmounts the button the reader pressed, moves focus to that sub-region's row.
 *
 * @param {object} props
 * @param {Array<{regionId: number, regionName: string, subRegions: Array<object>}>} props.options
 *   the GET's options, grouped by region
 * @param {number[]} props.value chosen sub-region (area) ids
 * @param {number} props.limit the most that may be chosen
 * @param {(ids: number[]) => void} [props.onChange] called with the new chosen ids
 * @param {'edit'|'read'} [props.mode]
 * @param {number[]} [props.lockedIds] picks that cannot be removed
 * @param {string} [props.lockedReason] shown under a locked row when the reader tries to remove it
 * @param {boolean} [props.removalsOnly] only removals are allowed
 * @param {string} [props.testIdPrefix]
 * @param {boolean} [props.showCount] draw the count line (default); a sheet pinning it elsewhere says false
 */
export default function SubRegionPicker({
  options, value, limit, onChange = () => {}, mode = 'edit', lockedIds = [], lockedReason = '',
  removalsOnly = false, testIdPrefix = 'sub-region-picker', showCount = true,
}) {
  const baseId = useId();
  const limitId = `${baseId}-limit`;
  const lockedId = `${baseId}-locked`;
  const read = mode === 'read';
  const chosen = new Set(value);
  const locked = new Set(lockedIds);
  const count = value.length;
  const addsBlocked = !read && (removalsOnly || count >= limit);
  const hintText = hintTextFor(removalsOnly, limit);

  // A region starts open when it holds a chosen (or pre-chosen, suggested) sub-region.
  const [open, setOpen] = useState(() => initialOpenRegions(options, chosen));
  // The row whose reason is showing, until the next change.
  const [nudge, setNudge] = useState(null);
  const rowRefs = useRef(new Map());
  const focusAfter = useRef(null);

  useEffect(() => {
    if (focusAfter.current == null) return;
    rowRefs.current.get(focusAfter.current)?.focus();
    focusAfter.current = null;
  });

  const { byId, regionOf } = indexOptions(options);

  function setRowRef(areaId, el) {
    if (el) rowRefs.current.set(areaId, el); else rowRefs.current.delete(areaId);
  }

  function toggle(areaId) {
    const outcome = toggleOutcome(areaId, { read, chosen, locked, lockedReason, addsBlocked, hintText, value });
    setNudge(outcome.nudge);
    if (outcome.next) onChange(outcome.next);
  }

  function removeFromChip(areaId) {
    setNudge(null);
    const regionId = regionOf.get(areaId);
    if (regionId != null) setOpen((prev) => new Set(prev).add(regionId));
    focusAfter.current = areaId;
    onChange(value.filter((id) => id !== areaId));
  }

  const chips = value.filter((id) => byId.has(id));
  const view = { chosen, locked, read, addsBlocked, lockedReason, limitId, lockedId, testIdPrefix };

  return (
    <div className="flex flex-col gap-3" data-testid={testIdPrefix}>
      <PickerHeader
        showCount={showCount}
        count={count}
        limit={limit}
        read={read}
        testIdPrefix={testIdPrefix}
        limitLine={addsBlocked ? { id: limitId, text: hintText } : null}
      >
        <ChosenChips
          chips={chips}
          byId={byId}
          read={read}
          locked={locked}
          testIdPrefix={testIdPrefix}
          onRemove={removeFromChip}
        />
      </PickerHeader>

      {lockedReason && lockedIds.length > 0 && (
        <span id={lockedId} className="sr-only">{lockedReason}</span>
      )}

      {options.map((region) => (
        <RegionSection
          key={region.regionId}
          region={region}
          regionOpen={open.has(region.regionId)}
          panelId={`${baseId}-region-${region.regionId}`}
          view={view}
          nudge={nudge}
          setRowRef={setRowRef}
          onToggle={toggle}
          onToggleRegion={(regionId) => setOpen((prev) => flipRegion(prev, regionId))}
        />
      ))}
    </div>
  );
}

SubRegionPicker.propTypes = {
  options: PropTypes.arrayOf(PropTypes.shape({
    regionId: PropTypes.number.isRequired,
    regionName: PropTypes.string.isRequired,
    subRegions: PropTypes.arrayOf(PropTypes.shape({
      areaId: PropTypes.number.isRequired,
      name: PropTypes.string.isRequired,
      locationCount: PropTypes.number.isRequired,
      exampleLocations: PropTypes.arrayOf(PropTypes.string),
    })).isRequired,
  })).isRequired,
  value: PropTypes.arrayOf(PropTypes.number).isRequired,
  limit: PropTypes.number.isRequired,
  onChange: PropTypes.func,
  mode: PropTypes.oneOf(['edit', 'read']),
  lockedIds: PropTypes.arrayOf(PropTypes.number),
  lockedReason: PropTypes.string,
  removalsOnly: PropTypes.bool,
  testIdPrefix: PropTypes.string,
  showCount: PropTypes.bool,
};
