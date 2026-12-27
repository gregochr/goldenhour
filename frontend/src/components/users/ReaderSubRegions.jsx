import PropTypes from 'prop-types';
import PanelSection from '../data/PanelSection.jsx';
import { formatCivilDay, groupPicksByRegion } from '../../utils/subRegionCopy.js';
import focusHandoff from '../../utils/focusHandoff.js';
import { landOnPanelTitle } from './panelTitle.js';
import { busyClasses } from './userFormClasses.js';

/** Picks grouped by region, each with its location count when the options carry one. */
function GroupedPicks({ picks, counts, testId }) {
  return (
    <div className="flex flex-col gap-2" data-testid={testId}>
      {groupPicksByRegion(picks).map((group) => (
        <div key={group.regionName}>
          <p className="text-xs text-ink-3">{group.regionName}</p>
          <ul>
            {picks.filter((p) => (p.regionName ?? '') === group.regionName).map((pick) => (
              <li key={pick.areaId} className="text-sm text-ink">
                {pick.name}
                {counts.has(pick.areaId) && (
                  <span className="ml-2 tabular-nums text-meta text-ink-3">{counts.get(pick.areaId)}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

GroupedPicks.propTypes = {
  picks: PropTypes.arrayOf(PropTypes.object).isRequired,
  counts: PropTypes.instanceOf(Map).isRequired,
  testId: PropTypes.string,
};

/** The location count of every sub-region the options list. */
function locationCounts(state) {
  const counts = new Map();
  for (const region of state?.options ?? []) {
    for (const option of region.subRegions) counts.set(option.areaId, option.locationCount);
  }
  return counts;
}

/**
 * What the sub-regions section says about a Lite reader's standing, from the admin GET alone.
 *
 * @returns {{tone: string, line: string, note: string|null}}
 */
function standingLine(state, awaiting) {
  if (state.overLimit) {
    return {
      tone: 'text-caution',
      line: `Holds ${state.picks.length}, the limit is now ${state.limit}. They keep them until they next change.`,
      note: null,
    };
  }
  switch (state.status) {
    case 'LOCKED': {
      const day = formatCivilDay(state.nextChangeOn);
      return { tone: 'text-caution', line: `Locked until ${day}`, note: `They can next swap a pick on ${day}.` };
    }
    case 'FREE_UNTIL':
      return { tone: 'text-ok', line: `Free changes until ${formatCivilDay(state.freeUntil)}`, note: null };
    case 'OPEN':
      return { tone: 'text-ink', line: 'Can change now', note: null };
    default:
      return {
        tone: 'text-ink',
        line: 'None chosen yet',
        note: awaiting
          ? 'They choose during sign-up, after verifying.'
          : "They'll be asked to choose at their next sign-in.",
      };
  }
}

/** A Lite reader's part of the section: the picks, where they stand, and the two buttons. */
function LiteSubRegions({ state, awaiting, counts, onChangePicks, onClearLock, clearingLock }) {
  const standing = standingLine(state, awaiting);
  return (
    <div className="flex flex-col gap-3">
      {state.picks.length > 0 && <GroupedPicks picks={state.picks} counts={counts} testId="panel-picks" />}
      <div data-testid="panel-standing">
        <p className={`text-sm font-medium ${standing.tone}`}>{standing.line}</p>
        {standing.note && <p className="text-xs text-ink-2">{standing.note}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {!awaiting && (
          <button type="button" className="btn-secondary text-xs max-[639px]:min-h-11" onClick={onChangePicks} data-testid="change-picks">
            Change picks
          </button>
        )}
        {state.status === 'LOCKED' && (
          <button
            type="button"
            // The button goes once the lock is cleared.
            ref={focusHandoff(landOnPanelTitle)}
            className={`btn-secondary text-xs max-[639px]:min-h-11 ${busyClasses}`}
            onClick={onClearLock}
            aria-disabled={clearingLock || undefined}
            data-testid="clear-lock"
          >
            {clearingLock ? 'Clearing…' : 'Clear lock'}
          </button>
        )}
      </div>
      {!state.enforced && !awaiting && (
        <p
          className="rounded border border-dashed border-line px-3 py-2 text-xs text-ink-2"
          data-testid="filtering-off-note"
        >
          Filtering is off. Picks are saved but don&apos;t limit this reader&apos;s ratings yet.
        </p>
      )}
    </div>
  );
}

LiteSubRegions.propTypes = {
  state: PropTypes.object.isRequired,
  awaiting: PropTypes.bool.isRequired,
  counts: PropTypes.instanceOf(Map).isRequired,
  onChangePicks: PropTypes.func.isRequired,
  onClearLock: PropTypes.func.isRequired,
  clearingLock: PropTypes.bool.isRequired,
};

/**
 * The reader panel's Sub-regions section: the read's progress and failure, then the line that covers everything for a
 * Pro or Admin reader, or a Lite reader's picks and standing.
 */
export default function ReaderSubRegions({ user, sub, awaiting, onChangePicks, onClearLock, clearingLock }) {
  const isLite = user.role === 'LITE_USER';
  const state = sub.state;
  const counts = locationCounts(state);
  return (
    <PanelSection
      label="Sub-regions"
      testId="panel-sub-regions"
      action={isLite && state ? (
        <span className="tabular-nums text-xs text-ink-2" data-testid="panel-pick-count">
          {state.picks.length} of {state.limit}
        </span>
      ) : null}
    >
      {sub.loading && <p className="text-xs text-ink-3">Loading…</p>}
      {sub.error && <p className="text-xs text-danger">Couldn&apos;t load this reader&apos;s sub-regions.</p>}
      {state && !isLite && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink" data-testid="panel-covers-all">
            {user.role === 'ADMIN' ? 'Admin' : 'Pro'} covers every sub-region.
          </p>
          {state.picks.length > 0 && (
            <div data-testid="panel-kept-picks">
              <p className="mb-1 text-xs text-ink-2">
                Kept from Lite, used again if they return to Lite
              </p>
              <GroupedPicks picks={state.picks} counts={counts} />
            </div>
          )}
        </div>
      )}
      {state && isLite && (
        <LiteSubRegions
          state={state}
          awaiting={awaiting}
          counts={counts}
          onChangePicks={onChangePicks}
          onClearLock={onClearLock}
          clearingLock={clearingLock}
        />
      )}
    </PanelSection>
  );
}

ReaderSubRegions.propTypes = {
  user: PropTypes.object.isRequired,
  sub: PropTypes.shape({ loading: PropTypes.bool, state: PropTypes.object, error: PropTypes.bool }).isRequired,
  awaiting: PropTypes.bool.isRequired,
  onChangePicks: PropTypes.func.isRequired,
  onClearLock: PropTypes.func.isRequired,
  clearingLock: PropTypes.bool.isRequired,
};
