import React from 'react';
import PropTypes from 'prop-types';
import { WARNING_LEVELS } from '../../utils/warnings.js';
import { almanacIconType } from '../../utils/almanacIcons.js';
import TopicIcon from '../map/TopicIcon.jsx';
import SeasonIcon from './SeasonIcon.jsx';

/**
 * The date families the server serves on {@code ComingUpEntry.family} (Fell F5h, D12). The client never derives a
 * family: it only draws the one the row carries, and an unknown value (a family added on the server first) falls back to
 * a plain calendar mark so a row is never left without a tile.
 */
export const FAMILIES = ['coastal', 'aurora', 'air', 'night-sky', 'sun-moon', 'dust', 'eclipse', 'season'];

/**
 * The family a Met Office warning entry carries ({@code ComingUpWarningMerger.FAMILY}): an eighth tile, filled in the
 * warning's official level colour with that level's ink, and a circled exclamation mark (never a triangle: the style guide
 * forbids one, weather-warnings.md).
 */
export const WARNING_FAMILY = 'warning';

/** The family every season row carries: its tile draws the season's own served icon (SeasonIcon), not a family one. */
export const SEASON_FAMILY = 'season';

/** One path set per family, drawn on a 24 x 24 grid with a round 1.8 stroke. */
const ICON_PATHS = {
  coastal: (
    <>
      <path d="M3 9c2.2 0 2.2-2 4.5-2S9.8 9 12 9s2.2-2 4.5-2S18.8 9 21 9" />
      <path d="M3 14c2.2 0 2.2-2 4.5-2s2.3 2 4.5 2 2.2-2 4.5-2 2.3 2 4.5 2" />
      <path d="M3 19c2.2 0 2.2-2 4.5-2s2.3 2 4.5 2 2.2-2 4.5-2 2.3 2 4.5 2" />
    </>
  ),
  aurora: (
    <>
      <path d="M4 20c0-6 1-11 2.5-14" />
      <path d="M9 20c0-5 .8-10 2-14" />
      <path d="M14 20c0-6 .8-11 2.2-15" />
      <path d="M19 20c0-4 .5-8 1.5-11" />
    </>
  ),
  air: (
    <>
      <path d="M3 9h11a2.5 2.5 0 1 0-2.5-2.5" />
      <path d="M3 13h16a2.5 2.5 0 1 1-2.5 2.5" />
      <path d="M3 17h8" />
    </>
  ),
  'night-sky': (
    <>
      <path d="M10 4l1.6 4.4L16 10l-4.4 1.6L10 16l-1.6-4.4L4 10l4.4-1.6z" />
      <path d="M18 14l.8 2.2L21 17l-2.2.8L18 20l-.8-2.2L15 17l2.2-.8z" />
    </>
  ),
  'sun-moon': (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" />
    </>
  ),
  dust: (
    <>
      <path d="M5 16a7 7 0 0 1 14 0" />
      <path d="M3 19h18" />
      <path d="M8 22h.01M12 22h.01M16 22h.01" />
      <path d="M12 5v2M5.5 8l1.4 1.4M18.5 8l-1.4 1.4" />
    </>
  ),
  [WARNING_FAMILY]: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5v5.5" />
      <path d="M12 16.5h.01" />
    </>
  ),
  eclipse: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 0 16a5 8 0 0 0 0-16z" />
    </>
  ),
};

/** The fallback for a family this build does not know: a calendar page. */
const FALLBACK_PATHS = (
  <>
    <rect x="4" y="5" width="16" height="15" rx="2" />
    <path d="M4 10h16M9 3v4M15 3v4" />
  </>
);

/** The mark inside the tile: a season's own icon, else the type's topic icon, else the family's (or the fallback). */
function TileIcon({ family = undefined, icon = undefined, iconType = null }) {
  if (family === SEASON_FAMILY) return <SeasonIcon icon={icon} />;
  if (iconType) return <TopicIcon type={iconType} />;
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
    >
      {Object.hasOwn(ICON_PATHS, family ?? '') ? ICON_PATHS[family] : FALLBACK_PATHS}
    </svg>
  );
}

TileIcon.propTypes = {
  family: PropTypes.string,
  icon: PropTypes.string,
  iconType: PropTypes.string,
};

/**
 * A tinted, rounded tile carrying the family's one icon. Decorative ({@code aria-hidden}): the row's own words name the
 * date, so the tile adds recognition and never a name. The tint comes from the family's topic colour through the
 * {@code data-family} rules in index.css; an unknown family keeps the neutral tint.
 *
 * @param {object} props
 * @param {string} props.family the served family
 * @param {string} [props.type] the served wire type; a type with a topic line icon draws it (the warning family never does)
 * @param {string} [props.level] a warning's served level (`YELLOW`, `AMBER`, `RED`), for the warning tile
 * @param {?string} [props.icon] a season row's served icon key
 * @param {string} [props.size] `sm` (32 px, the rows) or `lg` (44 px, the detail header)
 */
export default function FamilyTile({
  family, type = undefined, size = 'sm', level = undefined, icon = undefined,
}) {
  const known = family === SEASON_FAMILY || Object.hasOwn(ICON_PATHS, family ?? '');
  const isWarning = family === WARNING_FAMILY;
  // The row's own type picks the icon; a type with none falls back to its family's path below (never the family icon).
  const iconType = isWarning ? null : almanacIconType({ type });
  // A warning is filled in its official colour (the chip's own pair from utils/warnings.js, so the contrast is the style
  // guide's), handed to the stylesheet as two custom properties (an unlayered rule would beat a utility class); a level
  // this client does not know keeps the neutral chip colour.
  const official = isWarning ? WARNING_LEVELS[level] : undefined;
  return (
    <span
      className={['wf-cu-tile', `wf-cu-tile-${size}`, isWarning ? 'wf-cu-tile-warning' : ''].filter(Boolean).join(' ')}
      style={official ? { '--wf-tile-bg': official.hex, '--wf-tile-ink': official.ink } : undefined}
      data-family={known ? family : 'other'}
      data-icon={iconType ?? undefined}
      data-testid="coming-up-tile"
      aria-hidden="true"
    >
      <TileIcon family={family} icon={icon} iconType={iconType} />
    </span>
  );
}

FamilyTile.propTypes = {
  family: PropTypes.string,
  type: PropTypes.string,
  size: PropTypes.oneOf(['sm', 'lg']),
  level: PropTypes.string,
  /** A season row's served icon key; anything unknown draws the flower. */
  icon: PropTypes.string,
};
