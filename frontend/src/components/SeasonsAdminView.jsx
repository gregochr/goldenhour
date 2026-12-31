import { useRef, useState } from 'react';
import PropTypes from 'prop-types';
import ConfirmDialog from './shared/ConfirmDialog.jsx';
import SeasonForm from './seasons/SeasonForm.jsx';
import SeasonRow from './seasons/SeasonRow.jsx';
import useAdminSeasons from '../hooks/useAdminSeasons.js';
import useSeasonWrites from '../hooks/useSeasonWrites.js';
import useSeasonFocus from '../hooks/useSeasonFocus.js';
import { todayIso } from '../utils/seasonAdmin.js';

/** What the form edits: nothing, a new season, or a row's code. */
const ADD = 'new';

/** What the list says instead of rows: a failed read with a retry, loading, or nothing yet. */
function ListStatus({ seasons, error, onRetry }) {
  if (error) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-danger" role="alert">{error}</p>
        <button type="button" className="btn-secondary text-sm phone:min-h-11" onClick={onRetry}>Retry</button>
      </div>
    );
  }
  if (seasons == null) return <p className="text-sm text-ink-3">Loading…</p>;
  if (seasons.length > 0) return null;
  return <p className="text-sm text-ink-2" data-testid="seasons-empty">No seasons yet.</p>;
}

ListStatus.propTypes = {
  seasons: PropTypes.arrayOf(PropTypes.object),
  error: PropTypes.string.isRequired,
  onRetry: PropTypes.func.isRequired,
};

/** The delete confirmation; `onDone` is told where focus goes. */
function DeleteSeason({ season, writes, onDone }) {
  const back = `season-delete-${season.code}`;
  return (
    <ConfirmDialog
      title={`Delete ${season.label}?`}
      message="The season goes for good. A season that places still have cannot be deleted."
      confirmLabel="Delete season"
      destructive
      busy={writes.busy}
      onCancel={() => onDone(back)}
      onConfirm={async () => {
        await writes.remove(season);
        onDone(back);
      }}
    />
  );
}

DeleteSeason.propTypes = {
  season: PropTypes.shape({ code: PropTypes.string, label: PropTypes.string }).isRequired,
  writes: PropTypes.shape({ busy: PropTypes.bool, remove: PropTypes.func }).isRequired,
  onDone: PropTypes.func.isRequired,
};

/**
 * Operations → Places → Seasons (place-highlights-plan.md S3): every season as a row, not code. Add, edit, switch off,
 * this year's "out now" and "over" reports, and delete (refused while places have it). Its form opens in place, so it
 * writes no address and no history entry.
 */
export default function SeasonsAdminView() {
  const list = useAdminSeasons();
  const { seasons, error, reload } = list;
  const writes = useSeasonWrites(list);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const today = todayIso();
  const rootRef = useRef(null);
  const setReturnTo = useSeasonFocus(rootRef, editing != null || deleting != null, seasons);

  // Which form is up, counted: a save that lands after it has gone must leave a newer one alone.
  const formCount = useRef(0);
  const open = (key) => {
    formCount.current += 1;
    writes.clear();
    setEditing(key);
  };
  const close = () => {
    formCount.current += 1;
    writes.clear();
    setReturnTo(editing === ADD ? 'season-add' : `season-edit-${editing}`);
    setEditing(null);
  };
  const save = async (season, values) => {
    const mine = formCount.current;
    if (await writes.save(season, values) && mine === formCount.current) {
      setReturnTo(season ? `season-edit-${season.code}` : 'season-add');
      setEditing(null);
    }
  };
  const formFor = (season) => (
    <SeasonForm
      season={season}
      busy={writes.busy}
      error={writes.failed?.key === (season?.code ?? ADD) ? writes.failed.message : ''}
      onSave={(values) => save(season, values)}
      onCancel={close}
    />
  );

  const rowProps = (season) => ({
    busy: writes.busy,
    error: writes.failed?.key === season.code ? writes.failed.message : '',
    onChange: (change) => writes.patch(season, change),
    onEdit: () => open(season.code),
    onDelete: () => {
      writes.clear();
      setDeleting(season);
    },
  });

  return (
    <div ref={rootRef} className="flex flex-col gap-3" data-testid="seasons-admin">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">Seasons</h3>
        <button type="button" className="btn-primary text-sm phone:min-h-11" onClick={() => open(ADD)} data-testid="season-add">
          Add season
        </button>
      </div>
      <p className="text-xs text-ink-3">
        What places offer, and when. Tick a season on a place&apos;s form; the card and the map follow these dates.
      </p>
      {editing === ADD && formFor(null)}
      <ListStatus seasons={seasons} error={error} onRetry={reload} />
      {seasons?.length > 0 && (
        <ul className="m-0 list-none p-0">
          {seasons.map((season) => (editing === season.code
            ? <li key={season.code} className="py-3">{formFor(season)}</li>
            : <SeasonRow key={season.code} season={season} today={today} {...rowProps(season)} />))}
        </ul>
      )}
      {deleting && (
        <DeleteSeason
          season={deleting}
          writes={writes}
          onDone={(back) => {
            setReturnTo(back);
            setDeleting(null);
          }}
        />
      )}
    </div>
  );
}
