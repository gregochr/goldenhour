import { useState } from 'react';
import PropTypes from 'prop-types';
import { useRunCheck } from '../../hooks/useRunCheck.js';
import { useSkyEvalOverview } from '../../hooks/useSkyEvalOverview.js';
import { modelLabel } from '../../utils/modelLabels.js';
import { appNow } from '../../utils/rewind.js';
import {
  DEFAULT_TAB, SKY_EVAL_TABS, TAB_STORAGE_KEY, isKnownTab,
} from '../../utils/skyEval.js';
import ErrorBanner from '../shared/ErrorBanner.jsx';
import ModelsTab from './ModelsTab.jsx';
import FixturesTab from './FixturesTab.jsx';
import RunCheckPanel from './RunCheckPanel.jsx';
import RunsTab from './RunsTab.jsx';

const TAB_LABELS = { models: 'Models', fixtures: 'Fixtures', runs: 'Runs' };

/** The remembered tab, validated against the allowlist; storage that is missing or throws reads as the default. */
function readTab() {
  try {
    const stored = window.localStorage.getItem(TAB_STORAGE_KEY);
    return isKnownTab(stored) ? stored : DEFAULT_TAB;
  } catch {
    return DEFAULT_TAB;
  }
}

/** Remembers the tab; a storage failure is ignored (the choice lasts for this visit only). */
function writeTab(tab) {
  try {
    window.localStorage.setItem(TAB_STORAGE_KEY, tab);
  } catch {
    // storage unavailable
  }
}

/** The page title and the button that opens and closes the Run a check panel. */
function ViewHeader({ disabled, onToggleCheck }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h2 className="text-[26px] font-extrabold leading-none tracking-[-0.01em]">Sky Eval</h2>
      <span className="ml-auto flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleCheck}
          disabled={disabled}
          className="min-h-8 cursor-pointer whitespace-nowrap rounded-lg bg-ink px-3 py-1.5 text-ctl font-medium text-on-ink focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-40"
          data-testid="sky-eval-open-check"
        >
          Run a check
        </button>
      </span>
    </div>
  );
}

ViewHeader.propTypes = { disabled: PropTypes.bool.isRequired, onToggleCheck: PropTypes.func.isRequired };

/** Under the title: the fixture count, the weekly schedule and the way to edit it. */
function SubLine({ fixtureCount, schedule }) {
  const scheduleLine = scheduleSentence(schedule);
  return (
    <p className="-mt-2 flex flex-wrap items-baseline gap-1.5 text-row text-ink-3" data-testid="sky-eval-subline">
      <span>Sky-rating calibration</span>
      <span aria-hidden="true">{'·'}</span>
      <span data-testid="sky-eval-fixture-count">{fixtureCount} fixtures</span>
      <span aria-hidden="true">{'·'}</span>
      <span>
        {scheduleLine.prefix}
        {scheduleLine.models && <b className="font-medium text-ink-2">{scheduleLine.models}</b>}
      </span>
      <a
        href="#manage/scheduler/sky_rating_eval"
        className="text-row text-tide hover:text-tide-light focus-visible:outline-2 focus-visible:outline-focus"
        data-testid="sky-eval-edit-scheduler"
      >
        Edit in Scheduler
      </a>
    </p>
  );
}

SubLine.propTypes = {
  fixtureCount: PropTypes.number.isRequired,
  schedule: PropTypes.shape({
    label: PropTypes.string,
    jobStatus: PropTypes.string,
    models: PropTypes.arrayOf(PropTypes.string).isRequired,
  }).isRequired,
};

/** The Models, Fixtures and Runs buttons, with the two counts. */
function TabBar({ tab, fixtureCount, sessionCount, onSelect }) {
  return (
    <div className="flex gap-6 border-b border-line" role="group" aria-label="Sky Eval views">
      {SKY_EVAL_TABS.map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={tab === key}
          onClick={() => onSelect(key)}
          className={`-mb-px flex cursor-pointer items-baseline gap-2 border-b-2 pb-[9px] text-sm font-semibold focus-visible:outline-2 focus-visible:outline-focus ${
            tab === key ? 'border-ink text-ink' : 'border-transparent text-ink-3 hover:text-ink'
          }`}
          data-testid={`sky-eval-tab-${key}`}
        >
          {TAB_LABELS[key]}
          {key === 'fixtures' && <small className="tabular-nums text-meta font-normal text-ink-3">{fixtureCount}</small>}
          {key === 'runs' && <small className="tabular-nums text-meta font-normal text-ink-3">{sessionCount} sessions</small>}
        </button>
      ))}
    </div>
  );
}

