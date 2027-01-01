import PropTypes from 'prop-types';
import {
  BLEND_CARDS, levelOf, settingAfterPress, ukWhen,
} from './lowCloudBlend.js';

/** A date and time, kept on one line. */
function When({ value }) {
  return <span className="whitespace-nowrap">{value}</span>;
}

When.propTypes = { value: PropTypes.string.isRequired };

/** "last changed 4 Jan 2027, 09:12", or "never changed". */
function changed(scope) {
  const when = ukWhen(scope.changedAt);
  if (!when) return 'never changed';
  return (
    <>
      {'last changed '}
      <When value={when} />
    </>
  );
}

/**
 * The low-cloud blend checkboxes of a batch tab. A press saves at once. The boxes are drawn from what the server
 * holds; while a save is out they are {@code aria-disabled}, not disabled, so that focus stays on the one pressed.
 */
export default function LowCloudBlendCard({ activeTab, blend }) {
  const {
    served, saving, checking, saved, error, loadError, save,
  } = blend;
  const card = BLEND_CARDS[activeTab];
  const failure = error ?? loadError;
  const working = checking ? 'Checking the current setting…' : 'Saving…';
  const done = saved === card.scope ? 'Saved' : '';
  const firstChange = ukWhen(served?.firstRatingChangeAt);

  return (
    <div className="bg-surface border border-line rounded-lg p-4 text-sm text-ink-2 space-y-3" data-testid="low-cloud-blend-card">
      <h3 className="font-medium text-ink">Low cloud from four weather models</h3>

      {served && (
        <div className="flex flex-col gap-1">
          {card.rungs.map((rung, index) => {
            const current = served[card.served].setting;
            return (
              <label key={rung.setting} className="flex items-center gap-2 min-h-(--h-ctl) text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={levelOf(card.rungs, current) > index}
                  onChange={() => {
                    if (!saving) void save(card.scope, settingAfterPress(card.rungs, current, index));
                  }}
                  aria-disabled={saving}
                  className="shrink-0 accent-on aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
                  data-testid={`low-cloud-blend-${rung.setting}`}
                />
                <span>{rung.label}</span>
              </label>
            );
          })}
        </div>
      )}

      {!served && !failure && <p className="text-ink-3">Loading…</p>}

      <span className="block text-xs text-ink-3" aria-live="polite" data-testid="low-cloud-blend-status">
        {served && saving ? working : done}
      </span>

      {failure && (
        <p role="alert" className="text-xs text-danger" data-testid="low-cloud-blend-error">{failure}</p>
      )}

      <p className="text-xs text-ink-3">{card.starts}</p>

      {served && (
        <div className="text-xs text-ink-3 tabular-nums" data-testid="low-cloud-blend-history">
          <p>Today and tomorrow: {changed(served.near)}</p>
          <p>Two and three days ahead: {changed(served.further)}</p>
          {firstChange && <p>First switched on to change ratings: <When value={firstChange} /></p>}
        </div>
      )}
    </div>
  );
}

const scopeShape = PropTypes.shape({
  setting: PropTypes.string.isRequired,
  changedAt: PropTypes.string,
});

LowCloudBlendCard.propTypes = {
  activeTab: PropTypes.oneOf(Object.keys(BLEND_CARDS)).isRequired,
  blend: PropTypes.shape({
    served: PropTypes.shape({
      near: scopeShape.isRequired,
      further: scopeShape.isRequired,
      firstRatingChangeAt: PropTypes.string,
    }),
    saving: PropTypes.bool.isRequired,
    checking: PropTypes.bool.isRequired,
    saved: PropTypes.string,
    error: PropTypes.string,
    loadError: PropTypes.string,
    save: PropTypes.func.isRequired,
  }).isRequired,
};
