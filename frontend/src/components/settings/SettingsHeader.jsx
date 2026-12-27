import PropTypes from 'prop-types';
import CloseButton from '../shared/CloseButton.jsx';

/** The settings view's heading row: its title, the guide door and the close button. */
export default function SettingsHeader({ viewRef, isMobile, openGuide, onClose }) {
  return (
    <div ref={viewRef} className={`flex items-center justify-between${isMobile ? ' shrink-0' : ''}`}>
      <h2 className="text-lg font-semibold text-ink">Settings</h2>
      <button
        type="button"
        onClick={() => openGuide('settings')}
        className="ml-auto mr-3 w-6 h-6 rounded-full border border-edge text-ink-3 hover:text-ink text-sm tabular-nums leading-none"
        aria-label="Guide for Settings"
        data-testid="settings-guide"
      >
        ?
      </button>
      <CloseButton label="Close Settings" testId="settings-close" onClick={onClose} />
    </div>
  );
}

SettingsHeader.propTypes = {
  viewRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  isMobile: PropTypes.bool.isRequired,
  openGuide: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};
