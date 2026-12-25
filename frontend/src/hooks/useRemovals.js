import { useCallback, useMemo, useRef, useState } from 'react';

/**
 * The travel-range removals that are out, and the failures no panel was left to show. It is held above the panels, so
 * a panel swapped for another (or reopened) still knows a range is being removed, and a second request is never sent.
 *
 * <p>The ref is the guard (two presses in one tick see it); the state is the same set for drawing with.
 *
 * @returns {{busy: Set<number>, failures: string[], begin: (id: number) => boolean, end: (id: number) => void,
 *   report: (id: number, message: string) => void}} {@code begin} is false when that range is already being removed,
 *   and otherwise drops any failure kept for it; {@code report} keeps a failure for the view to show
 */
export default function useRemovals() {
  const inFlight = useRef(new Set());
  const [busy, setBusy] = useState(() => new Set());
  const [failed, setFailed] = useState({});

  const begin = useCallback((id) => {
    if (inFlight.current.has(id)) return false;
    inFlight.current.add(id);
    setBusy(new Set(inFlight.current));
    setFailed((current) => {
      const rest = { ...current };
      delete rest[id];
      return rest;
    });
    return true;
  }, []);

  const end = useCallback((id) => {
    inFlight.current.delete(id);
    setBusy(new Set(inFlight.current));
  }, []);

  const report = useCallback((id, message) => {
    setFailed((current) => ({ ...current, [id]: message }));
  }, []);

  const failures = useMemo(() => Object.values(failed), [failed]);

  return {
    busy, failures, begin, end, report,
  };
}
