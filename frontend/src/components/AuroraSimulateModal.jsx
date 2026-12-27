import React, { useState } from 'react';
import PropTypes from 'prop-types';
import Modal from './shared/Modal.jsx';
import { simulateAurora, clearSimulation } from '../api/auroraApi';

const PRESETS = [
  { label: 'Moderate G2', kp: 6.0, ovationProbability: 30, bzNanoTesla: -8.0, gScale: 'G2' },
  { label: 'Strong G3', kp: 7.0, ovationProbability: 45, bzNanoTesla: -12.0, gScale: 'G3' },
  { label: 'Extreme G5', kp: 9.0, ovationProbability: 80, bzNanoTesla: -25.0, gScale: 'G5' },
];

const G_SCALE_OPTIONS = ['', 'G1', 'G2', 'G3', 'G4', 'G5'];

/** The dialog's form and its two requests. A busy flag clears only on failure: success closes the dialog. */
function useAuroraSimulation({ onClose, onSuccess }) {
  const [form, setForm] = useState({ kp: 7.0, ovationProbability: 45, bzNanoTesla: -12.0, gScale: 'G3' });
  const [submitting, setSubmitting] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState(null);

  function applyPreset(preset) {
    setForm({ kp: preset.kp, ovationProbability: preset.ovationProbability, bzNanoTesla: preset.bzNanoTesla, gScale: preset.gScale });
  }

  function handleChange(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function handleSimulate() {
    setSubmitting(true);
    setError(null);
    try {
      await simulateAurora({
        kp: Number.parseFloat(form.kp),
        ovationProbability: Number.parseFloat(form.ovationProbability),
        bzNanoTesla: Number.parseFloat(form.bzNanoTesla),
        gScale: form.gScale || null,
      });
      onSuccess('Simulation activated. The aurora banner will appear shortly.');
      onClose();
    } catch {
      setError('Failed to activate simulation. Check the server logs.');
      setSubmitting(false);
    }
  }

  async function handleClear() {
    setClearing(true);
    setError(null);
    try {
      await clearSimulation();
      onSuccess('Simulation cleared.');
      onClose();
    } catch {
      setError('Failed to clear simulation.');
      setClearing(false);
    }
  }

  return { form, submitting, clearing, error, applyPreset, handleChange, handleSimulate, handleClear };
}

/** One labelled number input. An unset {@code min} or {@code max} leaves the attribute off. */
function NumberField({ label, value, min, max, step, testId, onChange }) {
  return (
    <div>
      <label className="block text-xs text-ink-3 mb-1">
        {label}
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full bg-bg border border-edge rounded px-2 py-1.5 text-sm text-ink focus:outline-hidden focus:border-focus max-[639px]:min-h-11"
          data-testid={testId}
        />
      </label>
    </div>
  );
}

NumberField.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.oneOfType([PropTypes.number, PropTypes.string]).isRequired,
  min: PropTypes.string,
  max: PropTypes.string,
  step: PropTypes.string.isRequired,
  testId: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
};

