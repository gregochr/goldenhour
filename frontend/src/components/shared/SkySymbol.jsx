import PropTypes from 'prop-types';

/** The sun: a disc and eight rays, drawn in a 48 box and moved by its group's transform. */
const Sun = ({ transform }) => (
  <g transform={transform}>
    <circle className="sky-fill-sun" cx="24" cy="24" r="8" />
    <path
      className="sky-stroke-sun"
      strokeWidth="2.6"
      strokeLinecap="round"
      fill="none"
      d="M24 7v5M24 36v5M7 24h5M36 24h5M12 12l3.5 3.5M32.5 32.5L36 36M12 36l3.5-3.5M32.5 15.5L36 12"
    />
  </g>
);

Sun.propTypes = { transform: PropTypes.string };

const CLOUD_PATH = 'M14 36h20a7 7 0 0 0 0-14 10 10 0 0 0-19-2A8 8 0 0 0 14 36z';
const SMALL_CLOUD_PATH = 'M22 40h14a5 5 0 0 0 0-10 7 7 0 0 0-13-1.5A5.5 5.5 0 0 0 22 40z';
const PARTLY_CLOUD_PATH = 'M14 40h20a7 7 0 0 0 0-14 10 10 0 0 0-19-2A8 8 0 0 0 14 40z';
const MOON_PATH = 'M30 10a14 14 0 1 0 8 22A12 12 0 0 1 30 10z';

/** A cloud in the light or the dark grey, moved by its transform. */
const Cloud = ({ dark = false, transform, d = CLOUD_PATH }) => (
  <path className={dark ? 'sky-fill-cloud-dark' : 'sky-fill-cloud'} d={d} transform={transform} />
);

Cloud.propTypes = { dark: PropTypes.bool, transform: PropTypes.string, d: PropTypes.string };

/** One rain stroke. */
const Drop = ({ d }) => (
  <path className="sky-stroke-rain" strokeWidth="2.6" strokeLinecap="round" fill="none" d={d} />
);

Drop.propTypes = { d: PropTypes.string.isRequired };

/** Three wavy lines of high cloud over a low sun. */
const HighCloud = () => (
  <>
    <Sun transform="translate(0 4)" />
    <g className="sky-stroke-cloud" fill="none" strokeWidth="2.2" strokeLinecap="round">
      <path d="M6 10c6-3 12 3 18 0s12-3 18 0" />
      <path d="M10 17c5-2.5 10 2.5 15 0s9-2.5 14 0" />
    </g>
  </>
);

/** Horizontal fog or mist lines. */
const Lines = ({ d, width }) => (
  <path className="sky-stroke-cloud" fill="none" strokeWidth={width} strokeLinecap="round" d={d} />
);

Lines.propTypes = { d: PropTypes.string.isRequired, width: PropTypes.string.isRequired };

