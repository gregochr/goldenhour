import { useEffect, useId } from 'react';
import PropTypes from 'prop-types';
import { NOTE_SECTIONS } from '../../../utils/locationNote.js';

/** The note's filled sections under its heading, with the server's status line. Never its source. */
function NoteText({ note }) {
  const headingId = useId();
  return (
    <section className="wf-place-access" aria-labelledby={headingId} data-testid="map-callout-access">
      <h3 id={headingId} className="wf-place-access-head">Getting there</h3>
      {NOTE_SECTIONS.filter(({ field }) => note[field]).map(({ field, label }) => (
        <div key={field} data-testid={`map-callout-access-${field}`}>
          <p className="wf-place-access-label">{label}</p>
          <p className="wf-place-access-text">{note[field]}</p>
        </div>
      ))}
      <p className="wf-place-access-status" data-testid="map-callout-access-status">{note.statusLine}</p>
    </section>
  );
}

NoteText.propTypes = { note: PropTypes.object.isRequired };

/**
 * "Getting there" on the place card (access-notes-plan A2): the location's access note, for an ADMIN only, which the
 * caller decides. It asks nothing itself: being drawn tells {@code usePlaceBodyState} to read the note ({@code onDrawn}),
 * and the read is held there, so a collapsed sheet or a past window does not repeat it. No note draws nothing; a read
 * that failed says so and offers Try again, and never looks like "no note".
 *
 * @param {object} props
 * @param {{note: (object|null|undefined), failed: boolean, retry: () => void}} props.read `useLocationNote`'s answer;
 *        {@code note} is undefined while it is not known
 * @param {() => void} props.onDrawn says the block is on screen for this place
 */
export default function PlaceAccessNote({ read, onDrawn }) {
  useEffect(() => { onDrawn(); }, [onDrawn]);
  if (read.failed) {
    return (
      <div className="wf-place-access-failed" role="alert" data-testid="map-callout-access-error">
        <p className="wf-place-access-status">Couldn&apos;t load the access note</p>
        <button type="button" className="wf-btn wf-btn--quiet" onClick={read.retry} data-testid="map-callout-access-retry">
          Try again
        </button>
      </div>
    );
  }
  if (read.note === undefined) {
    return <p className="wf-place-access-status" data-testid="map-callout-access-loading">Loading the access note…</p>;
  }
  return read.note ? <NoteText note={read.note} /> : null;
}

PlaceAccessNote.propTypes = {
  read: PropTypes.shape({
    note: PropTypes.object,
    failed: PropTypes.bool,
    retry: PropTypes.func,
  }).isRequired,
  onDrawn: PropTypes.func.isRequired,
};
