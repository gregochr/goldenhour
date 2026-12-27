import PropTypes from 'prop-types';
import {
  batchDescriptionFor, costFor, formatMoney, isBatchTab, modelInfoFor, TAB_DESCRIPTIONS, UNKNOWN,
} from './modelConfig.js';

/** Formats a token rate (USD per million tokens) in the served display currency. */
function formatRate(usdPerMtok, gbpPerUsd) {
  const value = gbpPerUsd ? usdPerMtok * gbpPerUsd : usdPerMtok;
  return `${gbpPerUsd ? '£' : '$'}${Number(value.toFixed(3))}`;
}

/** The words on a card's switch button. */
function switchLabel(isActive, switching, name) {
  if (isActive) return 'Active';
  if (switching) return 'Switching...';
  return `Switch to ${name}`;
}

/**
 * One model on one run type: what it is, what it costs and the button that makes it the active one.
 *
 * @param {object} props
 * @param {string} props.model - EvaluationModel enum name
 * @param {string} props.activeTab - the run type the card belongs to
 * @param {boolean} props.isActive - whether the model is the run type's active one
 * @param {boolean} props.switching - whether a switch is being saved
 * @param {object} [props.profile] - the run type's served cost profile
 * @param {object} [props.rates] - the model's token rates
 * @param {number|null} props.gbpPerUsd - the served GBP per USD rate, or null
 * @param {Function} props.onSwitch - makes the model active for a run type
 */
export default function ModelCard({ model, activeTab, isActive, switching, profile, rates, gbpPerUsd, onSwitch }) {
  const info = modelInfoFor(model);
  const cost = costFor(profile, model);

  return (
    <div
      className={`card border-2 transition-colors ${
        isActive
          ? 'border-on bg-on/5'
          : 'border-edge hover:border-ink-3'
      }`}
    >
      <div className="flex items-start justify-between mb-3">
        <div>
          <h3 className="text-lg font-semibold text-ink">{info.name}</h3>
        </div>
        {isActive && (
          <span className="text-xs bg-ok/30 text-ok px-2 py-1 rounded">
            Active
          </span>
        )}
      </div>

      <p className="text-sm text-ink-2 mb-3">
        {isBatchTab(activeTab)
          ? batchDescriptionFor(model)
          : TAB_DESCRIPTIONS[activeTab]}
      </p>

      <div className="space-y-2 mb-4 text-sm text-ink-2">
        <div data-testid={`card-cost-${model}`}>
          <span className="font-medium">Cost:</span>{' '}
          {cost ? (
            <span className="text-ink">
              ~{formatMoney(cost.usdPerCall, gbpPerUsd)} per {isBatchTab(activeTab) ? 'request' : 'call'}
              <span className="text-ink-3 font-normal"> ({cost.source})</span>
            </span>
          ) : (
            <span className="text-ink">{UNKNOWN.toLowerCase()}</span>
          )}
        </div>
        <div>
          <span className="font-medium">Speed:</span> {info.speed}
        </div>
        <div className="text-xs opacity-70" data-testid={`card-rates-${model}`}>
          Token rates:{' '}
          {rates
            ? `${formatRate(rates.inputUsdPerMtok, gbpPerUsd)}/MTok in, ${formatRate(rates.outputUsdPerMtok, gbpPerUsd)}/MTok out`
            : UNKNOWN.toLowerCase()}
        </div>
      </div>

      <button
        onClick={() => void onSwitch(activeTab, model)}
        // Not `disabled`, which drops the focus of the button just pressed (`utils/busyButton.js`); a press on the active
        // model, or while one is saving, is refused by the switch itself (`useModelConfig`).
        aria-disabled={isActive || switching || undefined}
        className={`w-full py-2 px-3 rounded-lg text-sm font-medium transition-colors max-[639px]:min-h-11 ${
          isActive
            ? 'bg-line text-ink-3 cursor-default'
            : 'bg-on hover:bg-on-hover text-on-ink aria-disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:hover:bg-on'
        }`}
        data-testid={`switch-${activeTab}-${model}`}
      >
        {switchLabel(isActive, switching, info.name)}
      </button>
    </div>
  );
}

ModelCard.propTypes = {
  model: PropTypes.string.isRequired,
  activeTab: PropTypes.string.isRequired,
  isActive: PropTypes.bool.isRequired,
  switching: PropTypes.bool.isRequired,
  profile: PropTypes.object,
  rates: PropTypes.shape({
    inputUsdPerMtok: PropTypes.number,
    outputUsdPerMtok: PropTypes.number,
  }),
  gbpPerUsd: PropTypes.number,
  onSwitch: PropTypes.func.isRequired,
};