TabBar.propTypes = {
  tab: PropTypes.oneOf(SKY_EVAL_TABS).isRequired,
  fixtureCount: PropTypes.number.isRequired,
  sessionCount: PropTypes.number.isRequired,
  onSelect: PropTypes.func.isRequired,
};

/**
 * Sky Eval (Operations, Testing): the test harness for sky-rating accuracy, built around which model to run in
 * production, whether a change made ratings worse, and a quick check. One read of {@code GET /overview} feeds
 * every tab; it refetches after a check is submitted and every few seconds while any session is running.
 */
export default function SkyEvalView() {
  const {
    overview, loadError, load, expectRun, openSessionId, toggleSession, selectableModels,
  } = useSkyEvalOverview();
  const [tab, setTabState] = useState(readTab);
  const [fixturesModel, setFixturesModel] = useState(null);

  const setTab = (next) => {
    setTabState(next);
    writeTab(next);
  };

  const {
    panelOpen, panelKey, prefill, submitting, submitError, panelRef, openPanel, closePanel, submit,
  } = useRunCheck({ expectRun, load, onStarted: () => setTab('runs') });

  // The "See which fixtures" and "Fixtures →" links: the Fixtures tab with that model preselected.
  const seeFixtures = (model) => {
    setFixturesModel(model);
    setTab('fixtures');
  };

  // The Fixtures button itself forgets a link's preselection.
  const selectTab = (key) => {
    if (key === 'fixtures' && tab !== 'fixtures') setFixturesModel(null);
    setTab(key);
  };

  const now = appNow();

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="sky-eval-view">
      <ViewHeader
        disabled={!overview || submitting}
        onToggleCheck={() => (panelOpen ? closePanel() : openPanel(null))}
      />

      {overview && <SubLine fixtureCount={overview.fixtures.length} schedule={overview.schedule} />}

      <ErrorBanner message={loadError} data-testid="sky-eval-load-error" />

      {overview && panelOpen && (
        <div ref={panelRef} className="scroll-mt-4">
          <RunCheckPanel
            key={panelKey}
            overview={overview}
            selectableModels={selectableModels}
            initialModels={prefill}
            submitting={submitting}
            error={submitError}
            onSubmit={submit}
            onClose={closePanel}
          />
        </div>
      )}

      {!overview && !loadError && (
        <p className="text-sm text-ink-3" data-testid="sky-eval-loading">Loading{'…'}</p>
      )}

      {overview && (
        <>
          <TabBar
            tab={tab}
            fixtureCount={overview.fixtures.length}
            sessionCount={overview.sessions.length}
            onSelect={selectTab}
          />

          {tab === 'models' && <ModelsTab overview={overview} now={now} onRunCheck={openPanel} onSeeFixtures={seeFixtures} />}
          {tab === 'fixtures' && <FixturesTab overview={overview} preselected={fixturesModel} />}
          {tab === 'runs' && (
            <RunsTab
              sessions={overview.sessions}
              versions={overview.versions}
              openId={openSessionId}
              onToggle={toggleSession}
              onSeeFixtures={seeFixtures}
              now={now}
            />
          )}
        </>
      )}
    </div>
  );
}

/**
 * The header sub-line's schedule part: the served label, then "on {models}" while the weekly run is active and
 * has models.
 *
 * @param {{label: string, jobStatus: string, models: string[]}} schedule the served schedule
 * @returns {{prefix: string, models: string}} the text before the models, and the bold model names
 */
function scheduleSentence(schedule) {
  const names = schedule.models.map(modelLabel).join(', ');
  const active = schedule.jobStatus === 'ACTIVE';
  if (!active || names === '') return { prefix: schedule.label, models: '' };
  return { prefix: `${schedule.label}, on `, models: names };
}
