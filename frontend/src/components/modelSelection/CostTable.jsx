import PropTypes from 'prop-types';
import InfoTip from '../InfoTip.jsx';
import { costFor, formatMoney, isBatchTab, modelInfoFor } from './modelConfig.js';

/** Length of the cost window, used only when a served profile does not carry its own. */
const DEFAULT_WINDOW_DAYS = 30;

/**
 * Formats a number with at most one decimal place: 1 -> "1", 2.33 -> "2.3", 143.4 -> "143".
 *
 * @param {number} n - the number
 * @returns {string} the display text
 */
function compactNumber(n) {
  if (n >= 10) return String(Math.round(n));
  return String(Number(n.toFixed(1)));
}

/**
 * The measured and estimated cost of each model, one row each.
 *
 * @param {object} props
 * @param {object} props.profile - the tab's served cost profile
 * @param {string[]} props.models - the models to list
 * @param {string} props.activeModel - the model currently active on this tab
 * @param {number|null} props.gbpPerUsd - the served GBP per USD rate, or null
 * @param {string} props.unit - what one call is named on this tab
 */
function CostFigures({ profile, models, activeModel, gbpPerUsd, unit }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="cost-table">
        <thead>
          <tr className="text-left text-ink-2 border-b border-line">
            <th className="pb-2 pr-4">Model</th>
            <th className="pb-2 pr-4 text-right">Per {unit}</th>
            <th className="pb-2 pr-4 text-right">Per day</th>
            <th className="pb-2 text-right">Basis</th>
          </tr>
        </thead>
        <tbody>
          {models.map((model) => {
            const cost = costFor(profile, model);
            const isActive = model === activeModel;
            return (
              <tr key={model} className={isActive ? 'text-on' : 'text-ink-2'}>
                <td className="py-1.5 pr-4 font-medium">
                  {modelInfoFor(model).name}
                  {isActive && <span className="text-xs ml-1.5 opacity-60">(active)</span>}
                </td>
                <td className="py-1.5 pr-4 text-right tabular-nums text-xs">
                  {cost ? formatMoney(cost.usdPerCall, gbpPerUsd) : '—'}
                </td>
                <td className="py-1.5 pr-4 text-right tabular-nums text-xs">
                  {cost ? formatMoney(cost.usdPerDay, gbpPerUsd) : '—'}
                </td>
                <td className="py-1.5 text-right text-xs">{cost ? cost.source : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

CostFigures.propTypes = {
  profile: PropTypes.object.isRequired,
  models: PropTypes.arrayOf(PropTypes.string).isRequired,
  activeModel: PropTypes.string.isRequired,
  gbpPerUsd: PropTypes.number,
  unit: PropTypes.string.isRequired,
};

/**
 * The per-model cost table for the active tab, rendered from the served cost profile.
 *
 * @param {object} props
 * @param {string} props.activeTab - the active run type key
 * @param {object} props.costProfiles - the served profiles keyed by run type
 * @param {number|null} props.gbpPerUsd - the served GBP per USD rate, or null
 * @param {string[]} props.models - the models to list
 * @param {string} props.activeModel - the model currently active on this tab
 */
export default function CostTable({ activeTab, costProfiles, gbpPerUsd, models, activeModel }) {
  const batch = isBatchTab(activeTab);
  const unit = batch ? 'request' : 'call';
  const runWord = batch ? 'cycle' : 'run';
  const profile = costProfiles?.[activeTab];
  const hasProfiles = !!costProfiles && Object.keys(costProfiles).length > 0;
  const unavailable = !hasProfiles || !profile;
  const empty = !unavailable && !(profile.runsPerDay > 0);

  let body;
  if (unavailable) {
    body = <p className="text-sm text-ink-2" data-testid="cost-table-unavailable">Cost figures unavailable</p>;
  } else if (empty) {
    body = (
      <p className="text-sm text-ink-2" data-testid="cost-table-empty">
        No calls in the last {profile?.windowDays ?? DEFAULT_WINDOW_DAYS} days
      </p>
    );
  } else {
    const perRun = profile.callsPerRun;
    body = (
      <>
        <p className="text-xs text-ink-2 mb-3" data-testid="cost-table-summary">
          {compactNumber(profile.runsPerDay)} {runWord}s a day,{' '}
          {compactNumber(perRun)} {compactNumber(perRun) === '1' ? unit : `${unit}s`} per {runWord}, last{' '}
          {profile.windowDays} days
        </p>
        <CostFigures profile={profile} models={models} activeModel={activeModel} gbpPerUsd={gbpPerUsd} unit={unit} />
      </>
    );
  }

  return (
    <div className="card border border-line" data-testid="cost-table-card">
      <h3 className="font-semibold text-ink mb-1">
        Cost
        <InfoTip text="Measured figures come from the calls that ran in the window. Estimates price the same token counts at that model's rates, ignoring tokeniser and thinking differences (Haiku 5.5 counts about 30% more tokens)." />
      </h3>
      {body}
      <p className="text-xs text-ink-3 mt-3" data-testid="cost-footnote">
        Costs are calculated from logged token counts at the configured prices.
        {batch && (
          <>
            {' '}Includes the Batch API discount and prompt caching. The cache-priming call is not logged, so it
            is not included.
          </>
        )}
        {activeTab === 'AURORA_EVALUATION' && (
          <>
            {' '}A refused or truncated synchronous aurora call is logged at zero cost though it was billed, and
            admin aurora runs for a chosen night and the aurora gloss log nothing, so these figures understate.
          </>
        )}
      </p>
    </div>
  );
}

CostTable.propTypes = {
  activeTab: PropTypes.string.isRequired,
  costProfiles: PropTypes.object,
  gbpPerUsd: PropTypes.number,
  models: PropTypes.arrayOf(PropTypes.string).isRequired,
  activeModel: PropTypes.string.isRequired,
};
