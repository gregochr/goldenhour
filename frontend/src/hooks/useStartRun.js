import { useRef } from 'react';
import { refreshTideData, backfillTideData } from '../api/forecastApi';
import { enrichBortle } from '../api/auroraApi';
import { submitScheduledBatch, submitJfdiBatch } from '../api/batchApi';
import { runBriefing } from '../api/briefingApi.js';
import { BUSY_MESSAGE } from '../utils/startRunOptions.js';
import { apiErrorMessage } from '../utils/apiError.js';

/**
 * Starts the runs that need no further choice (all but the aurora forecast). A start raises the option's in-flight
 * flag, clears the status line, and routes the outcome. A response with a job run id opens that run; one without
 * finishes with a toast; a 409 shows the busy sentence; any other failure shows the option's own sentence.
 *
 * @param {object} args
 * @param {object} args.runState the flags, the status setter and their setters ({@code useStartRunState})
 * @param {(jobRunId: number) => void} args.onRunStarted called after a start that returned a job run id
 * @param {(message: string) => void} args.onFinished called after a start with no id, with the line to toast
 * @returns {{anyRunning: boolean, start: (key: string, regionIds: (number[]|null)) => void}} {@code regionIds} is
 *     read by the two batch options only, and nothing is sent while anything is running
 */
export default function useStartRun({ runState, onRunStarted, onFinished }) {
  const {
    runningTide, setRunningTide, runningBackfill, setRunningBackfill, runningLightPollution, setRunningLightPollution,
    runningBriefing, setRunningBriefing, runningScheduledBatch, setRunningScheduledBatch, runningJfdiBatch,
    setRunningJfdiBatch, setRunStatus, runningAuroraForecast,
  } = runState;
  // Two presses in one tick both see the flags still down; this is set before either can be sent twice.
  const sending = useRef(false);

  const anyRunning = runningTide || runningBackfill || runningLightPollution || runningBriefing
    || runningScheduledBatch || runningJfdiBatch || Boolean(runningAuroraForecast);

  const execute = async (
    setRunning, call, failure, noIdMessage = (result) => result?.status || 'Started.', busy = () => BUSY_MESSAGE,
  ) => {
    if (anyRunning || sending.current) return;
    sending.current = true;
    setRunning(true);
    setRunStatus(null);
    try {
      const result = await call();
      if (result?.jobRunId) {
        onRunStarted(result.jobRunId);
      } else {
        onFinished(noIdMessage(result));
      }
    } catch (err) {
      const message = err?.response?.status === 409 ? busy(err) : failure(err);
      setRunStatus({ type: 'error', message });
    } finally {
      sending.current = false;
      setRunning(false);
    }
  };

  // An emptied selection is never sent: the API reads an empty list as it reads null, which is every region.
  const submitBatch = (setRunning, label, submit, regionIds) => {
    if (regionIds?.length === 0) return;
    void execute(
      setRunning,
      () => submit(regionIds),
      () => `${label} submission failed. Check the logs.`,
      (result) => (result?.batchId
        ? `${label} submitted: ${result.requestCount} request(s), batch ${result.batchId}.`
        : 'Started.'),
      // A batch refused while another is being sent says so in the server's words.
      (err) => apiErrorMessage(err, BUSY_MESSAGE),
    );
  };

  const start = (key, regionIds) => {
    switch (key) {
      case 'scheduled-batch':
        submitBatch(setRunningScheduledBatch, 'Scheduled batch', submitScheduledBatch, regionIds);
        break;
      case 'jfdi-batch':
        submitBatch(setRunningJfdiBatch, 'JFDI batch', submitJfdiBatch, regionIds);
        break;
      case 'briefing':
        void execute(setRunningBriefing, runBriefing, () => 'Briefing refresh failed. Check the logs.');
        break;
      case 'tide-data':
        void execute(setRunningTide, refreshTideData, () => 'Tide data refresh failed. Check the logs.');
        break;
      case 'tide-history':
        void execute(setRunningBackfill, backfillTideData, () => 'Tide backfill failed. Check the logs.');
        break;
      default:
        void execute(
          setRunningLightPollution,
          enrichBortle,
          (err) => (err?.response?.status === 400
            ? 'Light pollution API key not configured.'
            : 'Light pollution refresh failed.'),
        );
    }
  };

  return { anyRunning, start };
}
