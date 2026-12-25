import PropTypes from 'prop-types';
import SkySymbol from '../../shared/SkySymbol.jsx';
import TopicIcon from '../TopicIcon.jsx';
import useForecastDetail from '../../../hooks/useForecastDetail.js';
import { detailBadges, generatedFooter } from '../../../utils/forecastDetailFacts.js';
import { lightWindows } from '../../../utils/locationSheet.js';
import { conditionsLine, forecastStamp, skyHeadline } from '../../../utils/placeCard.js';

/** The golden and blue hour ranges of a solar window, on one line. */
export function PlaceLight({ scoreEntry, eventType }) {
  const light = lightWindows(scoreEntry, eventType);
  if (!light || light.length === 0) return null;
  return (
    <p className="wf-place-light" data-testid="map-callout-light">
      {light.map((range, i) => (
        <span key={range.label}>
          {i > 0 && ' · '}
          {`${range.label} `}
          <b>{range.range}</b>
        </span>
      ))}
    </p>
  );
}

PlaceLight.propTypes = {
  scoreEntry: PropTypes.object,
  eventType: PropTypes.string,
};

/** The served condition badges (dust, inversion, surge and so on), with their own gates. */
function Badges({ badges }) {
  return (
    <ul className="wf-place-badges" aria-label="Conditions">
      {badges.map((badge) => (
        <li
          key={badge.key}
          data-testid={`map-callout-fact-${badge.key}`}
          data-tone={badge.tone}
          data-locked={badge.locked ? 'true' : undefined}
        >
          {badge.icon
            ? <TopicIcon type={badge.icon} className="wf-topic-ico-inline" />
            : <span aria-hidden="true">{`${badge.glyph} `}</span>}
          {badge.text}
        </li>
      ))}
    </ul>
  );
}

Badges.propTypes = { badges: PropTypes.arrayOf(PropTypes.object).isRequired };

/** The sky word (wet, fog or mist only), the weather line and the badges, in one box. */
function ConditionsBox({
  sky, headline, line, badges,
}) {
  return (
    <div className="wf-place-cond" data-testid="map-callout-conditions">
      {headline && (
        <div className="wf-place-cond-head">
          <SkySymbol sky={sky} size={24} />
          <b data-testid="map-callout-sky">{headline}</b>
        </div>
      )}
      {line && <p data-testid="map-callout-weather">{line}</p>}
      {badges.length > 0 && <Badges badges={badges} />}
    </div>
  );
}

ConditionsBox.propTypes = {
  sky: PropTypes.string,
  headline: PropTypes.string,
  line: PropTypes.string,
  badges: PropTypes.arrayOf(PropTypes.object).isRequired,
};

/** A stood-down window says why; every other one says when its score was made. */
function stampOf({
  forecast, detail, scoreEntry, isPro, rated,
}) {
  return forecast?.triageReason && !rated
    // The figures above are the briefing slot's, so the row's run time dates its stand-down and nothing else: the
    // wording names no model, and does not change when the detail lands.
    ? generatedFooter(forecast, detail, false, isPro, true)
    : forecastStamp(scoreEntry);
}

/**
 * The conditions box and the forecast stamp of one solar window. The slot gives the weather line and, when it is wet,
 * foggy or misty, the sky word above it; the per-window detail (badges) is fetched only while this block is mounted
 * and draws nothing if it fails. No line is held for it: most windows carry no badge, so a held line would be the jump.
 *
 * @param {object} props
 * @param {?object} props.slot the briefing slot
 * @param {?object} props.forecast the window's forecast row; null fetches nothing
 * @param {?object} props.scoreEntry the score row
 * @param {string} props.eventType
 * @param {boolean} props.isPro
 * @param {boolean} props.rated whether the window shows a rating
 * @param {boolean} [props.tideStated] the Tide match subline is on the card, so the rising-tide badge is not repeated
 */
export default function PlaceConditions({
  slot, forecast, scoreEntry, eventType, isPro, rated, tideStated = false,
}) {
  const { detail } = useForecastDetail(forecast);
  const headline = skyHeadline(slot?.sky);
  const line = conditionsLine(slot);
  // One tide statement, not two: the storm surge badge is a different claim and stays.
  const badges = (forecast ? detailBadges(detail, { eventType, isPro }) : [])
    .filter((badge) => !(tideStated && badge.key === 'rising-tide'));
  const stamp = stampOf({ forecast, detail, scoreEntry, isPro, rated });
  const boxed = Boolean(headline || line || badges.length > 0);
  if (!boxed && !stamp) return null;
  return (
    <>
      {boxed && (
        <ConditionsBox sky={slot?.sky} headline={headline} line={line} badges={badges} />
      )}
      {stamp && <p className="wf-place-stamp" data-testid="map-callout-stamp">{stamp}</p>}
    </>
  );
}

PlaceConditions.propTypes = {
  slot: PropTypes.object,
  forecast: PropTypes.object,
  scoreEntry: PropTypes.object,
  eventType: PropTypes.string.isRequired,
  isPro: PropTypes.bool.isRequired,
  rated: PropTypes.bool.isRequired,
  tideStated: PropTypes.bool,
};
