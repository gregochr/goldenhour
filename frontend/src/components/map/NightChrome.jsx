import PropTypes from 'prop-types';
import SunNightSwitch from './SunNightSwitch.jsx';
import TopicIcon from './TopicIcon.jsx';
import SegmentButtons from '../shared/SegmentButtons.jsx';
import ProUpsellDoor, { AURORA_UPSELL_BODY, AURORA_UPSELL_HEADING, auroraUpsellLabel } from '../shared/ProUpsell.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { LAYER, nightSegment } from '../../utils/mapSequences.js';
import { nightLabel } from '../../utils/mapEvents.js';
import { nightLines } from '../../utils/nightCard.js';

const LAYER_OPTIONS = [{ id: LAYER.AURORA, label: 'Aurora' }, { id: LAYER.DARK_SKY, label: 'Dark sky' }];

/**
 * The night on screen: the layer chips (or, for a Lite reader on an aurora night, the Pro door in the Aurora chip's
 * place), the served sky lines, and the note for a night that is not scored yet.
 */
function NightOnScreen({ nightNav, row, todayStr, hotTopics }) {
  const { role } = useAuth();
  const lite = role === 'LITE_USER';
  return (
    <>
      {lite && row.nightEvent?.kind === 'AURORA' && (
        <ProUpsellDoor
          label={auroraUpsellLabel(nightLabel(row.date, todayStr))}
          heading={AURORA_UPSELL_HEADING}
          body={AURORA_UPSELL_BODY}
          testIdPrefix="wf-aurora-upsell"
          className="wf-pro-upsell-door--inline"
          guide={{ section: 'auroraMap' }}
        />
      )}
      {!lite && row.night?.aurora && (
        <>
          <span id="wf-night-layer-label" className="sr-only">Night layer</span>
          <SegmentButtons id="wf-night-layer" options={LAYER_OPTIONS} value={nightNav.layer} onSelect={nightNav.setLayer} />
        </>
      )}
      {nightLines({ night: row.night, eventType: row.eventType, hotTopics }).map((line) => (
        <p key={line.key} className="wf-night-line" data-testid="night-line">
          <TopicIcon type={line.type} className="wf-tch-ico" />
          {' '}
          {line.text}
        </p>
      ))}
      {row.scored === false && (
        <p className="wf-night-note" data-testid="night-note-unscored">
          <strong>{`${row.label} isn’t scored yet`}</strong>
          {' '}
          Scores arrive each afternoon for the next four nights. This night isn’t in yet.
        </p>
      )}
    </>
  );
}

const ROW_SHAPE = PropTypes.shape({
  date: PropTypes.string,
  label: PropTypes.string,
  eventType: PropTypes.string,
  scored: PropTypes.bool,
  night: PropTypes.shape({ aurora: PropTypes.object }),
  nightEvent: PropTypes.shape({ kind: PropTypes.string }),
});

NightOnScreen.propTypes = {
  nightNav: PropTypes.shape({ layer: PropTypes.string, setLayer: PropTypes.func.isRequired }).isRequired,
  row: ROW_SHAPE.isRequired,
  todayStr: PropTypes.string.isRequired,
  hotTopics: PropTypes.arrayOf(PropTypes.object),
};

/** The Night view's chrome (night-nav-plan.md "Night view (B3)"): the switch, then what the night on screen says. */
export default function NightChrome({ nightNav, date, todayStr, hotTopics }) {
  if (!nightNav.nightOffered) return null;
  const segment = nightSegment(nightNav.nights, nightNav.mode === 'night' ? nightNav.activeRow?.date : date, todayStr);
  const inNight = nightNav.mode === 'night';
  return (
    <div className="wf-night-chrome" data-testid="night-chrome">
      <SunNightSwitch mode={nightNav.mode} onChange={nightNav.setMode} nightLabel={segment.label} nightName={segment.name} />
      {inNight && nightNav.activeRow?.night && (
        <NightOnScreen nightNav={nightNav} row={nightNav.activeRow} todayStr={todayStr} hotTopics={hotTopics} />
      )}
      {inNight && nightNav.status === 'failed' && (
        <p className="wf-night-note" data-testid="night-note-failed">
          Couldn’t load the nights.{' '}
          <button type="button" className="wf-night-link" onClick={nightNav.retry}>Try again</button>
        </p>
      )}
      {nightNav.nightEmpty && (
        <p className="wf-night-note" data-testid="night-note-empty">
          No night-sky events in the next four nights.{' '}
          <button type="button" className="wf-night-link" onClick={nightNav.showDarkSky}>Show dark-sky forecast</button>
        </p>
      )}
    </div>
  );
}

NightChrome.propTypes = {
  nightNav: PropTypes.shape({
    mode: PropTypes.oneOf(['sun', 'night']).isRequired,
    nightOffered: PropTypes.bool.isRequired,
    nightEmpty: PropTypes.bool.isRequired,
    status: PropTypes.oneOf(['loading', 'ready', 'failed']).isRequired,
    nights: PropTypes.arrayOf(PropTypes.object).isRequired,
    activeRow: ROW_SHAPE,
    layer: PropTypes.string,
    setLayer: PropTypes.func.isRequired,
    setMode: PropTypes.func.isRequired,
    showDarkSky: PropTypes.func.isRequired,
    retry: PropTypes.func,
  }).isRequired,
  date: PropTypes.string,
  todayStr: PropTypes.string.isRequired,
  hotTopics: PropTypes.arrayOf(PropTypes.object),
};
