import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getWarningsStatus } from '../api/warningsAdminApi.js';
import useSimulateWarning from '../hooks/useSimulateWarning.js';
import { sectionLabelClass } from './users/userFormClasses.js';
import ActiveWarnings from './warnings/ActiveWarnings.jsx';
import IngestSection from './warnings/IngestSection.jsx';
import SimulateWarningForm from './warnings/SimulateWarningForm.jsx';
import { BUTTON_CLASS } from './warnings/warningsAdminShared.js';

/**
 * Operations: the Met Office weather-warnings ingest, read only, plus a form that inserts a clearly simulated
 * warning. "Last checked" is an Operations-only detail (docs/engineering/weather-warnings-plan.md); no user surface
 * shows it. Reads the real clock only to format what the server sent. The endpoint answers 403 to a non-admin, so
 * nothing is hidden here by UI alone.
 */
export default function WarningsAdminPanel() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);

  const rootRef = useRef(null);
  const heldFocus = useRef(false);

  const load = useCallback(async () => {
    // Asked just before the answer is put in place: the reader may have moved since the press.
    const holdFocus = () => { heldFocus.current = rootRef.current?.contains(document.activeElement) === true; };
    try {
      const next = await getWarningsStatus();
      holdFocus();
      setStatus(next);
      setError(null);
    } catch {
      holdFocus();
      setError('Failed to load the warnings status');
    }
  }, []);

  useEffect(() => {
    getWarningsStatus()
      .then(setStatus)
      .catch(() => setError('Failed to load the warnings status'));
  }, []);

  const { form, setField, submit, busy, formError, created } = useSimulateWarning(load);

  // A failed reload takes down the panel, and a Retry that works takes down the Retry: either removes what had focus
  // (a button, or a box Enter was pressed in), so it goes to the button that stands in its place.
  const failed = Boolean(error);
  useLayoutEffect(() => {
    if (!heldFocus.current || (document.activeElement && document.activeElement !== document.body)) return;
    rootRef.current?.querySelector(`[data-testid="warnings-admin-${failed ? 'retry' : 'refresh'}"]`)
      ?.focus({ preventScroll: true });
  }, [failed]);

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

      <SimulateWarningForm
        form={form}
        setField={setField}
        onSubmit={submit}
        busy={busy}
        formError={formError}
        created={created}
      />
    </div>
  );
}
