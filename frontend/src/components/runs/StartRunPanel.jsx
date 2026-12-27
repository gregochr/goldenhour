import { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useAuth } from '../../context/AuthContext';
import { useAuroraStatus } from '../../hooks/useAuroraStatus.js';
import useStartRun from '../../hooks/useStartRun.js';
import useStartRunScope from '../../hooks/useStartRunScope.js';
import PanelShell from '../data/PanelShell.jsx';
import AuroraForecastModal from '../AuroraForecastModal';
import AuroraSimulateModal from '../AuroraSimulateModal';
import StartRunFooter from './StartRunFooter.jsx';
import StartRunOptions from './StartRunOptions.jsx';
import StartRunSimulationRow from './StartRunSimulationRow.jsx';
import StartRunStatus from './StartRunStatus.jsx';
import useOnScreen from '../../hooks/useOnScreen.js';
import usePaidRunOut from '../../hooks/usePaidRunOut.js';
import { AURORA_FORECAST_RUN, keepRunAnswer, runSession } from '../../utils/paidRuns.js';
import { BUSY_MESSAGE, isBatchOption, waitingLine } from '../../utils/startRunOptions.js';

/**
 * The Start a run panel's status line, and what is true of the view holding it. {@code RunsView} holds them (not the
 * panel) so that closing and reopening the panel keeps the message; the panel makes its own when it is rendered on its
 * own. What is in flight, and the answer not yet said, are not held here: they are in {@code utils/paidRuns.js}, so
 * they outlive the whole view.
 *
 * @returns {object} {@code runningAuroraForecast}, {@code runStatus} and {@code setRunStatus}, {@code taken} and
 *     {@code setTaken} (a run has come back to this opening of the panel), and {@code isHere}, which answers whether
 *     the holder is still on screen
 */
export function useStartRunState() {
  const [runStatus, setRunStatus] = useState(null);
  const [taken, setTaken] = useState(false);
  const runningAuroraForecast = usePaidRunOut(AURORA_FORECAST_RUN);
  const isHere = useOnScreen();
  return { runningAuroraForecast, taken, setTaken, runStatus, setRunStatus, isHere };
}

/** What the panel says if it is still on screen once its run has come back. */
const STARTED = { type: 'success', message: 'The run has started. Find it in Runs.' };

/**
 * A run that has come back leaves the panel on its way out. Its going can be held for the history, or given way to a
 * press of the reader's, so {@code taken} keeps Start off until another run is chosen or the panel is opened afresh:
 * a second press must not send the run again. Reset on opening, not on closing, so an answer that arrives while the
 * panel is closed does not leave the next one off.
 *
 * <p>The aurora forecast marks only the panel that sent it, if that is still standing: a later opening is offered
 * Start again, since Start there only opens the night selector and sends nothing.
 */
function useTakenRun({ taken, setTaken }, onRunStarted, onFinished, onHeldSaid) {
  const standing = useRef(false);
  useEffect(() => {
    standing.current = true;
    setTaken(false);
    return () => { standing.current = false; };
  }, [setTaken]);
  const runStarted = (...started) => {
    setTaken(true);
    onRunStarted(...started);
  };
  const finished = (line) => {
    setTaken(true);
    onFinished(line);
  };
  const forecastFinished = (line) => {
    if (standing.current) setTaken(true);
    onFinished(line);
  };
  // A kept success is a run that has come back, so it takes Start as one that comes back to an open panel does.
  const keptSaid = ({ option, type, message, held }, choose) => {
    if (held) onHeldSaid?.(message);
    choose(option);
    if (type === 'success') setTaken(true);
  };
  return { taken, setTaken, runStarted, finished, forecastFinished, keptSaid };
}

/**
 * The run that is out and that this opening of the panel did not send, which is then the chosen option.
 */
function useWaitingRun(optionOut, selected, setSelected) {
  const [sent, markSent] = useState(null);
  const waitingFor = optionOut === sent ? null : optionOut;
  if (waitingFor && waitingFor !== selected) setSelected(waitingFor);
  return { waitingFor, markSent };
}

/**
 * The status line: busy with an aurora run sent from elsewhere, else the panel's own message, else that a run it did
 * not send is still out, else that its run started.
 */
function statusLine({ busy, runStatus, waitingFor, taken }) {
  if (busy) return { type: 'error', message: BUSY_MESSAGE };
  if (runStatus) return runStatus;
  if (waitingFor) return { type: 'waiting', message: waitingLine(waitingFor) };
  return taken ? STARTED : null;
}

/** The line to toast when the aurora forecast dialog's run has finished. */
function auroraForecastLine(result) {
  const nightCount = result.nights?.length ?? 0;
  const scored = result.nights?.reduce((sum, n) => sum + (n.locationsScored ?? 0), 0) ?? 0;
  return `Aurora forecast complete: ${nightCount} night${nightCount !== 1 ? 's' : ''}, ${scored} location${scored !== 1 ? 's' : ''} scored. Cost: ${result.estimatedCost ?? '—'}.`;
}

/**
 * The aurora forecast's night selector: whether it is up, opening it, and what its finished run does.
 */
