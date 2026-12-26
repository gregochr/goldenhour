import { useCallback, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import PanelSection from '../data/PanelSection.jsx';
import ConfirmDialog from '../shared/ConfirmDialog.jsx';
import LocationNoteForm from './LocationNoteForm.jsx';
import { textButtonClass } from '../users/userFormClasses.js';
import useLocationNote from '../../hooks/useLocationNote.js';
import useLocationNoteWrites from '../../hooks/useLocationNoteWrites.js';
import { NOTE_SECTIONS, noteDraft } from '../../utils/locationNote.js';

/** The note as stored: its filled sections, the server's status line and the private source. */
function NoteView({ note }) {
  return (
    <div className="space-y-2.5" data-testid="location-note-view">
      {NOTE_SECTIONS.filter(({ field }) => note[field]).map(({ field, label }) => (
        <div key={field} data-testid={`location-note-${field}`}>
          <p className="text-xs font-semibold text-ink-2">{label}</p>
          <p className="whitespace-pre-line break-words text-ctl text-ink">{note[field]}</p>
        </div>
      ))}
      <p className="text-xs text-ink-2" data-testid="location-note-status">{note.statusLine}</p>
      {note.source && (
        <p className="break-words text-xs text-ink-3" data-testid="location-note-source">
          Where this came from: {note.source}
        </p>
      )}
    </div>
  );
}

NoteView.propTypes = { note: PropTypes.object.isRequired };

/** What is said while a write sent by a form since left is still out. */
const OUT_WORDS = { save: 'Saving the access note…', remove: 'Removing the access note…' };

/** The section's body while no form is open: a write out, loading, a failed read, the note or that there is none. */
function NoteBody({ read }) {
  if (read.writing) {
    return <p className="text-ctl text-ink-3" data-testid="location-note-writing">{OUT_WORDS[read.writing]}</p>;
  }
  if (read.failed) {
    return (
      <div role="alert" data-testid="location-note-error">
        <p className="text-ctl text-danger">Couldn&apos;t load the access note.</p>
        <button type="button" className={`${textButtonClass} -ml-1`} onClick={read.retry} data-testid="location-note-retry">
          Try again
        </button>
      </div>
    );
  }
  if (read.loading) return <p className="text-ctl text-ink-3 animate-pulse">Loading the access note…</p>;
  if (read.note === null) return <p className="text-ctl text-ink-2" data-testid="location-note-none">No access note yet</p>;
  return <NoteView note={read.note} />;
}

NoteBody.propTypes = {
  read: PropTypes.shape({
    note: PropTypes.object,
    loading: PropTypes.bool,
    failed: PropTypes.bool,
    retry: PropTypes.func,
    writing: PropTypes.oneOf(['save', 'remove']),
  }).isRequired,
};

/**
 * Puts the reader in the first field as the form opens, and back on Edit or Add once it has closed and that button is
 * there (it waits while the note is being read again).
 */
function useNoteFocus(showForm, bodyRef, openRef, firstRef) {
  const wasShown = useRef(false);
  const owed = useRef(false);
  useEffect(() => {
    if (showForm) {
      if (!wasShown.current) firstRef.current?.focus();
      owed.current = false;
    } else if (wasShown.current) {
      owed.current = true;
    }
    wasShown.current = showForm;
    if (!owed.current || !openRef.current) return;
    owed.current = false;
    // Only when focus fell to the page or stayed here: never from where the reader has moved it.
    const active = document.activeElement;
    if (!active || active === document.body || bodyRef.current?.contains(active)) openRef.current.focus();
  });
}

/**
 * "Getting there": the location's access note in Operations, viewed and edited in place (access-notes-plan A1).
 * The note has its own Save and Cancel, and never rides a location save. The parent owns whether the form is open
 * ({@code editing}), so Escape, the phone's back bar and a new selection can end it; the draft is held here.
 *
 * @param {object} props
 * @param {{id: number, name: string}} props.location the location
 * @param {boolean} props.editing the note form is open
 * @param {() => void} props.onEditStart opens it
 * @param {() => void} props.onEditEnd closes it (Cancel, a good save or removal)
 */
export default function LocationNoteSection({ location, editing = false, onEditStart, onEditEnd }) {
  const read = useLocationNote(location.id);
  const [draft, setDraft] = useState(null);
  const [confirming, setConfirming] = useState(false);
  // Whether the open form began on a stored note: a later read must not change what the form offers.
  const [removable, setRemovable] = useState(false);
  const bodyRef = useRef(null);
  const openRef = useRef(null);
  const firstRef = useRef(null);
  const writes = useLocationNoteWrites({ location, editing, read, onEditEnd });
  // A closed form drops what was typed (adjusting state while rendering).
  if (!editing && draft) {
    setDraft(null);
    setConfirming(false);
  }
  const showForm = editing && draft != null;
  useNoteFocus(showForm, bodyRef, openRef, firstRef);

  const startEdit = useCallback(() => {
    writes.reset();
    setDraft(noteDraft(read.note));
    setRemovable(read.note != null);
    onEditStart();
  }, [writes, read.note, onEditStart]);

  const canEdit = !showForm && !read.writing && !read.loading && !read.failed;
  // A fragment, not a wrapper: a section that is its parent's only child loses its divider (last:border-b-0).
  return (
    <>
      <PanelSection
        label="Getting there"
        testId="location-note"
        action={canEdit ? (
          <button
            ref={openRef}
            type="button"
            className={`${textButtonClass} py-0 text-xs`}
            onClick={startEdit}
            data-testid="location-note-open"
          >
            {read.note === null ? 'Add' : 'Edit'}
          </button>
        ) : null}
      >
        <div ref={bodyRef}>
          {showForm ? (
            <LocationNoteForm
              draft={draft}
              onChange={(field, value) => setDraft((prev) => ({ ...prev, [field]: value }))}
              busy={writes.busy}
              error={writes.error}
              firstRef={firstRef}
              onSave={() => writes.save(draft)}
              onCancel={onEditEnd}
              onRemove={removable ? () => setConfirming(true) : null}
            />
          ) : <NoteBody read={read} />}
        </div>
      </PanelSection>
      {confirming && (
        <ConfirmDialog
          title="Remove the access note?"
          message={`The access note for ${location.name} will be removed.`}
          confirmLabel="Remove"
          destructive
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            void writes.remove();
          }}
        />
      )}
    </>
  );
}

LocationNoteSection.propTypes = {
  location: PropTypes.shape({ id: PropTypes.number.isRequired, name: PropTypes.string.isRequired }).isRequired,
  editing: PropTypes.bool,
  onEditStart: PropTypes.func.isRequired,
  onEditEnd: PropTypes.func.isRequired,
};
