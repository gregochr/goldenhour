import React, { useState, useRef, useEffect, useCallback } from 'react';
import PropTypes from 'prop-types';
import { formatInstantUk } from '../utils/conversions.js';

/** Maps backend service keys to display labels. */
const SERVICE_LABELS = {
  openMeteo: 'Open-Meteo',
  tideCheck: 'WorldTides',
  claudeApi: 'Claude API',
};

/**
 * The expanded panel's width in pixels — the `w-72` on its own element, restated because the
 * position is computed before the panel exists in the DOM and so cannot be measured. Keep the two
 * in step.
 */
const PANEL_WIDTH_PX = 288;
/** Minimum gap the panel keeps from either viewport edge. */
const PANEL_VIEWPORT_MARGIN_PX = 8;

/**
 * This component's tones: the status vocabulary (`ok`, `caution`, `danger`), never a forecast verdict.
 *
 * <p>A fill at 12-14% of the hue, a border at 40-50%, and the same token as the word (each clears 4.5:1 on
 * `--color-surface`, and the pill's own tint barely moves it). The masthead carries no forecast, so none of
 * the verdict tokens belong here: they mean a served tier everywhere they appear (Fell F3b).
 */
const MASTHEAD_TONE = {
  UP: {
    dot: 'var(--color-ok)',
    fill: 'color-mix(in srgb, var(--color-ok) 14%, transparent)',
    border: 'color-mix(in srgb, var(--color-ok) 50%, transparent)',
    ink: 'var(--color-ok)',
  },
  DEGRADED: {
    dot: 'var(--color-caution)',
    fill: 'color-mix(in srgb, var(--color-caution) 14%, transparent)',
    border: 'color-mix(in srgb, var(--color-caution) 50%, transparent)',
    ink: 'var(--color-caution)',
  },
  DOWN: {
    dot: 'var(--color-danger)',
    fill: 'color-mix(in srgb, var(--color-danger) 12%, transparent)',
    border: 'color-mix(in srgb, var(--color-danger) 40%, transparent)',
    ink: 'var(--color-danger)',
  },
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

/**
 * The version worth showing a reader: none while it is missing or `'dev'`.
 *
 * @param {?string} appVersion the running build's version
 * @returns {?string} the version, or null
 */
function releaseVersion(appVersion) {
  return appVersion && appVersion !== 'dev' ? appVersion : null;
}

/**
 * Health status indicator: green (UP), amber (DEGRADED), red (DOWN).
 * Click to expand a panel with service probes, database, build info, and session details.
 *
 * <p>Wears the window-first masthead's Kodachrome palette — the tones the rest of that masthead
 * wears, rather than Tailwind's own green/amber/red. The v1 header this component used to also
 * serve is gone, so there is only the one look now.
 */
export default function HealthIndicator({
  status, degraded, checkedAt, build, services,
  database, session, appVersion, startedAt,
  trigger = 'pill', open: openProp, onOpenChange,
}) {
  // Uncontrolled by default. The phone masthead controls it (compact-chrome plan R1): its trigger is
  // an 8px dot, and the ⋯ menu's status line opens the same panel, so the open state lives above both.
  const [innerOpen, setInnerOpen] = useState(false);
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : innerOpen;
  const setOpen = useCallback((next) => {
    const value = typeof next === 'function' ? next(open) : next;
    if (!controlled) setInnerOpen(value);
    onOpenChange?.(value);
  }, [open, controlled, onOpenChange]);
  const [panelPos, setPanelPos] = useState({ top: 0, right: 0 });
  const pillRef = useRef(null);
  const panelRef = useRef(null);

  const computePosition = useCallback(() => {
    if (!pillRef.current) return;
    const rect = pillRef.current.getBoundingClientRect();
    /**
     * The panel is right-anchored to the pill, then pulled back so its LEFT edge stays on screen.
     *
     * <p>Two clamps that pull in opposite directions, and the second is not decorative. The first
     * keeps a pill near the right edge from pushing the panel off that side. The second exists
     * because the panel is anchored to the pill's right edge, not the viewport's — so how far off
     * the left it hangs is a function of how much sits to the RIGHT of the pill, which the panel
     * cannot see. In the masthead the cog and Sign out follow the pill, so at 390px the anchor put
     * the panel at left −45 and every label in it was clipped — measured on the running app, where
     * the whole left column read "nd started", "ase", "Tides".
     *
     * <p>The width is a constant rather than a measurement because the position is computed before
     * the panel is in the DOM; it must stay in step with the `w-72` class below.
     */
    const maxRight = Math.max(
      PANEL_VIEWPORT_MARGIN_PX,
      window.innerWidth - PANEL_WIDTH_PX - PANEL_VIEWPORT_MARGIN_PX,
    );
    setPanelPos({
      top: rect.bottom + 6,
      right: Math.min(Math.max(PANEL_VIEWPORT_MARGIN_PX, window.innerWidth - rect.right), maxRight),
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    computePosition();

    function handleClickOutside(e) {
      if (
        pillRef.current && !pillRef.current.contains(e.target)
        && panelRef.current && !panelRef.current.contains(e.target)
      ) {
        setOpen(false);
      }
    }
    function handleScroll() { computePosition(); }
    function handleKeyDown(e) {
      if (e.key === 'Escape') setOpen(false);
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', computePosition);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', computePosition);
    };
  }, [open, computePosition, setOpen]);

  if (!status) return null;

  let label;
  if (status === 'UP') {
    label = 'UP';
  } else if (status === 'DEGRADED') {
    label = 'DEGRADED';
  } else {
    label = 'DOWN';
  }
  // Keyed off the resolved LABEL, not off `status`, so an unrecognised status reads DOWN in words
  // and in colour together.
  const tone = MASTHEAD_TONE[label];
  // Muted fails AA at this size and this project has corrected that five times already — see the
  // masthead note in `WindowFirstShell` (it was the rail footer's until M3 deleted that row).
  // Measured on the running app at 10px on
  // `--color-bg`: muted 3.55:1, secondary 7.09:1. The masthead panel is 10.5px, so it takes
  // secondary throughout and gets its hierarchy from position and weight instead of from a grey
  // nobody can read.
  const quietInk = 'text-ink-2';
  const panelEdge = 'border-line';

  // All three timestamps in this popup read the UK clock. `commitTime` and `startedAt` are backend
  // instants and were being rendered in the reader's zone; `checkedAt` is the browser's own probe
  // time and was not wrong on its own — but leaving it alone would have put two clocks side by side
  // under one heading, which is a harder thing to read than either being uniformly off.
  const timeStr = formatInstantUk(checkedAt, {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });

  const buildStr = build?.commitId
    ? `${build.commitId}${build.dirty ? ' (dirty)' : ''}${build.branch ? ` on ${build.branch}` : ''}`
    : null;

  const buildTimeStr = formatInstantUk(build?.commitTime, {
    year: 'numeric', month: 'short', day: 'numeric',
  });

  const loginAgo = session?.loginTime
    // Snapshot of elapsed time since login, recomputed on each render of this
    // popup; a live clock is unnecessary for a coarse "logged in X ago" label.
    // eslint-disable-next-line react-hooks/purity
    ? formatDuration(Date.now() - new Date(session.loginTime).getTime())
    : null;

  const startedAtDay = formatInstantUk(startedAt, { day: '2-digit', month: 'short' });
  const startedAtStr = startedAtDay
    ? `${startedAtDay} ${formatInstantUk(startedAt, { hour: '2-digit', minute: '2-digit', hour12: false })}`
    : null;

  const serviceEntries = services ? Object.entries(services) : [];

  const isDot = trigger === 'dot';
  const version = releaseVersion(appVersion);
  // The panel always states the version: the pill sheds its words to a bare dot in a narrow masthead row (index.css,
  // `wf-masttools`), and the phone's dot never had any, so the panel (and the pill's title) is where it stays reachable.

  return (
    <>
      {isDot ? (
        // The phone's trigger: an 8px dot with glow inside a 24px hit area (WCAG 2.5.8), no words.
        // The status is the accessible name, which is all the pill's label ever said.
        <button
          ref={pillRef}
          type="button"
          className="wf-mast-dot"
          data-testid="health-dot"
          data-status={label}
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-controls="health-panel"
          aria-label={`System status: ${label}`}
        >
          <span
            aria-hidden="true"
            className="wf-mast-dot-disc"
            data-status={label}
          />
        </button>
      ) : (
      <button
        ref={pillRef}
        type="button"
        // Type and radius come from the scale (`text-meta`, `rounded-ctl`), the same names the rest of
        // the masthead's controls use; only the status tone is dynamic and stays inline.
        className="wf-mast-pill flex items-center gap-2 tabular-nums text-meta rounded-ctl px-2.5 py-[5px] border cursor-pointer transition-colors"
        style={{
          backgroundColor: tone.fill, borderColor: tone.border, color: tone.ink,
        }}
        data-testid="health-indicator"
        data-status={label}
        title={version ? `${label} ${version}` : label}
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-controls="health-panel"
        aria-label={`System status: ${label}`}
      >
        <span
          // 6px, not 8px: the dot is a fraction of its own label, and an 8px disc beside 11px
          // type reads as a bullet the reader keeps trying to parse.
          className="wf-mast-pill-disc w-1.5 h-1.5 rounded-full flex-shrink-0"
          style={{ backgroundColor: tone.dot }}
        />
        <span className="wf-mast-pill-word flex-shrink-0">{label}</span>
        {version && (
          <span className="wf-mast-pill-word opacity-70 flex-shrink-0">
            {version}
          </span>
        )}
      </button>
      )}

      {open && (
        <div
          ref={panelRef}
          style={{ top: panelPos.top, right: panelPos.right }}
          // The arm's own floating-panel shell — `.wf-peek`'s surface, edge and shadow. A popover
          // that kept the frame's background would read as part of the page it is covering.
          className="fixed z-[9999] w-72 rounded-lg border border-line bg-chip shadow-xl tabular-nums text-meta"
          data-testid="health-panel"
          id="health-panel"
        >
          {/* Overall status */}
          <div
            className={`flex items-center gap-2 px-3 py-2.5 rounded-t-lg border-b ${panelEdge} font-medium`}
            style={{ backgroundColor: tone.fill, color: tone.ink }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full flex-shrink-0"
              style={{ backgroundColor: tone.dot }}
            />
            <span>{label}</span>
            {degraded && degraded.length > 0 && (
              <span className={`ml-auto font-normal ${quietInk}`}>{degraded.join(', ')}</span>
            )}
          </div>

          {/* Version and backend start time */}
          {(version || startedAtStr) && (
            <div className={`px-3 py-2 border-b ${panelEdge}`}>
              {version && (
                <div className={quietInk} data-testid="health-version">Version {version}</div>
              )}
              {startedAtStr && (
                <div className={quietInk} data-testid="health-started-at">Backend started {startedAtStr}</div>
              )}
            </div>
          )}

          {/* Database */}
          {database && (
            <div className={`px-3 py-2 border-b ${panelEdge}`} data-testid="health-database-row">
              <div className="flex items-center justify-between">
                <span className="text-ink-2">Database</span>
                <StatusBadge status={database.status} />
              </div>
            </div>
          )}

          {/* Services */}
          {serviceEntries.length > 0 && (
            <div className={`px-3 py-2 border-b ${panelEdge} space-y-1.5`} data-testid="health-services">
              {serviceEntries.map(([key, svc]) => (
                <div key={key} className="flex items-center justify-between" data-testid={`health-service-${key}`}>
                  <span className="text-ink-2">{SERVICE_LABELS[key] || key}</span>
                  <span className="flex items-center gap-2">
                    {svc.latencyMs != null && (
                      <span className={quietInk}>{svc.latencyMs}ms</span>
                    )}
                    <StatusBadge status={svc.status} />
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Build info */}
          {buildStr && (
            <div className={`px-3 py-2 border-b ${panelEdge} ${quietInk}`} data-testid="health-build">
              <div>{buildStr}</div>
              {buildTimeStr && <div>Built {buildTimeStr}</div>}
            </div>
          )}

          {/* Session */}
          {session && (
            <div className={`px-3 py-2 border-b ${panelEdge} ${quietInk}`} data-testid="health-session">
              <div>{session.username} ({session.role})</div>
              {loginAgo && <div>Logged in {loginAgo} ago</div>}
            </div>
          )}

          {/* Last checked */}
          {timeStr && (
            <div className={`px-3 py-2 ${quietInk}`} data-testid="health-checked-at">
              Last checked {timeStr}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/**
 * The ⋯ menu's status line on the phone: `● UP · v2.37.0`, pressed to open the diagnostic panel the
 * pill opens on wider screens (compact-chrome plan D-2, R1). Absent while the status is unknown, so
 * the menu never offers a line that says nothing; the version is hidden when it is `'dev'`, as in the
 * pill.
 *
 * @param {object} props
 * @param {?string} props.status UP, DEGRADED or DOWN; null while unknown
 * @param {?string} props.appVersion the running build's version
 * @param {Function} props.onPress called when the line is pressed
 * @returns {JSX.Element|null} the line
 */
export function HealthStatusLine({ status, appVersion, onPress }) {
  if (!status) return null;
  const label = status === 'UP' || status === 'DEGRADED' ? status : 'DOWN';
  const version = releaseVersion(appVersion);
  return (
    <button
      type="button"
      className="wf-mast-menu-status"
      data-testid="health-status-line"
      aria-haspopup="dialog"
      aria-label={`System status: ${label}. Show details`}
      onClick={onPress}
    >
      <span aria-hidden="true" className="wf-mast-dot-disc" data-status={label} />
      <span aria-hidden="true" className="wf-mast-status-word" data-status={label}>{label}</span>
      {version && (
        <span aria-hidden="true" className="opacity-70">{`· ${version}`}</span>
      )}
    </button>
  );
}

HealthStatusLine.propTypes = {
  status: PropTypes.string,
  appVersion: PropTypes.string,
  onPress: PropTypes.func.isRequired,
};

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

HealthIndicator.propTypes = {
  status: PropTypes.oneOf(['UP', 'DOWN', 'DEGRADED', null]),
  degraded: PropTypes.arrayOf(PropTypes.string),
  checkedAt: PropTypes.instanceOf(Date),
  build: PropTypes.shape({
    commitId: PropTypes.string,
    branch: PropTypes.string,
    commitTime: PropTypes.string,
    dirty: PropTypes.bool,
  }),
  services: PropTypes.objectOf(PropTypes.shape({
    status: PropTypes.string,
    detail: PropTypes.string,
    latencyMs: PropTypes.number,
  })),
  database: PropTypes.shape({
    status: PropTypes.string,
  }),
  session: PropTypes.shape({
    username: PropTypes.string,
    role: PropTypes.string,
    loginTime: PropTypes.string,
  }),
  appVersion: PropTypes.string,
  startedAt: PropTypes.string,
  /** `pill` (default) or the phone masthead's `dot`. */
  trigger: PropTypes.oneOf(['pill', 'dot']),
  /** Controlled open state; omit for the uncontrolled pill. */
  open: PropTypes.bool,
  onOpenChange: PropTypes.func,
};
