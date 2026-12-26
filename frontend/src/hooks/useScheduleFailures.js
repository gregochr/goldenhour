import { useCallback, useRef, useState } from 'react';

/**
 * Schedule save failures that arrived after their editor was left, kept per job so each is said with its own job and
 * nowhere else, until that job is edited or saved again. Saves are numbered by the editor opening they came from: one
 * older than the job's last successful save is ignored, as it no longer describes what the server holds.
 *
 * @returns {{failureOf: (jobKey: string) => (string|null),
 *   report: (jobKey: string, n: number, message: string) => boolean,
 *   succeeded: (jobKey: string, n: number) => void, clear: (jobKey: string) => void}} {@code report} is false for an
 *   ignored failure
 */
export default function useScheduleFailures() {
  const [failures, setFailures] = useState({});
  const lastSaved = useRef({});
  const report = useCallback((jobKey, n, message) => {
    if (n < (lastSaved.current[jobKey] ?? 0)) return false;
    setFailures((all) => ({ ...all, [jobKey]: { n, message } }));
    return true;
  }, []);
  const clear = useCallback((jobKey) => setFailures((all) => ({ ...all, [jobKey]: null })), []);
  const succeeded = useCallback((jobKey, n) => {
    lastSaved.current[jobKey] = Math.max(n, lastSaved.current[jobKey] ?? 0);
    setFailures((all) => (all[jobKey]?.n <= n ? { ...all, [jobKey]: null } : all));
  }, []);
  const failureOf = (jobKey) => failures[jobKey]?.message ?? null;
  return { failureOf, report, succeeded, clear };
}
