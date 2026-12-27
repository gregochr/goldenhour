import { useCallback, useMemo, useRef, useState } from 'react';
import { fetchTravelDays } from '../api/travelDayApi.js';
import useTravelWrites from './useTravelWrites.js';

/**
 * The travel ranges as this view may draw them, and the rules for reading them when answers arrive out of order.
 *
 * <p>Reads are numbered. One is dropped only for a newer one that succeeded, so an older answer never undoes what a
 * newer one showed, and a failure is said only for the newest. A range just made is put back into the answer of any
 * read sent before it was made. A removed range is never drawn again, whatever a read says.
 *
 * @returns {{ranges: object[], loading: boolean, loaded: boolean, error: (string|null),
 *   load: () => Promise<boolean>, loadWith: (created: object) => Promise<void>}} the ranges and the two reads;
 *   {@code loaded} is true once any read has succeeded
 */
export default function useTravelRanges() {
  const [readRanges, setRanges] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);
  const { removed } = useTravelWrites();
  const ranges = useMemo(() => readRanges.filter((range) => !removed.includes(range.id)), [readRanges, removed]);
  const loadCount = useRef(0);
  const appliedRead = useRef(0);
  const failedRead = useRef(0);
  // Each range made here, with the number of the last read sent before it was.
  const made = useRef([]);

  const load = useCallback(async () => {
    loadCount.current += 1;
    const mine = loadCount.current;
    try {
      const next = await fetchTravelDays({ includePast: true });
      if (mine < appliedRead.current) return false;
      appliedRead.current = mine;
      const unseen = made.current
        .filter(({ range, after }) => after >= mine && !next.some((r) => r.id === range.id))
        .map(({ range }) => range);
      setRanges([...unseen, ...next]);
      if (mine > failedRead.current) setError(null);
      setLoaded(true);
      setLoading(false);
      // False with a newer read still out: that one may yet fail, or not be here for a while.
      return mine === loadCount.current;
    } catch {
      if (mine !== loadCount.current) return false;
      failedRead.current = mine;
      setError('Failed to load travel days');
      setLoading(false);
      return false;
    }
  }, []);

  // A range just made is merged in when the read for it failed or was overtaken.
  const loadWith = useCallback(async (created) => {
    made.current.push({ range: created, after: loadCount.current });
    if (await load()) return;
    setRanges((current) => (current.some((r) => r.id === created.id) ? current : [created, ...current]));
  }, [load]);

  return { ranges, loading, loaded, error, load, loadWith };
}
