import { useCallback, useState } from 'react';

/**
 * The temporary passwords waiting to be read. Each can be shown only once, so a second reset queues behind the
 * first instead of replacing it.
 *
 * @returns {{current: {username: string, password: string}|undefined,
 *   show: (info: {username: string, password: string}) => void, dismiss: () => void}}
 */
export default function useTempPasswords() {
  const [queue, setQueue] = useState([]);
  // One reset answers every press that shared it, so the same password is queued once.
  const show = useCallback((info) => setQueue((waiting) => (
    waiting.some((other) => other.username === info.username && other.password === info.password)
      ? waiting
      : [...waiting, info])), []);
  const dismiss = useCallback(() => setQueue((waiting) => waiting.slice(1)), []);
  return { current: queue[0], show, dismiss };
}
