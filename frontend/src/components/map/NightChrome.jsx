import PropTypes from 'prop-types';
import SunNightSwitch from './SunNightSwitch.jsx';
import { nightSegment } from '../../utils/mapSequences.js';

/**
 * The mount point for the Night view's chrome (night-nav-plan.md "Client model (B0)"): the switch, and the notes
 * that stand when Night has nothing to show. Slices B2 and B3 finish the look and add the chips and lines.
 */
export default function NightChrome({ nightNav, date, todayStr }) {
  if (!nightNav.nightOffered) return null;
  const segment = nightSegment(nightNav.nights, nightNav.mode === 'night' ? nightNav.activeRow?.date : date, todayStr);
  const inNight = nightNav.mode === 'night';
  return (
    <div className="wf-night-chrome" data-testid="night-chrome">
      <SunNightSwitch mode={nightNav.mode} onChange={nightNav.setMode} nightLabel={segment.label} nightName={segment.name} />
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
    activeRow: PropTypes.shape({ date: PropTypes.string }),
    setMode: PropTypes.func.isRequired,
    showDarkSky: PropTypes.func.isRequired,
    retry: PropTypes.func,
  }).isRequired,
  date: PropTypes.string,
  todayStr: PropTypes.string.isRequired,
};
