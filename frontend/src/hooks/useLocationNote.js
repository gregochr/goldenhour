import {
  useCallback, useEffect, useRef, useState, useSyncExternalStore,
} from 'react';
import { fetchLocationNote, removeLocationNote, saveLocationNote } from '../api/locationNotesApi.js';

/*
 * A version of "the notes", held by the module so that a save in one place (Operations) is seen by every other
 * reader of the same notes, including one that stays mounted while hidden (the map).
 */
let version = 0;
const listeners = new Set();

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const readVersion = () => version;

function bumpVersion() {
  version += 1;
  listeners.forEach((listener) => listener());
}

/**
 * One location's access note, read by id. A reply for a place no longer asked for is dropped. The note is read again
 * after any successful save or removal made anywhere (the writer itself keeps the server's answer and does not
 * ask twice).
 *
 * @param {?number} locationId the location, or null to ask nothing yet
 * @returns {{note: (object|null|undefined), loading: boolean, failed: boolean, retry: () => void,
 *   save: (values: object) => Promise<object>, remove: () => Promise<void>}} {@code note} is null when there is none
 *   and undefined while it is not known; {@code failed} means it could not be read, which is never "no note".
 *   {@code save} and {@code remove} reject with the request's error.
 */
export default function useLocationNote(locationId) {
  const seen = useSyncExternalStore(subscribe, readVersion);
  const [attempt, setAttempt] = useState(0);
  const [entry, setEntry] = useState(null);
  const answered = useRef(null);
  const asked = useRef(locationId);
  useEffect(() => {
    asked.current = locationId;
  }, [locationId]);

  useEffect(() => {
    if (locationId == null) return undefined;
    const key = `${locationId}:${seen}`;
    if (answered.current === key) return undefined;
    let live = true;
    fetchLocationNote(locationId).then(
      (note) => {
        if (!live) return;
        answered.current = key;
        setEntry({ id: locationId, note, failed: false });
      },
      () => {
        if (!live) return;
        // Nothing is held any more, so an earlier place asked for again is read again.
        answered.current = null;
        setEntry({ id: locationId, note: undefined, failed: true });
      },
    );
    return () => { live = false; };
  }, [locationId, seen, attempt]);

  /** Holds what a write answered with, then tells every other reader. */
  const settle = useCallback((id, note) => {
    if (asked.current === id) {
      answered.current = `${id}:${version + 1}`;
      setEntry({ id, note, failed: false });
    }
    bumpVersion();
  }, []);

  const save = useCallback(async (values) => {
    const stored = await saveLocationNote(locationId, values);
    settle(locationId, stored);
    return stored;
  }, [locationId, settle]);

  const remove = useCallback(async () => {
    await removeLocationNote(locationId);
    settle(locationId, null);
  }, [locationId, settle]);

  const retry = useCallback(() => {
    setEntry(null);
    setAttempt((n) => n + 1);
  }, []);

  const current = entry && entry.id === locationId ? entry : null;
  return {
    note: current?.note,
    loading: locationId != null && !current,
    failed: current?.failed === true,
    retry,
    save,
    remove,
  };
}
