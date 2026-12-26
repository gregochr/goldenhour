import {
  useEffect, useId, useLayoutEffect, useRef, useState,
} from 'react';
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

/** What the live region says once the reader has pressed Try again; a second failure is the alert's to say. */
function retrySaid(read) {
  if (read.failed) return '';
  if (read.note === undefined) return 'Loading the access note…';
  return read.note ? 'Access note loaded' : 'No access note for this place';
}

/** The note, the quiet loading line, or the failure with its Try again. Null where there is no note. */
function Answer({ read, onRetry }) {
  if (read.failed) {
    return (
      <div className="wf-place-access-failed" role="alert" data-testid="map-callout-access-error">
        <p className="wf-place-access-status">Couldn&apos;t load the access note</p>
        <button type="button" className="wf-btn wf-btn--quiet" onClick={onRetry} data-testid="map-callout-access-retry">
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

Answer.propTypes = {
  read: PropTypes.shape({ note: PropTypes.object, failed: PropTypes.bool }).isRequired,
  onRetry: PropTypes.func.isRequired,
};

/**
 * "Getting there" on the place card (access-notes-plan A2): the location's access note, for an ADMIN only, which the
 * caller decides. It asks nothing itself: being drawn tells {@code usePlaceBodyState} to read the note ({@code onDrawn}),
 * and the read is held there, so a collapsed sheet or a past window does not repeat it. No note draws nothing; a read
 * that failed says so and offers Try again, and never looks like "no note".
 *
 * <p>Pressing Try again takes the button away, so focus is moved to the block's own wrapper, which stays through the
 * loading line, the note, no note and a second failure; without it the card would hand focus to its Close button. Only a
 * retry does this, never the first load. The caller keys the block on the place, so a new place starts afresh.
 *
 * @param {object} props
 * @param {{note: (object|null|undefined), failed: boolean, retry: () => void}} props.read `useLocationNote`'s answer;
 *        {@code note} is undefined while it is not known
 * @param {() => void} props.onDrawn says the block is on screen for this place
 */
export default function PlaceAccessNote({ read, onDrawn }) {
  const slotRef = useRef(null);
  const [retries, setRetries] = useState(0);
  useEffect(() => { onDrawn(); }, [onDrawn]);
  // A layout effect, so focus has moved before the card looks for a control that was taken out.
  useLayoutEffect(() => {
    if (retries > 0) slotRef.current?.focus({ preventScroll: true });
  }, [retries]);
  const retried = retries > 0;
  if (!retried && !read.failed && read.note === null) return null;
  const onRetry = () => {
    setRetries((n) => n + 1);
    read.retry();
  };
  return (
    <div ref={slotRef} className="wf-place-access-slot" tabIndex={retried ? -1 : undefined} data-testid="map-callout-access-slot">
      {/* Mounted before the press, so the reload that follows it is announced. */}
      <span className="sr-only" role="status">{retried ? retrySaid(read) : ''}</span>
      <Answer read={read} onRetry={onRetry} />
    </div>
  );
}

PlaceAccessNote.propTypes = {
  read: PropTypes.shape({
    note: PropTypes.object,
    failed: PropTypes.bool,
    retry: PropTypes.func,
  }).isRequired,
  onDrawn: PropTypes.func.isRequired,
};
