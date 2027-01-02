import React from 'react';
import PropTypes from 'prop-types';
import { formatInstantUk } from '../../utils/conversions.js';

/** Maps backend service keys to display labels. */
const SERVICE_LABELS = {
  openMeteo: 'Open-Meteo',
  tideCheck: 'WorldTides',
  claudeApi: 'Claude API',
};

/**
 * The per-service badge ink, which is NOT the overall status: a service row reports UP, DOWN,
 * DEGRADED or UNKNOWN independently of the pill above it.
 */
const MASTHEAD_BADGE_INK = {
  UP: 'var(--color-ok)',
  DOWN: 'var(--color-danger)',
  DEGRADED: 'var(--color-caution)',
  UNKNOWN: 'var(--color-caution)',
};

/**
 * Formats a duration in milliseconds to a human-readable string.
 * e.g. 135 min → "2h 15m", 45 min → "45m", 30 sec → "<1m"
 *
 * @param {number} ms duration in milliseconds
 * @returns {string}
 */
function formatDuration(ms) {
  const totalMinutes = Math.floor(ms / 60000);
  if (totalMinutes < 1) return '<1m';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

// Muted fails AA at this size and this project has corrected that five times already — see the
// masthead note in `WindowFirstShell` (it was the rail footer's until M3 deleted that row).
// Measured on the running app at 10px on
// `--color-bg`: muted 3.55:1, secondary 7.09:1. The masthead panel is 10.5px, so it takes
// secondary throughout and gets its hierarchy from position and weight instead of from a grey
// nobody can read.
const QUIET_INK = 'text-ink-2';
const PANEL_EDGE = 'border-line';

/**
 * The build line: the commit, marked when dirty, on its branch when there is one.
 *
 * @param {?object} build the build info
 * @returns {?string} the line, or null without a commit
 */
function buildLine(build) {
  if (!build?.commitId) return null;
  const dirty = build.dirty ? ' (dirty)' : '';
  const branch = build.branch ? ` on ${build.branch}` : '';
  return `${build.commitId}${dirty}${branch}`;
}

/**
 * How long ago this session logged in.
 *
 * <p>A snapshot of elapsed time, recomputed on each render of the popup; a live clock is unnecessary for a coarse
 * "logged in X ago" label.
 *
 * @param {?object} session the session info
 * @returns {?string} the duration, or null without a login time
 */
function loginAge(session) {
  return session?.loginTime ? formatDuration(Date.now() - new Date(session.loginTime).getTime()) : null;
}

/**
 * The backend's start day and time.
 *
 * @param {?string} startedAt backend instant
 * @returns {?string} "01 Apr 01:00", or null
 */
function startedLine(startedAt) {
  const day = formatInstantUk(startedAt, { day: '2-digit', month: 'short' });
  return day ? `${day} ${formatInstantUk(startedAt, { hour: '2-digit', minute: '2-digit', hour12: false })}` : null;
}

/**
 * Small coloured status badge (UP/DOWN/UNKNOWN).
 */
function StatusBadge({ status }) {
  // An unknown string is not silently neutral-inked: it falls to secondary, which is the same
  // treatment the arm's AWAITING badge takes for "no verdict yet".
  const ink = MASTHEAD_BADGE_INK[status] ?? 'var(--color-ink-2)';
  return <span className="font-medium" style={{ color: ink }}>{status}</span>;
}

StatusBadge.propTypes = {
  status: PropTypes.string.isRequired,
};

/**
 * The service probes, one row each.
 *
 * @param {object} props
 * @param {?object} props.services probes by key
 * @returns {?JSX.Element} the block, or nothing when there are none
 */
function HealthServices({ services }) {
  const serviceEntries = services ? Object.entries(services) : [];
  if (serviceEntries.length === 0) return null;
  return (
    <div className={`px-3 py-2 border-b ${PANEL_EDGE} space-y-1.5`} data-testid="health-services">
      {serviceEntries.map(([key, svc]) => (
        <div key={key} className="flex flex-wrap items-center justify-between" data-testid={`health-service-${key}`}>
          <span className="text-ink-2">{SERVICE_LABELS[key] || key}</span>
          <span className="flex items-center gap-2">
            {svc.latencyMs != null && (
              <span className={QUIET_INK}>{svc.latencyMs}ms</span>
            )}
            <StatusBadge status={svc.status} />
          </span>
        </div>
      ))}
    </div>
  );
}

HealthServices.propTypes = {
  services: PropTypes.objectOf(PropTypes.shape({
    status: PropTypes.string,
    detail: PropTypes.string,
    latencyMs: PropTypes.number,
  })),
};

/**
 * The expanded diagnostic panel: the overall status, then version, database, services, build, session and probe time.
 *
 * @param {object} props
 * @param {{current: ?HTMLElement}} props.panelRef the panel element, for the outside-press test
 * @param {{top: number, right: number}} props.position fixed placement
 * @param {string} props.label the resolved status word
 * @param {object} props.tone the status tone for that word
 * @param {?string} props.version the release version, or null
 */
export default function HealthPanel({
  panelRef, position, label, tone, version, degraded, checkedAt, build, services, database, session, startedAt,
}) {
  // All three timestamps in this popup read the UK clock. `commitTime` and `startedAt` are backend
  // instants and were being rendered in the reader's zone; `checkedAt` is the browser's own probe
  // time and was not wrong on its own — but leaving it alone would have put two clocks side by side
  // under one heading, which is a harder thing to read than either being uniformly off.
  const timeStr = formatInstantUk(checkedAt, {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
  const buildStr = buildLine(build);
  const buildTimeStr = formatInstantUk(build?.commitTime, {
    year: 'numeric', month: 'short', day: 'numeric',
  });
  const loginAgo = loginAge(session);
  const startedAtStr = startedLine(startedAt);

  return (
    <div
      ref={panelRef}
      // Never wider than the screen (`w-72` is rem, so it doubles with the text size). Where it is also taller than
      // what is under its trigger, the hook caps it and it scrolls.
      style={{ top: position.top, right: position.right, ...position.scroll }}
      // The arm's own floating-panel shell — `.wf-peek`'s surface, edge and shadow. A popover
      // that kept the frame's background would read as part of the page it is covering.
      className="fixed z-[9999] w-72 max-w-[calc(100vw-2rem)] break-words rounded-lg border border-line bg-chip shadow-xl tabular-nums text-meta"
      data-testid="health-panel"
      id="health-panel"
    >
      {/* Overall status */}
      <div
        className={`flex flex-wrap items-center gap-2 px-3 py-2.5 rounded-t-lg border-b ${PANEL_EDGE} font-medium`}
        style={{ backgroundColor: tone.fill, color: tone.ink }}
      >
        <span
          className="w-1.5 h-1.5 rounded-full flex-shrink-0"
          style={{ backgroundColor: tone.dot }}
        />
        <span>{label}</span>
        {degraded?.length > 0 && (
          <span className={`ml-auto min-w-0 font-normal ${QUIET_INK}`}>{degraded.join(', ')}</span>
        )}
      </div>

      {/* Version and backend start time */}
      {(version || startedAtStr) && (
        <div className={`px-3 py-2 border-b ${PANEL_EDGE}`}>
          {version && (
            <div className={QUIET_INK} data-testid="health-version">Version {version}</div>
          )}
          {startedAtStr && (
            <div className={QUIET_INK} data-testid="health-started-at">Backend started {startedAtStr}</div>
          )}
        </div>
      )}

      {/* Database */}
      {database && (
        <div className={`px-3 py-2 border-b ${PANEL_EDGE}`} data-testid="health-database-row">
          <div className="flex flex-wrap items-center justify-between">
            <span className="text-ink-2">Database</span>
            <StatusBadge status={database.status} />
          </div>
        </div>
      )}

      {/* Services */}
      <HealthServices services={services} />

      {/* Build info */}
      {buildStr && (
        <div className={`px-3 py-2 border-b ${PANEL_EDGE} ${QUIET_INK}`} data-testid="health-build">
          <div>{buildStr}</div>
          {buildTimeStr && <div>Built {buildTimeStr}</div>}
        </div>
      )}

      {/* Session */}
      {session && (
        <div className={`px-3 py-2 border-b ${PANEL_EDGE} ${QUIET_INK}`} data-testid="health-session">
          <div>{session.username} ({session.role})</div>
          {loginAgo && <div>Logged in {loginAgo} ago</div>}
        </div>
      )}

      {/* Last checked */}
      {timeStr && (
        <div className={`px-3 py-2 ${QUIET_INK}`} data-testid="health-checked-at">
          Last checked {timeStr}
        </div>
      )}
    </div>
  );
}

HealthPanel.propTypes = {
  panelRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  position: PropTypes.shape({
    top: PropTypes.number,
    right: PropTypes.number,
    scroll: PropTypes.shape({ maxHeight: PropTypes.number, overflowY: PropTypes.string }),
  }).isRequired,
  label: PropTypes.string.isRequired,
  tone: PropTypes.shape({ dot: PropTypes.string, fill: PropTypes.string, ink: PropTypes.string }).isRequired,
  version: PropTypes.string,
  degraded: PropTypes.arrayOf(PropTypes.string),
  checkedAt: PropTypes.instanceOf(Date),
  build: PropTypes.shape({
    commitId: PropTypes.string,
    branch: PropTypes.string,
    commitTime: PropTypes.string,
    dirty: PropTypes.bool,
  }),
  services: PropTypes.objectOf(PropTypes.object),
  database: PropTypes.shape({ status: PropTypes.string }),
  session: PropTypes.shape({
    username: PropTypes.string,
    role: PropTypes.string,
    loginTime: PropTypes.string,
  }),
  startedAt: PropTypes.string,
};
