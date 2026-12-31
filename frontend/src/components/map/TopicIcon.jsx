import React from 'react';
import PropTypes from 'prop-types';

const FOG_TOP = 'M2 3.5h10M4 7h10';

/**
 * One line icon per hot-topic type, drawn on a shared 16-unit grid: stroke {@code currentColor},
 * width 1.7, round caps and joins. The two licensed fills are KING_TIDE's full moon and ECLIPSE's
 * dark disc; everything else is stroke only.
 *
 * <p>Fell F5j icon review (2026-12-18, docs/design/topic-icons-v2/): mist is straight fog lines, not
 * ≈ (the app's tide sign); aurora is curtains, not the ✦ sparkle (the Ask button); big seas is the
 * breaking wave, not a lightning bolt; the tides are told apart by their moon; storm surge is the
 * water level up, beside two waves, so it no longer shares Snow and mist's silhouette.
 */
const ICONS = {
  SNOW_FRESH: <path d="M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5M6.3 2.6 8 4.2l1.7-1.6M6.3 13.4 8 11.8l1.7 1.6" />,
  SNOW_TOPS: <path d="M1.5 13.5 6.5 4l3 5.5 1.5-2 3.5 6ZM4.6 7.6l1.9 1.3 1.6-1.3" />,
  SNOW_MIST: <path d="M8 1.3v7.8M4.6 3.2l6.8 4M4.6 7.2l6.8-4M7 2l1 .9 1-.9M7 8.4l1-.9 1 .9M2 11.8h12M4 14.6h8" />,
  // Snow that has not fallen: the flake over an empty, dashed ground line.
  SNOW_POSSIBLE: <path d="M8 1.5v8M4.5 3.5l7 4M4.5 7.5l7-4M2 14h2M7 14h2M12 14h2" />,
  MIST: <path d="M2 4.5h10M4 8h10M2 11.5h10" />,
  SEA_MIST: <path d={`${FOG_TOP}M1.5 12.5c2-2.6 4.2-2.6 6.5 0s4.5 2.6 6.5 0`} />,
  FROST_MIST: <path d="M7.5 8.5h7M1.5 12h11M5.5 15h9M4 1.5v5.5M1.6 2.9l4.8 2.7M1.6 5.6l4.8-2.7" />,
  INVERSION: (
    <path d="M4.2 9 8 2.5 11.8 9M1.5 10.5c1-1.3 2.3-1.3 3.2 0 .9-1.3 2.3-1.3 3.3 0 1-1.3 2.3-1.3 3.3 0 .9-1.3 2.2-1.3 3.2 0M3.5 14h9" />
  ),
  CLEARANCE: (
    <path d="M3.6 14h6.9a2.6 2.6 0 0 0 .2-5.2 3.6 3.6 0 0 0-6.8-.6A3 3 0 0 0 3.6 14ZM9.3 5.4a2.8 2.8 0 0 1 4.7 2.9M11.6 1.2v1.1M15 4.2h-1.1M14.2 1.9l-.8.8" />
  ),
  DUST: (
    <>
      <circle cx="8" cy="5.2" r="3" />
      <path d="M2 10.5h.01M5 10.5h.01M8 10.5h.01M11 10.5h.01M14 10.5h.01M3.5 13.5h.01M6.5 13.5h.01M9.5 13.5h.01M12.5 13.5h.01" />
    </>
  ),
  BLUEBELL: <path d="M3 14.5C4 8 7 4.5 11 3.5M8.8 8c0-2 .9-3.6 2.2-3.6s2.2 1.6 2.2 3.6l.9 1.4H7.9Z" />,
  SPRING_TIDE: (
    <>
      <path d="M1.5 10c2.2-2.6 4.4-2.6 6.5 0s4.3 2.6 6.5 0M3.5 14.8h9" />
      <circle cx="11.8" cy="4.2" r="2.4" />
    </>
  ),
  KING_TIDE: (
    <>
      <path d="M1.5 10c2.2-2.6 4.4-2.6 6.5 0s4.3 2.6 6.5 0M3.5 14.8h9" />
      <circle cx="11.6" cy="4.4" r="3" fill="currentColor" stroke="none" />
    </>
  ),
  STORM_SURGE: (
    <path d="M1.5 9.5c1.6-2 3.2-2 4.8 0s3.2 2 4.8 0M1.5 13.5c1.6-2 3.2-2 4.8 0s3.2 2 4.8 0M13.8 12V2.8M11.8 4.8l2-2 2 2" />
  ),
  BIG_SEAS: (
    <path d="M1 14.5h14M1.5 13C5.2 12.6 6.8 10 7.4 7c.7-3.2 3-4.9 5.3-4.4 1.7.4 2.5 2 1.9 3.3-.5 1.1-1.9 1.4-2.7.6M8.5 14.3c-.9-2-.5-4.6 1.3-6.3" />
  ),
  AURORA: <path d="M1.5 14.5h13M4 12.5V8c0-1.5 1-2.1 1-3.6M7.6 12.5V5.4c0-1.6 1-2.3 1-4M11.2 12.5V7.4c0-1.4 1-2 1-3.3" />,
  NLC: <path d="M1.5 14h13M2.5 10.5c2-1.1 4-1.1 5.5-.3s3.6.7 5.5-.3M4 7c1.8-.9 3.6-.9 5 0s2.6.6 3.8 0M7 3.8c1-.5 2-.5 3 0" />,
  METEOR: (
    <>
      <path d="M2 2l6.5 6.5M2 6.5l3 3" />
      <circle cx="11" cy="11" r="2.5" />
    </>
  ),
  SUPERMOON: (
    <>
      <circle cx="8" cy="8" r="6.3" />
      <path d="M5.6 6.2h.01M10.2 9.6h.01M9.4 5.4h.01" />
    </>
  ),
  EQUINOX: <path d="M1.5 11.5h13M4.5 11.5a3.5 3.5 0 0 1 7 0M8 3v2M3.4 6l1.3 1.3M12.6 6l-1.3 1.3M4 14.5h8" />,
  ECLIPSE: (
    <>
      <circle cx="6.8" cy="9.2" r="5" />
      <circle cx="9.4" cy="6.6" r="4.6" fill="currentColor" stroke="none" />
    </>
  ),
  LUNAR_ECLIPSE: <path d="M10 2.2a6 6 0 1 0 0 11.6 7 7 0 0 1 0-11.6Z" />,
  // This week's dark-sky card: a crescent moon.
  DARK_SKY: <path d="M12.5 10.5A5.5 5.5 0 0 1 5.5 3.5a5.5 5.5 0 1 0 7 7Z" />,
  dot: <circle cx="8" cy="8" r="2" />,
};

/** The types that have a drawn icon, in the order the design lists them. */
export const TOPIC_ICON_TYPES = Object.freeze([
  'SNOW_FRESH', 'SNOW_TOPS', 'SNOW_MIST', 'SNOW_POSSIBLE', 'MIST', 'SEA_MIST', 'FROST_MIST', 'INVERSION',
  'CLEARANCE', 'DUST', 'BLUEBELL', 'KING_TIDE', 'SPRING_TIDE', 'STORM_SURGE', 'BIG_SEAS',
  'AURORA', 'NLC', 'METEOR', 'SUPERMOON', 'EQUINOX', 'ECLIPSE', 'LUNAR_ECLIPSE', 'DARK_SKY',
]);

/**
 * The identity of the icon drawn for a topic type: the type itself, or 'dot' for an unknown type.
 * Every type has its own drawing (the two tides now differ by their moon).
 *
 * @param {string} type a hot-topic type
 * @returns {string} the icon key
 */
export function topicIconKey(type) {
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
