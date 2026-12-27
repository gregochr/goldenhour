import React, { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useFavourites } from '../context/FavouritesContext.jsx';
import {
  WHERE_VISIBLE_REGIONS, areaNames, includesParts, includesSegments, regionRows,
} from '../utils/warningWhere.js';

const META = 'tabular-nums text-meta leading-snug text-ink-2';

/** How many places a warning names, or none when it names no list. */
const listLength = (ids) => (Array.isArray(ids) ? ids.length : 0);

/** {@code place} or {@code places}. */
const placeWord = (count) => (count === 1 ? 'place' : 'places');

/**
 * The region list: its rows (doors when there is a {@code door}), the "outside" line for none, and "+N more regions".
 * Which rows are revealed, the ref the first revealed one takes and the reveal itself are the section's, handed down.
 */
function WhereRegions({
  rows, showAll, door, firstRevealedRef, onShowAll,
}) {
  const shown = rows && !showAll ? rows.slice(0, WHERE_VISIBLE_REGIONS) : rows;
  const extra = rows ? rows.length - shown.length : 0;
  return (
    <>
      {rows?.length > 0 && (
        <ul
          data-testid="window-warning-regions"
          className="flex flex-col divide-y divide-line rounded-ctl border border-line"
        >
          {shown.map((row, index) => (
            <li
              key={row.key}
              ref={index === WHERE_VISIBLE_REGIONS ? firstRevealedRef : undefined}
              tabIndex={index === WHERE_VISIBLE_REGIONS ? -1 : undefined}
              className={`flex items-baseline justify-between gap-3 text-row ${door ? '' : 'px-2.5 py-1.5'}`}
            >
              {door ? (
                <button
                  type="button"
                  data-testid="window-warning-region-door"
                  className="flex min-h-[36px] w-full flex-1 items-baseline justify-between gap-3 px-2.5 py-1.5 text-left hover:bg-chip focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                  onClick={() => door.onShow(row.id)}
                >
                  <span className="min-w-0 text-ink">{row.name}</span>
                  {/* A text separator between the flex items, so the accessible name reads "Name 2 places" (label in
                      name); it renders nothing. */}
                  {' '}
                  {row.count && <span className="flex-none tabular-nums text-meta text-ink-2">{row.count}</span>}
                  {door.view && <span aria-hidden="true" className="flex-none text-ink">›</span>}
                  <span className="sr-only">, places on the map</span>
                </button>
              ) : (
                <>
                  <span className="min-w-0 text-ink">{row.name}</span>
                  {row.count && <span className="flex-none tabular-nums text-meta text-ink-2">{row.count}</span>}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {rows?.length === 0 && (
        <p data-testid="window-warning-outside" className="text-row leading-snug text-ink">
          Outside PhotoCast&apos;s regions
        </p>
      )}
      {extra > 0 && (
        <button
          type="button"
          data-testid="window-warning-regions-more"
          className="self-start tabular-nums text-meta text-ink-2 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus"
          onClick={onShowAll}
        >
          {`+${extra} more region${extra === 1 ? '' : 's'}`}
        </button>
      )}
    </>
  );
}

WhereRegions.propTypes = {
  rows: PropTypes.arrayOf(PropTypes.object),
  showAll: PropTypes.bool.isRequired,
  door: PropTypes.shape({ view: PropTypes.bool, onShow: PropTypes.func }),
  firstRevealedRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  onShowAll: PropTypes.func.isRequired,
};

/** The closing button that picks out all of the warning's places on the Map. */
function PlacesOnMapDoor({ door, placeCount }) {
  return (
    <button
      type="button"
      data-testid="window-warning-places-door"
      className={door.view
        ? 'self-start text-row text-ink underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus'
        : 'wf-btn wf-btn--quiet self-start'}
      onClick={() => door.onShow(null)}
    >
      {door.view ? (
        <>
          {`These ${placeCount} ${placeWord(placeCount)} on the map`}
          <span aria-hidden="true">{' ›'}</span>
        </>
      ) : `Pick out these ${placeCount} ${placeWord(placeCount)}`}
    </button>
  );
}

PlacesOnMapDoor.propTypes = {
  door: PropTypes.shape({ view: PropTypes.bool, onShow: PropTypes.func }).isRequired,
  placeCount: PropTypes.number.isRequired,
};

/**
 * "Where, in PhotoCast": which of PhotoCast's own regions a warning covers (served, shared), what the reader has inside
 * it (their open place and bookmarks, worked out here because favourites are personal and never ride the shared
 * payload) and the Met Office's own area names (weather-warnings-plan.md section 16.3, WW2). With a
 * {@code placesDoor} (WW3, section 16.6) the region rows and a closing button pick the warning's places out on the
 * Map: in place on the Map's own warning row (quiet buttons with no mark, since they act where they are) and through
 * the map door from Further ahead (a trailing ›, since they go to another view). The warning's area is never drawn
 * (section 12).
 *
 * @param {object} props
 * @param {object} props.warning a served {@code WarningDto}
 * @param {Array<object>} [props.locations] the client roster, which names the places
 * @param {?number} [props.openPlaceId] the place the surface has open, if any
 * @param {?{view: boolean, onShow: function((string|number|null)): void}} [props.placesDoor] the doors onto the Map:
 *        {@code view} true goes to another view (marked ›), false acts in place; {@code onShow} takes the region's
 *        served id, or null for the whole warning
 */
export default function WarningWhere({
  warning, locations = [], openPlaceId = null, placesDoor = null,
}) {
  const favourites = useFavourites();
  const [showAll, setShowAll] = useState(false);
  // The first row that "+N more regions" reveals takes focus when the button removes itself.
  const firstRevealed = useRef(null);
  const revealed = useRef(false);
  useEffect(() => {
    if (showAll && revealed.current) {
      revealed.current = false;
      firstRevealed.current?.focus();
    }
  }, [showAll]);
  const rows = regionRows(warning);
  const segments = includesSegments(includesParts({
    warning, locations, openPlaceId, favourites,
  }));
  const areas = areaNames(warning);
  const placeCount = listLength(warning?.locationIds);
  const door = placesDoor != null && placeCount > 0 ? placesDoor : null;
  if (rows == null && segments.length === 0 && areas.length === 0) return null;
  return (
    <div data-testid="window-warning-where" className="flex flex-col gap-1">
      <h4 className="text-kicker font-semibold text-ink-2">
        Where, in PhotoCast
      </h4>
      <WhereRegions
        rows={rows}
        showAll={showAll}
        door={door}
        firstRevealedRef={firstRevealed}
        onShowAll={() => {
          revealed.current = true;
          setShowAll(true);
        }}
      />
      {segments.length > 0 && (
        <p data-testid="window-warning-includes" className={META}>
          {segments.map((segment, index) => (
            // The segments are a fixed ordered sentence, never reordered, so the index is a stable key.
            <span key={index} className={segment.strong ? 'font-medium text-ink' : undefined}>
              {segment.text}
            </span>
          ))}
        </p>
      )}
      {areas.length > 0 && (
        <p data-testid="window-warning-areas" className={META}>
          {`Met Office areas: ${areas.join(', ')}.`}
        </p>
      )}
      {door && <PlacesOnMapDoor door={door} placeCount={placeCount} />}
    </div>
  );
}

WarningWhere.propTypes = {
  warning: PropTypes.object.isRequired,
  locations: PropTypes.arrayOf(PropTypes.object),
  openPlaceId: PropTypes.number,
  placesDoor: PropTypes.shape({ view: PropTypes.bool, onShow: PropTypes.func }),
};
