import { useEffect, useState, useSyncExternalStore } from 'react';
import { refreshTideData, backfillTideData } from '../api/forecastApi';
import { enrichBortle } from '../api/auroraApi';
import { submitScheduledBatch, submitJfdiBatch } from '../api/batchApi';
import { runBriefing } from '../api/briefingApi.js';
import {
  claimPaidRun, dropRunAnswer, keepRunAnswer, releasePaidRun, runAnswer,
  runSession, startRunKey, startRunOut, subscribePaidRuns,
} from '../utils/paidRuns.js';
import { BUSY_MESSAGE, UNANSWERED_START } from '../utils/startRunOptions.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { noAnswer } from '../utils/noAnswer.js';

/** What a failed start says: a 409 in the server's own words, else that no answer came, else the option's sentence. */
function failureLine(err, failure) {
  if (err?.response?.status === 409) return apiErrorMessage(err, BUSY_MESSAGE);
  return noAnswer(err) ? UNANSWERED_START : failure(err);
}

/**
 * What to say of a region batch with a half that was not sent: the warning first, then what did go. The batch id is
 * given only when there is no run to find it on.
 */
function halfSentLine({ failedHalf, requestCount, batchId, jobRunId }) {
  const sent = failedHalf === 'inland' ? 'Coastal' : 'Inland';
  const count = `${requestCount} request${requestCount === 1 ? '' : 's'}`;
  return `The ${failedHalf} half was not sent. Check the logs. ${sent} submitted: ${count}`
    + `${jobRunId ? '' : `, batch ${batchId}`}.`;
}

/**
 * Says the answer kept in {@code utils/paidRuns.js}, once: it moves to this view's status line and leaves the store.
 * A {@code held} line arrives as its panel is closing, so it waits for the next panel to open.
 */
function useKeptAnswer(setRunStatus, onAnswerSaid) {
  const kept = useSyncExternalStore(subscribePaidRuns, runAnswer);
  const [atOpening] = useState(runAnswer);
  useEffect(() => {
    if (!kept || (kept.held && kept !== atOpening)) return;
    onAnswerSaid?.(kept);
    setRunStatus({ type: kept.type, message: kept.message });
    dropRunAnswer();
  }, [kept, atOpening, setRunStatus, onAnswerSaid]);
}

/**
 * The option whose request is out, or null. Followed with state, not {@code useSyncExternalStore}: that renders at
 * once, which splits an answer's updates (the run to open, the list to reload) into two renders, and the run is read
 * twice.
 */
function useStartRunOut() {
  const [out, setOut] = useState(startRunOut);
  useEffect(() => {
    const follow = () => setOut(startRunOut());
    // Asked again here: a claim may have changed between the render and this subscription.
    follow();
    return subscribePaidRuns(follow);
  }, []);
  return out;
}

/**
 * Starts the runs that need no further choice (all but the aurora forecast). A start claims the option's key in
 * {@code utils/paidRuns.js}, clears the status line, and routes the outcome. A response with a job run id opens that
 * run; one without finishes with a toast. A region batch with a half that was not sent is also kept, for the panel to
 * say when next opened. A 409 shows the server's sentence, or the busy one where it gives none; any
 * other failure shows the option's own. A failure is kept there until a caller of this hook is on screen to say it,
 * and so is a success whose view the reader has left.
 *
 * @param {object} args
 * @param {object} args.runState the status setter and {@code isHere} ({@code useStartRunState})
 * @param {(jobRunId: number, warning?: string) => void} args.onRunStarted called after a start that returned a job run
 *     id, with the half-sent warning when there is one
 * @param {(message: string) => void} args.onFinished called after a start with no id, with the line to toast
 * @param {(line: {option: string, type: string, message: string, held?: boolean}) => void} [args.onAnswerSaid] told of
 *     a kept answer as it is said
 * @returns {{anyRunning: boolean, optionOut: (string|null), start: (key: string, regionIds: (number[]|null)) => void}}
 *     {@code optionOut} is the option whose request is out; {@code regionIds} is read by the two batch options only,
 *     and nothing is sent while anything is running
 */
export default function useStartRun({ runState, onRunStarted, onFinished, onAnswerSaid = undefined }) {
  const { setRunStatus, runningAuroraForecast, isHere } = runState;
  const optionOut = useStartRunOut();
  const anyRunning = optionOut !== null || Boolean(runningAuroraForecast);
  useKeptAnswer(setRunStatus, onAnswerSaid);

  const execute = async (option, call, failure, noIdMessage = (result) => result?.status || 'Started.') => {
    const key = startRunKey(option);
    // Asked of the store, so that two presses in one tick make one request.
    if (runningAuroraForecast || startRunOut() !== null || !claimPaidRun(key)) return;
    const sentIn = runSession();
    setRunStatus(null);
    let result;
    try {
      result = await call();
    } catch (err) {
      keepRunAnswer({ option, type: 'error', message: failureLine(err, failure) }, sentIn);
      return;
    } finally {
      // Before the callbacks: the store re-renders at once, which would split their updates into two renders.
      releasePaidRun(key);
    }
    let message = 'The run has started. Find it in Runs.';
    if (result?.jobRunId) {
      // A half not sent is said at once as well, over the run that opens.
      onRunStarted(result.jobRunId, ...(result.failedHalf ? [halfSentLine(result)] : []));
    } else {
      message = noIdMessage(result);
      onFinished(message);
    }
    if (result?.failedHalf) {
      keepRunAnswer({ option, type: 'error', message: halfSentLine(result), held: true }, sentIn);
    } else if (!isHere()) {
      keepRunAnswer({ option, type: 'success', message }, sentIn);
    }
  };

  // An emptied selection is never sent: the API reads an empty list as it reads null, which is every region.
  const submitBatch = (option, label, submit, regionIds) => {
    if (regionIds?.length === 0) return;
    void execute(
      option,
      () => submit(regionIds),
      () => `${label} submission failed. Check the logs.`,
      (result) => {
        if (result?.failedHalf) return halfSentLine(result);
        return result?.batchId
          ? `${label} submitted: ${result.requestCount} request(s), batch ${result.batchId}.`
          : 'Started.';
      },
    );
  };

  const start = (key, regionIds) => {
    switch (key) {
      case 'scheduled-batch':
        submitBatch(key, 'Scheduled batch', submitScheduledBatch, regionIds);
        break;
      case 'jfdi-batch':
        submitBatch(key, 'JFDI batch', submitJfdiBatch, regionIds);
        break;
      case 'briefing':
        void execute(key, runBriefing, () => 'Briefing refresh failed. Check the logs.');
        break;
      case 'tide-data':
        void execute(key, refreshTideData, () => 'Tide data refresh failed. Check the logs.');
        break;
      case 'tide-history':
        void execute(key, backfillTideData, () => 'Tide backfill failed. Check the logs.');
        break;
      default:
        void execute(
          key,
          enrichBortle,
          (err) => (err?.response?.status === 400
            ? 'Light pollution API key not configured.'
            : 'Light pollution refresh failed.'),
        );
    }
  };

  return { anyRunning, optionOut, start };
}