/** The quick presets and the four values they set. */
function SimulateFields({ form, onPreset, onChange }) {
  return (
    <>
      {/* Presets */}
      <div>
        <p className="text-xs text-ink-3 mb-2">Quick presets:</p>
        <div className="flex gap-2 flex-wrap">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              onClick={() => onPreset(p)}
              className="px-2.5 py-1 text-xs border border-astro/50 bg-astro/10 text-astro-bright rounded hover:bg-astro/20 transition-colors max-[639px]:min-h-11"
              data-testid={`simulate-preset-${p.gScale}`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Form fields */}
      <div className="grid grid-cols-2 gap-3">
        <NumberField
          label="Kp index"
          value={form.kp}
          min="0"
          max="9"
          step="0.5"
          testId="simulate-kp"
          onChange={(value) => onChange('kp', value)}
        />
        <NumberField
          label="OVATION 55°N (%)"
          value={form.ovationProbability}
          min="0"
          max="100"
          step="1"
          testId="simulate-ovation"
          onChange={(value) => onChange('ovationProbability', value)}
        />
        <NumberField
          label="Solar wind Bz (nT)"
          value={form.bzNanoTesla}
          step="0.5"
          testId="simulate-bz"
          onChange={(value) => onChange('bzNanoTesla', value)}
        />
        <div>
          <label className="block text-xs text-ink-3 mb-1">
            G-Scale
            <select
              value={form.gScale}
              onChange={(e) => onChange('gScale', e.target.value)}
              className="w-full bg-bg border border-edge rounded px-2 py-1.5 text-sm text-ink focus:outline-hidden focus:border-focus max-[639px]:min-h-11"
              data-testid="simulate-gscale"
            >
              {G_SCALE_OPTIONS.map((g) => (
                <option key={g} value={g}>{g || '—'}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </>
  );
}

SimulateFields.propTypes = {
  form: PropTypes.shape({
    kp: PropTypes.oneOfType([PropTypes.number, PropTypes.string]).isRequired,
    ovationProbability: PropTypes.oneOfType([PropTypes.number, PropTypes.string]).isRequired,
    bzNanoTesla: PropTypes.oneOfType([PropTypes.number, PropTypes.string]).isRequired,
    gScale: PropTypes.string.isRequired,
  }).isRequired,
  onPreset: PropTypes.func.isRequired,
  onChange: PropTypes.func.isRequired,
};

/** The dialog's footer: Clear Simulation while one is active, then Cancel and Simulate. */
function SimulateFooter({ isActive, submitting, clearing, onClear, onClose, onSimulate }) {
  return (
    <div className="px-5 py-4 border-t border-line flex items-center justify-between gap-3">
      <div>
        {isActive && (
          <button
            onClick={onClear}
            disabled={clearing || submitting}
            className="px-3 py-1.5 text-xs border border-caution/50 bg-caution/10 text-caution rounded-lg hover:bg-caution/20 transition-colors disabled:opacity-50 max-[639px]:min-h-11"
            data-testid="simulate-clear-btn"
          >
            {clearing ? 'Clearing…' : 'Clear Simulation'}
          </button>
        )}
      </div>
      <div className="flex gap-2">
        <button
          onClick={onClose}
          disabled={submitting || clearing}
          className="px-4 py-1.5 text-sm border border-edge text-ink-2 rounded-lg hover:bg-line/30 transition-colors disabled:opacity-50 max-[639px]:min-h-11"
          data-testid="simulate-cancel-btn"
        >
          Cancel
        </button>
        <button
          onClick={onSimulate}
          disabled={submitting || clearing}
          className="px-4 py-1.5 text-sm font-medium bg-astro hover:bg-astro-bright text-on-ink rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed max-[639px]:min-h-11"
          data-testid="simulate-submit-btn"
        >
          {submitting ? 'Activating…' : 'Simulate'}
        </button>
      </div>
    </div>
  );
}

SimulateFooter.propTypes = {
  isActive: PropTypes.bool.isRequired,
  submitting: PropTypes.bool.isRequired,
  clearing: PropTypes.bool.isRequired,
  onClear: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  onSimulate: PropTypes.func.isRequired,
};

/**
 * Admin-only modal for injecting a simulated aurora event into the state machine.
 *
 * Activating a simulation puts the aurora banner and forecast-run UI into the
 * "active" state using fake NOAA values. No Claude API calls are made until the
 * admin explicitly runs a Forecast Run via the Forecast Runs panel.
 *
 * @param {boolean}  isActive  - whether a simulation is currently active
 * @param {function} onClose   - called when the user dismisses the modal
 * @param {function} onSuccess - called after a successful simulate or clear action
 */
function AuroraSimulateModal({ isActive, onClose, onSuccess }) {
  const {
    form, submitting, clearing, error, applyPreset, handleChange, handleSimulate, handleClear,
  } = useAuroraSimulation({ onClose, onSuccess });

  return (
    <Modal
      label="Aurora simulation controls"
      onClose={onClose}
      // Back cancels, as Cancel does; absorbed while its own Cancel is disabled.
      back={submitting || clearing ? 'block' : 'cancel'}
      closeOnBackdrop={!(submitting || clearing)}
      bare
      data-testid="aurora-simulate-modal"
    >
      {/* Modal panel */}
      <div className="relative w-full max-w-md bg-surface border border-line rounded-xl shadow-2xl z-10">
        {/* Header */}
        <div className="px-5 py-4 border-b border-line">
          <h2 className="text-base font-semibold text-ink">🧪 Simulate Aurora Event</h2>
          <p className="text-xs text-ink-3 mt-1">
            Admin only. Injects fake NOAA data to test the aurora UI end-to-end.
          </p>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-4">
          <SimulateFields form={form} onPreset={applyPreset} onChange={handleChange} />

          {/* Disclaimer */}
          <p className="text-xs text-ink-3 bg-bg border border-line rounded px-3 py-2">
            This activates the aurora banner and enables the Aurora forecast type. No Claude API
            calls are made until you manually run a Forecast Run.
          </p>

          {error && (
            <p className="text-xs text-danger" data-testid="simulate-error">{error}</p>
          )}
        </div>

        {/* Footer */}
        <SimulateFooter
          isActive={isActive}
          submitting={submitting}
          clearing={clearing}
          onClear={handleClear}
          onClose={onClose}
          onSimulate={handleSimulate}
        />
      </div>
    </Modal>
  );
}

AuroraSimulateModal.propTypes = {
  isActive: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func.isRequired,
};

export default AuroraSimulateModal;
