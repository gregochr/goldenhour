import PropTypes from 'prop-types';

/** The shipped season icons (place-highlights-plan.md section 4), drawn on a 16-unit grid like the topic icons. */
const ICONS = {
  flower: (
    <>
      <circle cx="8" cy="8" r="1.8" />
      <path d="M8 6.2V2.5M9.7 7.4l3.5-1.1M9.1 9.5l2.2 3M6.9 9.5l-2.2 3M6.3 7.4 2.8 6.3" />
    </>
  ),
  bell: <path d="M3 14.5C4 8 7 4.5 11 3.5M8.8 8c0-2 .9-3.6 2.2-3.6s2.2 1.6 2.2 3.6l.9 1.4H7.9Z" />,
  sprig: <path d="M8 14.5v-12M8 5 5.5 3M8 5l2.5-2M8 8.5 5 6M8 8.5 11 6M8 12l-3-2.5M8 12l3-2.5" />,
  leaf: <path d="M13.5 2.5C6.5 2.5 3 6 3 9.5c0 2.5 2 4 4 4 4.5 0 6.5-4.5 6.5-11ZM2.5 14.5c2-4 4.5-6 7-7.5" />,
  berry: (
    <>
      <circle cx="5.2" cy="11.3" r="2.7" />
      <circle cx="11" cy="10" r="2.7" />
      <path d="M5.2 8.6C6 5 8.5 3 12.5 2M11 7.3C10.5 5 9.5 4 8.7 3.6" />
    </>
  ),
};

/** The keys an admin may choose, in the order the picker shows them. */
export const SEASON_ICON_KEYS = Object.freeze(Object.keys(ICONS));

/** The words for each key in the admin's picker. */
export const SEASON_ICON_NAMES = Object.freeze({
  flower: 'Flower', bell: 'Bell', sprig: 'Sprig', leaf: 'Leaf', berry: 'Berry',
});

/** The key drawn for a served one: an unknown key draws the flower. */
export function seasonIconKey(icon) {
  return Object.hasOwn(ICONS, icon) ? icon : 'flower';
}

/**
 * A decorative line icon for a season, sized by the caller through CSS.
 *
 * @param {object} props
 * @param {string} [props.icon] the served key; anything unknown draws the flower
 * @param {string} [props.className] classes that size and colour it
 */
export default function SeasonIcon({ icon, className }) {
  const key = seasonIconKey(icon);
  return (
    <svg
      className={className}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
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

SeasonIcon.propTypes = { icon: PropTypes.string, className: PropTypes.string };
