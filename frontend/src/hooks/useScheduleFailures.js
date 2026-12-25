import { useCallback, useState } from 'react';

/**
 * Schedule save failures that arrived after their editor was left, kept per job so each is said with its own job and
 * nowhere else, until that job is edited or saved again.
 *
 * @returns {{failureOf: (jobKey: string) => (string|null), report: (jobKey: string, message: string) => void,
 *   clear: (jobKey: string) => void}}
 */
export default function useScheduleFailures() {
  const [failures, setFailures] = useState({});
  const report = useCallback((jobKey, message) => setFailures((f) => ({ ...f, [jobKey]: message })), []);
  const clear = useCallback((jobKey) => setFailures((f) => ({ ...f, [jobKey]: null })), []);
  const failureOf = (jobKey) => failures[jobKey] ?? null;
  return { failureOf, report, clear };
}