function useAuroraDialog(isHere, forecastFinished) {
  const [shown, setShown] = useState(false);
  // The sign-in the dialog was opened in: its run is sent, and answered, after this.
  const sentIn = useRef(0);
  const open = () => {
    sentIn.current = runSession();
    setShown(true);
  };
  const close = () => setShown(false);
  const complete = (result) => {
    const message = auroraForecastLine(result);
    // The view may have been left while the dialog's run was out; the next panel then says it.
    if (!isHere()) keepRunAnswer({ option: 'aurora-forecast', type: 'success', message }, sentIn.current);
    forecastFinished(message);
  };
  return { shown, open, close, complete };
}

/**
 * The Start a run panel ({@code #manage/runs/start}, runs-redesign-plan.md §5.3, R3): a choice of runs in two radio
 * groups (Forecast, Data refresh), the selected one expanding its scope inline, and the aurora simulation row under
 * Testing. The footer carries the scope, Cancel and {@code Start {option}}.
 *
 * <p>A start that returns a {@code jobRunId} hands it to {@code onRunStarted} ({@code RunsView} sets the run
 * {@code RunProgressPanel} follows, reloads the list's head and opens that run's panel). A start with no id, and the
 * aurora forecast's modal on completing, call {@code onFinished} with the line to toast ({@code RunsView} reloads the
 * head and closes this panel). A 409 shows the server's sentence here. What is in flight is in {@code utils/paidRuns.js},
 * so closing and reopening the panel, or leaving the screen and coming back, keeps the guard; a failure that arrives
 * meanwhile is said when the panel is next open, with its option chosen.
 *
 * @param {object} props
 * @param {(jobRunId: number, warning?: string) => void} props.onRunStarted called after a start that returned a job run
 *     id, with the half-sent warning when there is one
 * @param {(message: string) => void} [props.onHeldSaid] told when this panel says a held line
 * @param {(message: string) => void} props.onFinished called after a start with no id, with the line to toast
 * @param {() => void} props.onClose closes the panel
 * @param {object} [props.runState] the lifted status line ({@link useStartRunState}), when the caller holds it
 */
export default function StartRunPanel({
  onRunStarted, onFinished, onClose, onHeldSaid = undefined, runState = undefined,
}) {
  const { isAdmin } = useAuth();
  const ownState = useStartRunState();
  const state = runState ?? ownState;
  const { runStatus, setRunStatus } = state;
  const [selected, setSelected] = useState('scheduled-batch');
  const [showSimulateModal, setShowSimulateModal] = useState(false);
  const { status: auroraStatus } = useAuroraStatus();
  const coverage = useStartRunScope();
  const { taken, setTaken, runStarted, finished, forecastFinished, keptSaid } = useTakenRun(state, onRunStarted, onFinished, onHeldSaid);
  const { anyRunning, optionOut, start } = useStartRun({
    runState: state, onRunStarted: runStarted, onFinished: finished, onAnswerSaid: (line) => keptSaid(line, setSelected),
  });
  const { waitingFor, markSent } = useWaitingRun(optionOut, selected, setSelected);

  const aurora = useAuroraDialog(state.isHere, forecastFinished);

  const selectOption = (key) => {
    setSelected(key);
    setTaken(false);
    setRunStatus(null);
  };

  // An explicitly emptied batch selection is NOT "all", and is never submitted: the API reads an empty list exactly as
  // it reads null ("null or empty means all regions"), so sending it would run the whole roster the screen has just
  // said is excluded. The Start button is disabled, and the handler refuses too.
  const batchEmpty = isBatchOption(selected) && coverage.regions.length > 0 && coverage.batchSelection.size === 0;

  const handleStart = () => {
    if (anyRunning || taken) return;
    if (selected === 'aurora-forecast') {
      aurora.open();
    } else if (!batchEmpty) {
      markSent(selected);
      start(selected, coverage.regionIdsForRun());
    }
  };

  return (
    <PanelShell
      title="Start a run"
      subtitle="Runs start straight away and appear at the top of the list."
      onClose={onClose}
      testIdPrefix="start-run-panel"
      footer={isAdmin ? (
        <>
          {/* Above the buttons, outside the scrolling body, so that an answer is in view wherever that is scrolled. */}
          <StartRunStatus
            status={statusLine({
              // Not while this panel's own dialog is up: that run is the one the reader has just started.
              busy: state.runningAuroraForecast && !aurora.shown, runStatus, waitingFor, taken,
            })}
          />
          <StartRunFooter
            selected={selected}
            coverage={coverage}
            disabled={anyRunning || taken || batchEmpty}
            onCancel={onClose}
            onStart={handleStart}
          />
        </>
      ) : null}
    >
      {isAdmin && (
        <div data-testid="start-run-card">
          <StartRunOptions selected={selected} onSelect={selectOption} disabled={anyRunning} coverage={coverage} />
          <StartRunSimulationRow
            simulated={Boolean(auroraStatus?.simulated)}
            onSimulate={() => setShowSimulateModal(true)}
          />
        </div>
      )}

      {/* Aurora forecast night selector modal */}
      {aurora.shown && <AuroraForecastModal onClose={aurora.close} onComplete={aurora.complete} />}

      {/* Aurora simulation modal */}
      {showSimulateModal && (
        <AuroraSimulateModal
          isActive={auroraStatus?.simulated === true}
          onClose={() => setShowSimulateModal(false)}
          onSuccess={(msg) => {
            setRunStatus({ type: 'success', message: msg });
          }}
        />
      )}
    </PanelShell>
  );
}

StartRunPanel.propTypes = {
  onRunStarted: PropTypes.func.isRequired,
  onFinished: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  onHeldSaid: PropTypes.func,
  runState: PropTypes.object,
};
