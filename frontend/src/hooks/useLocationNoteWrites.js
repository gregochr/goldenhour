import { useCallback, useEffect, useRef, useState } from 'react';
import { notePayload } from '../utils/locationNote.js';
import { noAnswer } from '../utils/noAnswer.js';
import {
  refusedNoteRemove, refusedNoteSave, UNANSWERED_NOTE_REMOVE, UNANSWERED_NOTE_SAVE, unknownNoteRemove,
  unknownNoteSave,
} from '../utils/placeSentences.js';
import { clearPlaceNotice, placeNoticeSender } from '../utils/placeWrites.js';

/** What each kind of write says when it fails. */
const WORDS = {
  save: {
    fallback: "Couldn't save the access note.",
    unanswered: UNANSWERED_NOTE_SAVE,
    lateRefused: refusedNoteSave,
    lateUnknown: unknownNoteSave,
  },
  remove: {
    fallback: "Couldn't remove the access note.",
    unanswered: UNANSWERED_NOTE_REMOVE,
    lateRefused: refusedNoteRemove,
    lateUnknown: unknownNoteRemove,
  },
};

/**
 * The note form's two writes. While one is out a second press is ignored. A failure is shown under the form that
 * sent it, keeping what was typed; if that form has gone when the answer lands, it is said in the list's notices,
 * naming the place, under its own key ({@code location-note:{id}}, which a location save never clears).
 *
 * @param {object} options
 * @param {{id: number, name: string}} options.location the location
 * @param {boolean} options.editing the note form is open
 * @param {{save: Function, remove: Function}} options.read the {@code useLocationNote} result
 * @param {() => void} options.onEditEnd closes the form after a good write
 * @returns {{busy: ?('save'|'remove'), error: string, save: Function, remove: Function, reset: Function}}
 *   {@code reset} starts a fresh form (no error, not held)
 */
export default function useLocationNoteWrites({ location, editing, read, onEditEnd }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  // Which form is up: a write's answer belongs to the form that sent it.
  const formRef = useRef(0);
  const outRef = useRef(null);
  const openRef = useRef(editing);
  const hereRef = useRef(false);
  useEffect(() => {
    openRef.current = editing;
  }, [editing]);
  useEffect(() => {
    hereRef.current = true;
    return () => { hereRef.current = false; };
  }, []);

  const reset = useCallback(() => {
    formRef.current += 1;
    openRef.current = true;
    setBusy(null);
    setError('');
  }, []);

  const send = async (kind, write) => {
    const form = formRef.current;
    if (outRef.current === form) return;
    outRef.current = form;
    const report = placeNoticeSender();
    const key = `location-note:${location.id}`;
    const words = WORDS[kind];
    const current = () => hereRef.current && openRef.current && formRef.current === form;
    setBusy(kind);
    setError('');
    try {
      await write();
      clearPlaceNotice(key);
      if (current()) onEditEnd();
    } catch (err) {
      const unanswered = noAnswer(err);
      const message = err?.response?.data?.error ?? words.fallback;
      if (current()) setError(unanswered ? words.unanswered : message);
      else report(key, location.name, unanswered ? words.lateUnknown(location.name)
        : words.lateRefused(location.name, message));
    } finally {
      if (outRef.current === form) outRef.current = null;
      if (hereRef.current && formRef.current === form) setBusy(null);
    }
  };

  return {
    busy,
    error,
    reset,
    save: (draft) => send('save', () => read.save(notePayload(draft))),
    remove: () => send('remove', () => read.remove()),
  };
}
