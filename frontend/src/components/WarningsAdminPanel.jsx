import { useLayoutEffect, useRef } from 'react';
import useSimulatedWarningActions from '../hooks/useSimulatedWarningActions.js';
import useWarningsStatus from '../hooks/useWarningsStatus.js';
import { sectionLabelClass } from './users/userFormClasses.js';
import ActiveWarnings from './warnings/ActiveWarnings.jsx';
import IngestSection from './warnings/IngestSection.jsx';
import SimulateWarningForm from './warnings/SimulateWarningForm.jsx';
import { BUTTON_CLASS } from './warnings/warningsAdminShared.js';

/**
 * Operations: the Met Office weather-warnings ingest, read only, plus a form that inserts a clearly simulated
 * warning and a button that removes the simulated ones. "Last checked" is an Operations-only detail (docs/engineering/weather-warnings-plan.md); no user surface
 * shows it. Reads the real clock only to format what the server sent. The endpoint answers 403 to a non-admin, so
 * nothing is hidden here by UI alone.
 */
export default function WarningsAdminPanel() {
  const rootRef = useRef(null);
  const { status, error, load, heldFocus } = useWarningsStatus(rootRef);

  const actions = useSimulatedWarningActions(load);

  // A failed reload takes down the panel, and a Retry that works takes down the Retry: either removes what had focus
  // (a button, or a box Enter was pressed in), so it goes to the button that stands in its place.
  const failed = Boolean(error);
  useLayoutEffect(() => {
    if (!heldFocus.current || (document.activeElement && document.activeElement !== document.body)) return;
    rootRef.current?.querySelector(`[data-testid="warnings-admin-${failed ? 'retry' : 'refresh'}"]`)
      ?.focus({ preventScroll: true });
  }, [failed, heldFocus]);

  // Clearing removes the button that was pressed. Focus goes to the section's heading, not to Simulate: a second
  // Enter, or a held one, on a submit button would create new warnings.
  const hasSimulated = (status?.simulatedVersions ?? 0) > 0;
  useLayoutEffect(() => {
    if (hasSimulated || !heldFocus.current) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    rootRef.current?.querySelector('[data-testid="warnings-simulate-heading"]')?.focus({ preventScroll: true });
  }, [hasSimulated, heldFocus]);

  if (error) {
    return (
      <div ref={rootRef} className="flex flex-col gap-3" data-testid="warnings-admin-panel">
        <p role="alert" className="text-sm text-danger" data-testid="warnings-admin-error">{error}</p>
        <button type="button" className={BUTTON_CLASS} onClick={load} data-testid="warnings-admin-retry">Retry</button>
      </div>
    );
  }
  if (!status) {
    return <p className="text-sm text-ink-3" data-testid="warnings-admin-loading">Loading…</p>;
  }

  const unknown = Object.entries(status.unknownTypes ?? {});

  return (
    <div ref={rootRef} className="flex flex-col gap-6" data-testid="warnings-admin-panel">
      <IngestSection status={status} onRefresh={load} />

      <section aria-labelledby="warnings-admin-unknown" className="flex flex-col gap-2">
        <h3 id="warnings-admin-unknown" className={sectionLabelClass}>Unknown weather types</h3>
        {unknown.length === 0 ? (
          <p className="text-sm text-ink-2" data-testid="warnings-admin-unknown-none">
            None seen since the app started.
          </p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm text-ink" data-testid="warnings-admin-unknown-list">
            {unknown.map(([type, count]) => (
              <li key={type}><span className="tabular-nums">{type}</span> seen {count}</li>
            ))}
          </ul>
        )}
      </section>

      <ActiveWarnings warnings={status.activeWarnings} />

      <SimulateWarningForm {...actions} canClear={hasSimulated} />
    </div>
  );
}
