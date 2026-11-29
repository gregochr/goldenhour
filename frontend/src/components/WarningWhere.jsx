import React, { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useFavourites } from '../context/FavouritesContext.jsx';
import {
  WHERE_VISIBLE_REGIONS, areaNames, includesParts, includesSegments, regionRows,
} from '../utils/warningWhere.js';

const META = 'font-mono text-meta leading-snug text-plex-text-secondary';

/**
 * "Where, in PhotoCast": which of PhotoCast's own regions a warning covers (served, shared), what the reader has inside
 * it (their open place and bookmarks, worked out here because favourites are personal and never ride the shared
 * payload) and the Met Office's own area names (weather-warnings-plan.md section 16.3, WW2). Rows are plain text until
 * WW3 makes them doors. The warning's area is never drawn (section 12).
 *
 * @param {object} props
 * @param {object} props.warning a served {@code WarningDto}
 * @param {Array<object>} [props.locations] the client roster, which names the places
 * @param {?number} [props.openPlaceId] the place the surface has open, if any
 */
export default function WarningWhere({ warning, locations = [], openPlaceId = null }) {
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
  if (rows == null && segments.length === 0 && areas.length === 0) return null;
  const shown = rows && !showAll ? rows.slice(0, WHERE_VISIBLE_REGIONS) : rows;
  const extra = rows ? rows.length - shown.length : 0;
  return (
    <div data-testid="window-warning-where" className="flex flex-col gap-1">
      <h4 className="font-mono text-kicker font-semibold uppercase tracking-wider text-plex-text-secondary">
        Where, in PhotoCast
      </h4>
      {rows && rows.length > 0 && (
        <ul
          data-testid="window-warning-regions"
          className="flex flex-col divide-y divide-plex-border rounded-ctl border border-plex-border"
        >
          {shown.map((row, index) => (
            <li
              key={row.key}
              ref={index === WHERE_VISIBLE_REGIONS ? firstRevealed : undefined}
              tabIndex={index === WHERE_VISIBLE_REGIONS ? -1 : undefined}
              className="flex items-baseline justify-between gap-3 px-2.5 py-1.5 text-row"
            >
              <span className="min-w-0 text-plex-text">{row.name}</span>
              {row.count && <span className="flex-none font-mono text-meta text-plex-text-secondary">{row.count}</span>}
            </li>
          ))}
        </ul>
      )}
      {rows && rows.length === 0 && (
        <p data-testid="window-warning-outside" className="text-row leading-snug text-plex-text">
          Outside PhotoCast&apos;s regions
        </p>
      )}
      {extra > 0 && (
        <button
          type="button"
          data-testid="window-warning-regions-more"
          className="self-start font-mono text-meta text-plex-text-secondary underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-plex-gold"
          onClick={() => {
            revealed.current = true;
            setShowAll(true);
          }}
        >
          {`+${extra} more region${extra === 1 ? '' : 's'}`}
        </button>
      )}
      {segments.length > 0 && (
        <p data-testid="window-warning-includes" className={META}>
          {segments.map((segment, index) => (
            // The segments are a fixed ordered sentence, never reordered, so the index is a stable key.
            <span key={index} className={segment.strong ? 'font-medium text-plex-text' : undefined}>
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
    </div>
  );
}

WarningWhere.propTypes = {
  warning: PropTypes.object.isRequired,
  locations: PropTypes.arrayOf(PropTypes.object),
  openPlaceId: PropTypes.number,
};
