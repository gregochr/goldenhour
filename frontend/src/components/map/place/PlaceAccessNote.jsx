import {
  useId, useLayoutEffect, useRef, useState,
} from 'react';
import PropTypes from 'prop-types';
import { NOTE_SECTIONS } from '../../../utils/locationNote.js';
import Chevron from '../../shared/Chevron.jsx';

/** The block's frame: the rule above it and its title, kept while loading and after a failure. */
function Frame({ titleRef = undefined, testId = undefined, children }) {
  const headingId = useId();
  return (
    <section className="wf-place-access" aria-labelledby={headingId} data-testid={testId}>
      <h3 id={headingId} ref={titleRef} className="wf-place-access-head" tabIndex={-1}>Getting there</h3>
      {children}
    </section>
  );
}

Frame.propTypes = { titleRef: PropTypes.func, testId: PropTypes.string, children: PropTypes.node.isRequired };

/** One filled section: its label over its text. */
function Section({ note, field, label }) {
  return (
    <div
      className={field === 'beforeText' ? 'wf-place-access-section wf-place-access-before' : 'wf-place-access-section'}
      data-testid={`map-callout-access-${field}`}
    >
      <p className="wf-place-access-label">{label}</p>
      <p className="wf-place-access-text">{note[field]}</p>
    </div>
  );
}

Section.propTypes = {
  note: PropTypes.object.isRequired,
  field: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
};

/** "Parking, outside those hours, tide": the row's words, from the sections it holds. */
function rowWords(sections) {
  return sections.map(({ label }, i) => (i === 0 ? label : label.toLowerCase())).join(', ');
}

/**
 * The note's filled sections under its heading, with the server's status line. Never its source. "Before you set off" is
 * always whole; the others sit behind one row when there is a "Before" and another, or two or more without one.
 */
function NoteText({
  note, titleRef, open, onToggle,
}) {
  const sectionsId = useId();
  const filled = NOTE_SECTIONS.filter(({ field }) => note[field]);
  const before = filled.filter(({ field }) => field === 'beforeText');
  const others = filled.filter(({ field }) => field !== 'beforeText');
  const folded = others.length > 1 || (before.length === 1 && others.length === 1);
  const draw = (sections) => sections.map(({ field, label }) => (
    <Section key={field} note={note} field={field} label={label} />
  ));
  return (
    <Frame titleRef={titleRef} testId="map-callout-access">
      {draw(before)}
      {folded && (
        <button
          type="button"
          className="wf-place-access-row"
          aria-expanded={open}
          aria-controls={open ? sectionsId : undefined}
          onClick={onToggle}
          data-testid="map-callout-access-row"
        >
          <span>{rowWords(others)}</span>
          <Chevron open={open} />
        </button>
      )}
      {(!folded || open) && others.length > 0 && (
        <div className="wf-place-access-others" id={sectionsId}>{draw(others)}</div>
      )}
      <p className="wf-place-access-status" data-testid="map-callout-access-status">{note.statusLine}</p>
    </Frame>
  );
}

NoteText.propTypes = {
  note: PropTypes.object.isRequired,
  titleRef: PropTypes.func.isRequired,
  open: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
};

/** What the live region says once the reader has pressed Try again; a second failure is the alert's to say. */
function retrySaid(read) {
  if (read.failed) return '';
  if (read.note === undefined) return 'Loading the access note…';
  return read.note ? 'Access note loaded' : 'No access note for this place';
}

/** The note, the quiet loading line, or the failure with its Try again. Null where there is no note. */
function Answer({
  read, onRetry, titleRef, open, onToggle,
}) {
  if (read.failed) {
    return (
      <Frame>
        <div className="wf-place-access-failed" role="alert" data-testid="map-callout-access-error">
          <p className="wf-place-access-status">Couldn&apos;t load the access note</p>
          <button type="button" className="wf-btn wf-btn--secondary" onClick={onRetry} data-testid="map-callout-access-retry">
            Try again
          </button>
        </div>
      </Frame>
    );
  }
  if (read.note === undefined) {
    return (
      <Frame>
        <p className="wf-place-access-status" data-testid="map-callout-access-loading">Loading the access note…</p>
      </Frame>
    );
  }
  return read.note ? <NoteText note={read.note} titleRef={titleRef} open={open} onToggle={onToggle} /> : null;
}

Answer.propTypes = {
  read: PropTypes.shape({ note: PropTypes.object, failed: PropTypes.bool }).isRequired,
  onRetry: PropTypes.func.isRequired,
  titleRef: PropTypes.func.isRequired,
  open: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
};

/**
 * "Getting there" on the place card (access-notes-plan A2): the location's access note, for an ADMIN only, which the
 * caller decides. It asks nothing itself: {@code usePlaceBodyState} reads the note when the card opens, and holds it, so
 * a collapsed sheet or a past window does not repeat the read. No note draws nothing; a read that failed says so and
 * offers Try again, and never looks like "no note".
 *
 * <p>Pressing Try again takes the button away, so focus is moved to the block's own wrapper, which stays through the
 * loading line, the note, no note and a second failure; without it the card would hand focus to its Close button. Only a
 * retry does this, never the first load. The caller keys the block on the place, so a new place starts afresh.
 *
 * @param {object} props
 * @param {{note: (object|null|undefined), failed: boolean, retry: () => void}} props.read `useLocationNote`'s answer;
 *        {@code note} is undefined while it is not known
 * @param {(node: ?HTMLElement) => void} props.titleRef the loaded note's title, which the signposts go to
 * @param {boolean} props.open whether the other sections are showing
 * @param {() => void} props.onToggle the row's press
 */
export default function PlaceAccessNote({
  read, titleRef, open, onToggle,
}) {
  const slotRef = useRef(null);
  const [retries, setRetries] = useState(0);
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
      <Answer read={read} onRetry={onRetry} titleRef={titleRef} open={open} onToggle={onToggle} />
    </div>
  );
}

PlaceAccessNote.propTypes = {
  read: PropTypes.shape({
    note: PropTypes.object,
    failed: PropTypes.bool,
    retry: PropTypes.func,
  }).isRequired,
  titleRef: PropTypes.func.isRequired,
  open: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
};
