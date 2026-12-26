import PropTypes from 'prop-types';
import useHotTopicSimulation from '../hooks/useHotTopicSimulation.js';

/**
 * One topic's row: its checkbox, its name and, when its own switch failed, that said beside it (a line above the list
 * was off the top of a phone's screen).
 */
function TopicRow({
  topic, enabled, failure, onToggle,
}) {
  return (
    <div className="flex items-center gap-2.5 max-[639px]:min-h-11" data-testid={`simulation-type-${topic.type}`}>
      <label className="flex items-center gap-2.5 cursor-pointer group max-[639px]:min-h-11">
        <input
          type="checkbox"
          checked={topic.active}
          // Off: out of the tab order and inert to a press, without the native disabled look.
          tabIndex={enabled ? undefined : -1}
          aria-disabled={!enabled || undefined}
          onChange={() => { if (enabled) void onToggle(topic.type); }}
          className="accent-on max-[639px]:size-5"
          data-testid={`simulation-checkbox-${topic.type}`}
          aria-describedby={failure ? `simulation-failure-${topic.type}` : undefined}
        />
        <span className="text-sm text-ink group-hover:text-ink">{topic.label}</span>
      </label>
      {/* Outside the label: a press on the message must not send the switch again. */}
      {failure && (
        <span
          id={`simulation-failure-${topic.type}`}
          role="alert"
          className="min-w-0 flex-1 text-right text-xs leading-tight text-danger [overflow-wrap:anywhere]"
        >
          {failure}
        </span>
      )}
    </div>
  );
}

TopicRow.propTypes = {
  topic: PropTypes.shape({
    type: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    active: PropTypes.bool.isRequired,
  }).isRequired,
  enabled: PropTypes.bool.isRequired,
  failure: PropTypes.string,
  onToggle: PropTypes.func.isRequired,
};

/**
 * Admin tool for toggling simulated Hot Topics in the Plan tab.
 *
 * Allows the admin to enable/disable simulation mode and select which
 * topic types appear as pills — without waiting for real conditions to trigger.
 */
export default function HotTopicSimulation() {
  const { state, loading, error, toggleEnabled, toggleType } = useHotTopicSimulation();

  if (loading) {
    return (
      <p className="text-ink-3 text-sm">Loading…</p>
    );
  }

  // Only a state that never loaded takes the panel's place; a failed switch is said inside it.
  if (!state) {
    return (
      <p className="text-danger text-sm">{error?.text}</p>
    );
  }

  const activeCount = state.types.filter((t) => t.active).length;
  const totalCount = state.types.length;

  return (
    <div className="flex flex-col gap-5">

      {/* Master toggle */}
      <div className="flex items-center gap-4">
        <span className="text-sm text-ink-2">Simulation mode</span>
        <button
          data-testid="simulation-master-toggle"
          onClick={toggleEnabled}
          className={`px-4 py-1.5 rounded text-xs font-semibold transition-colors max-[639px]:min-h-11 ${
            state.enabled
              ? 'bg-on text-bg hover:bg-on/80'
              : 'bg-surface border border-edge text-ink-3 hover:text-ink'
          }`}
        >
          {state.enabled ? 'On' : 'Off'}
        </button>
      </div>

      {error && !error.type && (
        <p className="text-danger text-sm" role="alert">{error.text}</p>
      )}

      {/* Type list */}
      <div
        className={`flex flex-col gap-2 transition-opacity ${
          state.enabled ? 'opacity-100' : 'opacity-40 pointer-events-none'
        }`}
      >
        {state.types.map((t) => (
          <TopicRow
            key={t.type}
            topic={t}
            enabled={state.enabled}
            failure={error?.type === t.type ? error.text : null}
            onToggle={toggleType}
          />
        ))}
      </div>

      {/* Counter and hint */}
      <div className="flex flex-col gap-1 pt-1 border-t border-line">
        <p className="text-xs text-ink-3">
          {state.enabled
            ? `Simulating ${activeCount} of ${totalCount} topics`
            : `${activeCount} of ${totalCount} topics selected — toggle ON to activate`}
        </p>
        {state.enabled && (
          <p className="text-xs text-ink-3">
            Scroll up to This week to see the pills
          </p>
        )}
      </div>
    </div>
  );
}
