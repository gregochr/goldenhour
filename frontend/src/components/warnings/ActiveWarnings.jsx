import PropTypes from 'prop-types';
import { sectionLabelClass } from '../users/userFormClasses.js';
import { formatInstant } from './warningsAdminShared.js';

/**
 * Every warning in force, simulated ones included, with how many enabled places each covers.
 */
export default function ActiveWarnings({ warnings }) {
  const active = warnings ?? [];
  return (
    <section aria-labelledby="warnings-admin-active" className="flex flex-col gap-2">
      <h3 id="warnings-admin-active" className={sectionLabelClass}>Warnings in force ({active.length})</h3>
      {active.length === 0 ? (
        <p className="text-sm text-ink-2" data-testid="warnings-admin-active-none">
          No warning is in force.
        </p>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="warnings-admin-active-list">
          {active.map((w) => (
            <li
              key={`${w.warningId}-${w.warningVersion}`}
              className="rounded border border-line p-3 text-sm text-ink"
              data-testid={`warnings-admin-warning-${w.warningId}`}
            >
              <p className="font-semibold">
                <span className="tabular-nums">{w.warningId}</span> v{w.warningVersion} · {w.level}
                {w.simulated && <span className="ml-2 text-caution">Simulated</span>}
                {w.upgradedFrom && (
                  <span className="ml-2 text-caution">Upgraded from {w.upgradedFrom}</span>
                )}
              </p>
              <p className="text-ink-2">{(w.weatherTypes ?? []).join(', ') || '—'}</p>
              {w.headline && <p>{w.headline}</p>}
              <p className="text-xs text-ink-3">
                Until {formatInstant(w.validTo) ?? '—'} · covers {(w.locationIds ?? []).length} enabled
                {' '}{(w.locationIds ?? []).length === 1 ? 'place' : 'places'}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

ActiveWarnings.propTypes = {
  warnings: PropTypes.arrayOf(PropTypes.shape({
    warningId: PropTypes.string,
    warningVersion: PropTypes.string,
    level: PropTypes.string,
    simulated: PropTypes.bool,
    upgradedFrom: PropTypes.string,
    weatherTypes: PropTypes.arrayOf(PropTypes.string),
    headline: PropTypes.string,
    validTo: PropTypes.string,
    locationIds: PropTypes.arrayOf(PropTypes.number),
  })),
};
