import React from 'react';
import PropTypes from 'prop-types';
import { BOLT_PATH } from './BoltIcon.jsx';

const WAVE_UPPER = 'M1.5 7c1.6-2 3.2-2 4.8 0s3.2 2 4.8 0 2.4-1.3 3.4-.8';
const WAVE_LOWER = 'M1.5 12c1.6-2 3.2-2 4.8 0s3.2 2 4.8 0 2.4-1.3 3.4-.8';
const MIST_LINE = 'M2 13c1.5-1 3-1 4.5 0s3 1 4.5 0 2-.6 3-.4';
const BELL = 'MXc0 1.6-.3 2.4-.9 3.2q.6.7 1.2 0 .6.7 1.2 0 .6.7 1.2 0c-.6-.8-.9-1.6-.9-3.2';
const MIST_WAVE_TOP = 'M2 5.5c1.5-1 3-1 4.5 0s3 1 4.5 0 2-.6 3-.4';
const MIST_WAVE_BOTTOM = 'M2 11.5c1.5-1 3-1 4.5 0s3 1 4.5 0 2-.6 3-.4';

/**
 * One line icon per hot-topic type, drawn on a shared 16-unit grid: stroke {@code currentColor},
 * width 1.7, round caps and joins. The two licensed fills are BIG_SEAS's bolt and ECLIPSE's half
 * disc; everything else is stroke only. The snowflake, mist and sparkle paths come from the F5j
 * design handoff prototype.
 */
const ICONS = {
  SNOW_FRESH: <path d="M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5M6.3 2.6 8 4.2l1.7-1.6M6.3 13.4 8 11.8l1.7 1.6" />,
  SNOW_TOPS: <path d="M1.5 13.5 6.5 4l3 5.5 1.5-2 3.5 6ZM4.6 7.6l1.9 1.3 1.6-1.3" />,
  SNOW_MIST: (
    <path d={`M8 1.3v7.8M4.6 3.2l6.8 4M4.6 7.2l6.8-4M7 2l1 .9 1-.9M7 8.4l1-.9 1 .9${MIST_LINE}`} />
  ),
  MIST: <path d={`${MIST_WAVE_TOP}M2 8.5h12${MIST_WAVE_BOTTOM}`} />,
  SEA_MIST: <path d="M2 4h12M3.5 7h9M2 12c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0 2-1 3-.5" />,
  FROST_MIST: (
    <path d={`M2 9.5c1.5-1 3-1 4.5 0s3 1 4.5 0 2-.6 3-.4M2 13c1.5-1 3-1 4.5 0s3 1 4.5 0 2-.6 3-.4M11.5 1.5v5M9 4h5M10 2.5l3 3M13 2.5l-3 3`} />
  ),
  INVERSION: <path d="M5 11.5 8 3l3 8.5M1.5 11.5h13M3 14.5h10" />,
  CLEARANCE: (
    <path d="M4.5 10.5a3.5 3.5 0 0 1 7 0M1.5 12.5c1.2-1.6 3.2-1.6 4.2 0 1-1.6 3.6-1.6 4.6 0 .9-1.2 2.7-1.2 4.2 0" />
  ),
  DUST: (
    <>
      <circle cx="8" cy="6.5" r="3.5" />
      <path d="M4 13.6h.01M8 13.6h.01M12 13.6h.01" />
    </>
  ),
  BLUEBELL: (
    <path
      d={`M2.5 14.5C3 6 6 2.5 10.5 3${BELL.replace('X', '4.1 5.9')}${BELL.replace('X', '7.7 3.6')}`}
    />
  ),
  wave: <path d={`${WAVE_UPPER}${WAVE_LOWER}`} />,
  STORM_SURGE: <path d="M1.5 13c1.6-2 3.2-2 4.8 0s3.2 2 4.8 0 2.4-1.3 3.4-.8M8 9V2M5 5l3-3 3 3" />,
  BIG_SEAS: <path d={BOLT_PATH} transform="translate(3 1)" fill="currentColor" stroke="none" />,
  AURORA: <path d="M8 1.5 9.4 6.6 14.5 8 9.4 9.4 8 14.5 6.6 9.4 1.5 8 6.6 6.6Z" />,
  NLC: <path d="M8 2 9 5.5 12.5 6.5 9 7.5 8 11 7 7.5 3.5 6.5 7 5.5ZM2 14c3.5-2 8.5-2 12 0" />,
  METEOR: (
    <>
      <path d="M2 2l6.5 6.5M2 6.5l3 3" />
      <circle cx="11" cy="11" r="2.5" />
    </>
  ),
  SUPERMOON: (
    <>
      <circle cx="8" cy="8" r="5" />
      <path d="M3.3 3.3 2.4 2.4M12.7 3.3l.9-.9M3.3 12.7l-.9.9M12.7 12.7l.9.9" />
    </>
  ),
  EQUINOX: <path d="M1.5 11.5h13M4.5 11.5a3.5 3.5 0 0 1 7 0M8 3v2M3.4 6l1.3 1.3M12.6 6l-1.3 1.3M4 14.5h8" />,
  ECLIPSE: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 2.5a5.5 5.5 0 0 0 0 11Z" fill="currentColor" />
    </>
  ),
  LUNAR_ECLIPSE: <path d="M10 2.2a6 6 0 1 0 0 11.6 7 7 0 0 1 0-11.6Z" />,
  dot: <circle cx="8" cy="8" r="2" />,
};

/** The types that have a drawn icon, in the order the design lists them. */
export const TOPIC_ICON_TYPES = Object.freeze([
  'SNOW_FRESH', 'SNOW_TOPS', 'SNOW_MIST', 'MIST', 'SEA_MIST', 'FROST_MIST', 'INVERSION',
  'CLEARANCE', 'DUST', 'BLUEBELL', 'KING_TIDE', 'SPRING_TIDE', 'STORM_SURGE', 'BIG_SEAS',
  'AURORA', 'NLC', 'METEOR', 'SUPERMOON', 'EQUINOX', 'ECLIPSE', 'LUNAR_ECLIPSE',
]);

/**
 * The identity of the icon drawn for a topic type: 'wave' for the two tide kinds that share
 * one, 'dot' for an unknown type, the type itself otherwise.
 *
 * @param {string} type a hot-topic type
 * @returns {string} the icon key
 */
export function topicIconKey(type) {
  if (type === 'KING_TIDE' || type === 'SPRING_TIDE') return 'wave';
  return TOPIC_ICON_TYPES.includes(type) ? type : 'dot';
}

/**
 * A decorative line icon for a hot-topic type, sized by the caller through CSS.
 *
 * @param {object} props
 * @param {string} props.type a hot-topic type; unknown types draw a plain dot
 * @param {string} [props.className] classes that size and colour it
 */
export default function TopicIcon({ type, className }) {
  const key = topicIconKey(type);
  return (
    <svg
      className={className}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-icon={key}
    >
      {ICONS[key]}
    </svg>
  );
}

TopicIcon.propTypes = {
  type: PropTypes.string.isRequired,
  className: PropTypes.string,
};
