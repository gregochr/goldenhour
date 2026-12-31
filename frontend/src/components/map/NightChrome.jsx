import PropTypes from 'prop-types';

/**
 * The mount point for the Night view's chrome (night-nav-plan.md "Client model (B0)"): the notes that stand when
 * Night has nothing to show. Slice B3 finishes the look and adds the chips and lines.
 */
export default function NightChrome({ nightNav }) {
  if (!nightNav.nightOffered) return null;
  const inNight = nightNav.mode === 'night';
  return (
    <div className="wf-night-chrome" data-testid="night-chrome">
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
    showDarkSky: PropTypes.func.isRequired,
    retry: PropTypes.func,
  }).isRequired,
};