/** Each sky's drawing, by served name. */
const DRAWINGS = {
  THUNDER: () => (
    <>
      <Cloud dark transform="translate(0 -6)" />
      <path className="sky-fill-bolt" d="M25 30l-5 9h5l-3 7 8-10h-5l3-6z" />
    </>
  ),
  SNOW: () => (
    <>
      <Cloud dark transform="translate(0 -6)" />
      <circle className="sky-fill-snow" cx="17" cy="38" r="2.4" />
      <circle className="sky-fill-snow" cx="25" cy="41" r="2.4" />
      <circle className="sky-fill-snow" cx="33" cy="38" r="2.4" />
    </>
  ),
  SLEET: () => (
    <>
      <Cloud dark transform="translate(0 -6)" />
      <Drop d="M18 35l-2 6" />
      <circle className="sky-fill-snow" cx="29" cy="39" r="2.4" />
    </>
  ),
  RAIN: () => (
    <>
      <Cloud dark transform="translate(0 -6)" />
      <Drop d="M17 35l-2 6M25 35l-2 6M33 35l-2 6" />
    </>
  ),
  SHOWERS: () => (
    <>
      <Sun transform="translate(-6 -10)" />
      <Cloud transform="translate(2 -4)" />
      <Drop d="M25 37l-2 5" />
    </>
  ),
  DRIZZLE: () => (
    <>
      <Cloud transform="translate(0 -6)" />
      <Drop d="M24 36l-2 5" />
    </>
  ),
  FOG: () => <Lines d="M8 16h32M6 23h36M8 30h32M12 37h24" width="3" />,
  MIST: () => (
    <>
      <Sun transform="translate(0 -8)" />
      <Lines d="M8 30h32M12 36h24M8 42h32" width="2.6" />
    </>
  ),
  HIGH_CLOUD: HighCloud,
  CLEAR: () => <Sun />,
  MOSTLY_CLEAR: () => (
    <>
      <Sun transform="translate(-4 -5)" />
      <Cloud d={SMALL_CLOUD_PATH} />
    </>
  ),
  PARTLY_CLOUDY: () => (
    <>
      <Sun transform="translate(-6 -7)" />
      <Cloud d={PARTLY_CLOUD_PATH} />
    </>
  ),
  CLOUDY: () => <Cloud />,
  OVERCAST: () => (
    <>
      <Cloud dark transform="translate(5 -6) scale(.8)" />
      <Cloud transform="translate(-2 2)" />
    </>
  ),
};

/** The moon variants: a clear night is the moon, a mostly clear one the moon with a small cloud. */
const NIGHT_DRAWINGS = {
  CLEAR: () => <path className="sky-fill-moon" d={MOON_PATH} />,
  MOSTLY_CLEAR: () => (
    <>
      <path className="sky-fill-moon" d={MOON_PATH} transform="translate(-3 -3)" />
      <Cloud d={SMALL_CLOUD_PATH} />
    </>
  ),
};

/**
 * The weather symbol for one served sky (docs/engineering/sky-symbols-plan.md, SK2). Our own drawings (sun, cloud,
 * drops, flakes, bolt, fog lines) in the familiar weather-icon language, never anyone's artwork.
 *
 * <p>One inline {@code <svg>} per use: there is no shared {@code <symbol>} and no id, so two symbols on a page can
 * never collide and the component works anywhere (a portal, a dialog, a screenshot). Colours are whole-name classes
 * in index.css reading the {@code --color-sky-*} tokens, never a runtime-built name. Every use needs a word beside it
 * or an accessible name: with {@code label} it is {@code role="img"} and named, without it the symbol is
 * {@code aria-hidden} and the caller prints the word. An unknown or null {@code sky} renders nothing.
 *
 * @param {object} props
 * @param {?string} props.sky the served {@code SkyCondition} name
 * @param {boolean} [props.night] draw the moon variants of CLEAR and MOSTLY_CLEAR (no surface uses it yet)
 * @param {number} [props.size] the square's side in px (the viewBox is 48)
 * @param {string} [props.label] the accessible name; absent means decorative
 * @param {string} [props.className] extra classes for placement
 */
export default function SkySymbol({ sky, night = false, size = 20, label, className = '' }) {
  const draw = (night && NIGHT_DRAWINGS[sky]) || (Object.hasOwn(DRAWINGS, sky ?? '') ? DRAWINGS[sky] : null);
  if (!draw) return null;
  const labelled = typeof label === 'string' && label !== '';
  return (
    <svg
      className={`sky-symbol ${className}`.trim()}
      data-testid="sky-symbol"
      data-sky={sky}
      viewBox="0 0 48 48"
      width={size}
      height={size}
      focusable="false"
      {...(labelled ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' })}
    >
      {draw()}
    </svg>
  );
}

SkySymbol.propTypes = {
  sky: PropTypes.string,
  night: PropTypes.bool,
  size: PropTypes.number,
  label: PropTypes.string,
  className: PropTypes.string,
};
