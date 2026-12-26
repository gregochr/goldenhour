import React from 'react';
import PropTypes from 'prop-types';
import HealthPanel from './health/HealthPanel.jsx';
import { useHealthPopover } from '../hooks/useHealthPopover.js';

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
 * The version worth showing a reader: none while it is missing or `'dev'`.
 *
 * @param {?string} appVersion the running build's version
 * @returns {?string} the version, or null
 */
function releaseVersion(appVersion) {
  return appVersion && appVersion !== 'dev' ? appVersion : null;
}

/**
 * The word for a status: UP and DEGRADED as they are, anything else DOWN.
 *
 * @param {string} status the reported status
 * @returns {string} UP, DEGRADED or DOWN
 */
function statusLabel(status) {
  return status === 'UP' || status === 'DEGRADED' ? status : 'DOWN';
}

/**
 * The panel's one trigger: the masthead pill, or the phone's 8px dot.
 *
 * <p>One component with one {@code <button>} slot, so a change of shape keeps the node, and with it focus.
 *
 * @param {object} props
 * @param {{current: ?HTMLElement}} props.buttonRef the trigger element, which the panel is placed from
 * @param {boolean} props.isDot whether to draw the phone's dot
 * @param {string} props.label the resolved status word
 * @param {object} props.tone the status tone for that word
 * @param {?string} props.version the release version, or null
 * @param {boolean} props.open whether the panel is open
 * @param {Function} props.onToggle called on a press
 */
function HealthTrigger({ buttonRef, isDot, label, tone, version, open, onToggle }) {
  if (isDot) {
    return (
      // The phone's trigger: an 8px dot with glow inside a 24px hit area (WCAG 2.5.8), no words.
      // The status is the accessible name, which is all the pill's label ever said.
      <button
        ref={buttonRef}
        type="button"
        className="wf-mast-dot"
        data-testid="health-dot"
        data-status={label}
        onClick={onToggle}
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
    );
  }
  return (
    <button
      ref={buttonRef}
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
      onClick={onToggle}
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
  );
}

HealthTrigger.propTypes = {
  buttonRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  isDot: PropTypes.bool.isRequired,
  label: PropTypes.string.isRequired,
  tone: PropTypes.shape({ dot: PropTypes.string, fill: PropTypes.string, border: PropTypes.string, ink: PropTypes.string }).isRequired,
  version: PropTypes.string,
  open: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
};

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
  const { open, setOpen, panelPos, pillRef, panelRef } = useHealthPopover({ open: openProp, onOpenChange });

  if (!status) return null;

  // Keyed off the resolved LABEL, not off `status`, so an unrecognised status reads DOWN in words
  // and in colour together.
  const label = statusLabel(status);
  const tone = MASTHEAD_TONE[label];
  // The panel always states the version: the pill sheds its words to a bare dot in a narrow masthead row (index.css,
  // `wf-masttools`), and the phone's dot never had any, so the panel (and the pill's title) is where it stays reachable.
  const version = releaseVersion(appVersion);

  return (
    <>
      <HealthTrigger
        buttonRef={pillRef}
        isDot={trigger === 'dot'}
        label={label}
        tone={tone}
        version={version}
        open={open}
        onToggle={() => setOpen((prev) => !prev)}
      />

      {open && (
        <HealthPanel
          panelRef={panelRef}
          position={panelPos}
          label={label}
          tone={tone}
          version={version}
          degraded={degraded}
          checkedAt={checkedAt}
          build={build}
          services={services}
          database={database}
          session={session}
          startedAt={startedAt}
        />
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
  const label = statusLabel(status);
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
