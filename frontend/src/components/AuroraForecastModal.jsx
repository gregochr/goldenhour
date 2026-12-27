import React from 'react';
import PropTypes from 'prop-types';
import Modal from './shared/Modal.jsx';
import useAuroraForecastRun from '../hooks/useAuroraForecastRun.js';
import { ignoreHeldKey } from '../utils/paidRuns.js';

/** Rough cost estimate per Claude call in USD (Haiku model). */
const COST_PER_NIGHT_USD = 0.01;

/** One night's row: a checkbox, the night's name and marks, and what NOAA expects. */
function NightRow({ night, selected, simulated, onToggle }) {
  const isRecommended = night.recommended;
  return (
    <label
      data-testid={`night-row-${night.date}`}
      className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
        selected
          ? isRecommended
            ? 'bg-astro/15 border-astro/50'
            : 'bg-line/30 border-edge'
          : 'bg-bg border-edge hover:bg-line/20'
      }`}
    >
      <input
        type="checkbox"
        checked={selected}
        onChange={() => onToggle(night.date)}
        className="mt-0.5 accent-astro"
        data-testid={`night-checkbox-${night.date}`}
      />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`text-sm font-medium ${isRecommended ? 'text-astro-bright' : 'text-ink'}`}>
            {night.label}
          </span>
          {night.gScale && (
            <span className="px-1.5 py-0.5 text-xs font-medium rounded bg-astro/25 text-astro-bright border border-astro/40">
              {night.gScale}
            </span>
          )}
          {simulated && (
            <span
              className="px-1.5 py-0.5 text-xs font-medium rounded bg-caution/15 text-caution border border-caution/40"
              title="Using simulated geomagnetic data"
            >
              🧪 SIM
            </span>
          )}
        </div>
        <p className={`text-xs mt-0.5 ${isRecommended ? 'text-astro' : 'text-ink-3'}`}>
          {night.summary}
          {night.eligibleLocations > 0 && (
            <span className="ml-2 text-ink-3">
              · {night.eligibleLocations} location{night.eligibleLocations !== 1 ? 's' : ''}
            </span>
          )}
        </p>
        {!isRecommended && !simulated && (
          <p className="text-xs text-ink-3/60 mt-0.5">Not recommended — quiet conditions</p>
        )}
      </div>
    </label>
  );
}

NightRow.propTypes = {
  night: PropTypes.shape({
    date: PropTypes.string.isRequired,
    label: PropTypes.string,
    gScale: PropTypes.string,
    recommended: PropTypes.bool,
    summary: PropTypes.string,
    eligibleLocations: PropTypes.number,
  }).isRequired,
  selected: PropTypes.bool.isRequired,
  simulated: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
};

/** The dialog's footer: the selection and its estimated cost, Cancel and Run. */
function ForecastFooter({ selectedCount, running, onClose, onRun }) {
  const estimatedCost = selectedCount > 0
    ? `~$${(selectedCount * COST_PER_NIGHT_USD).toFixed(2)}`
    : null;
  return (
    <div className="px-5 py-4 border-t border-line flex items-center justify-between gap-3">
      <div className="text-xs text-ink-3">
        {selectedCount === 0 ? (
          <span>No nights selected</span>
        ) : (
          <span data-testid="aurora-modal-cost">
            {selectedCount} night{selectedCount !== 1 ? 's' : ''} selected · Est. cost: {estimatedCost}
          </span>
        )}
      </div>
      <div className="flex gap-2">
        <button
          onClick={onClose}
          disabled={running}
          className="px-4 py-1.5 text-sm border border-edge text-ink-2 rounded-lg hover:bg-line/30 transition-colors disabled:opacity-50"
          data-testid="aurora-modal-cancel"
        >
          Cancel
        </button>
        {/* aria-disabled while running: a disabled button would drop the focus to the page. */}
        <button
          onClick={onRun}
          onKeyDown={ignoreHeldKey}
          disabled={selectedCount === 0}
          aria-disabled={running || undefined}
          className="px-4 py-1.5 text-sm font-medium bg-astro hover:bg-astro-bright text-on-ink rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:cursor-not-allowed"
          data-testid="aurora-modal-run"
        >
          {running ? '⟳ Running…' : 'Run Forecast'}
        </button>
      </div>
    </div>
  );
}

ForecastFooter.propTypes = {
  selectedCount: PropTypes.number.isRequired,
  running: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onRun: PropTypes.func.isRequired,
};

/**
 * Night selector modal for manual aurora forecast runs.
 *
 * Loads the 3-night Kp preview from the server, pre-selects recommended nights
 * (Kp ≥ threshold), and lets the user choose which nights to generate forecasts for.
 * Shows an estimated Claude API cost before the user commits.
 *
 * @param {function} onClose  - called when the user cancels or after a successful run
 * @param {function} onComplete - called with the run response after a successful run
 */
function AuroraForecastModal({ onClose, onComplete }) {
  const {
    preview, selectedNights, loading, running, error, toggleNight, handleRun,
  } = useAuroraForecastRun({ onClose, onComplete });

  return (
    <Modal
      label="Aurora forecast night selector"
      onClose={onClose}
      // Back cancels, as Cancel does; while a run is in flight Cancel is disabled, so Back is absorbed too, and a
      // press on the scrim closes nothing.
      back={running ? 'block' : 'cancel'}
      closeOnBackdrop={!running}
      bare
      data-testid="aurora-forecast-modal"
    >
      <div className="relative w-full max-w-md bg-surface border border-line rounded-xl shadow-2xl z-10">
        {/* Header */}
        <div className="px-5 py-4 border-b border-line">
          <h2 className="text-base font-semibold text-ink">🌌 Aurora Forecast Run</h2>
          <p className="text-xs text-ink-3 mt-1">
            Select which nights to generate aurora forecasts. Each night uses one Claude API call.
          </p>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-3 min-h-[160px]">
          {loading && (
            <p className="text-sm text-ink-3 text-center py-6">
              Loading forecast preview…
            </p>
          )}
          {error && !loading && (
            <p className="text-sm text-danger" data-testid="aurora-modal-error">{error}</p>
          )}
          {!loading && preview && preview.nights.map((night) => (
            <NightRow
              key={night.date}
              night={night}
              selected={selectedNights.has(night.date)}
              simulated={preview.simulated === true}
              onToggle={toggleNight}
            />
          ))}
          {!loading && preview?.simulated && (
            <p className="text-xs text-caution bg-caution/10 border border-caution/30 rounded px-3 py-2">
              ⚠️ Using simulated geomagnetic data. Weather and lunar data are real.
            </p>
          )}
        </div>

        {/* Footer */}
        <ForecastFooter
          selectedCount={selectedNights.size}
          running={running}
          onClose={onClose}
          onRun={handleRun}
        />
      </div>
    </Modal>
  );
}

AuroraForecastModal.propTypes = {
  onClose: PropTypes.func.isRequired,
  onComplete: PropTypes.func.isRequired,
};

export default AuroraForecastModal;
