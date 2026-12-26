import { useRef, useState } from 'react';
import { previewSchedule } from '../api/schedulerApi.js';
import { UK_ZONE } from '../utils/mapDates.js';

/**
 * Saves the cron the server built for the proposal, once per press. If the check itself failed, the server is asked
 * once more first, so the cron saved is still the one it builds.
 *
 * @param {object} args
 * @param {object} args.job the served job
 * @param {string} args.status the preview's status
 * @param {object|null} args.preview the server's answer
 * @param {object|null} args.body the proposal
 * @param {(job: object, cron: string, options: {timeZone: string}) => Promise<void>} args.onSave saves the cron;
 *   rejects on failure
 * @param {(message: string) => void} [args.onFailed] told why a press saved nothing
 * @returns {{saving: boolean, error: string|null, save: () => Promise<void>}} {@code save} does nothing while a
 *   save is in flight; the caller keeps it off while the proposal cannot be saved
 */
export default function useCronSave({ job, status, preview, body, onSave, onFailed }) {
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);

  const fail = (message) => {
    setError(message);
    onFailed?.(message);
  };

  const save = async () => {
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    setError(null);
    try {
      let cron = status === 'ready' ? preview.cronExpression : null;
      if (!cron) {
        // The check itself failed: ask the server once more, so the cron saved is still the one it builds.
        const fresh = await previewSchedule(job.jobKey, body);
        if (!fresh.valid) {
          fail(fresh.error);
          return;
        }
        cron = fresh.cronExpression;
      }
      await onSave(job, cron, { timeZone: UK_ZONE });
    } catch {
      fail(`Couldn't save ${job.displayName}'s schedule.`);
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  return { saving, error, save };
}
