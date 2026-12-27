import { useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import AccuracyChart from './AccuracyChart.jsx';
import AllModelsTable from './AllModelsTable.jsx';
import { LaneCard, VerdictCard } from './LaneCards.jsx';
import VersionCompare from './VersionCompare.jsx';
import {
  DEFAULT_SKY_EVAL_RANGE, chartModels, inUseModels, quickInUseModels, shownModels, toggleModel,
} from '../../utils/skyEvalChart.js';

/**
 * The Models tab: verdict card, the two production lane cards, accuracy over time, "Did a change make ratings
 * worse?" and the All models table. Which models the chart shows is shared by its chips and the table's
 * rows; the chart's period is separate. Neither is remembered. The lane cards never follow either.
 *
 * @param {object} props
 * @param {object} props.overview the served overview
 * @param {Date} props.now the moment ages and the chart's right edge are measured to
 * @param {(models: string[]) => void} props.onRunCheck opens the Run a check panel prefilled with these models
 * @param {(model: string) => void} props.onSeeFixtures opens the Fixtures tab on that model
 */
export default function ModelsTab({ overview, now, onRunCheck, onSeeFixtures }) {
  const [selection, setSelection] = useState({ kind: 'all' });
  const [range, setRange] = useState(DEFAULT_SKY_EVAL_RANGE);
  const { head, lanes, models, sessions, versions, verdict, comparisons, monthlyNotes } = overview;
  const available = useMemo(() => chartModels(sessions, models), [sessions, models]);
  const production = useMemo(() => inUseModels(lanes), [lanes]);
  const inUse = useMemo(() => quickInUseModels(lanes, available), [lanes, available]);
  const shown = useMemo(() => shownModels(selection, available, inUse), [selection, available, inUse]);
  const onToggle = (model) => setSelection((cur) => toggleModel(cur, model, available, inUse));
  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="sky-eval-models-tab">
      <VerdictCard verdict={verdict} head={head} models={models} now={now} />
      <div className="grid grid-cols-2 gap-4 max-[999px]:grid-cols-[minmax(0,1fr)]" data-testid="sky-eval-lanes">
        {lanes.map((lane) => (
          <LaneCard
            key={lane.runType}
            lane={lane}
            stats={models.find((m) => m.model === lane.model)}
            models={models}
            head={head}
            now={now}
            onRunCheck={onRunCheck}
            onSeeFixtures={onSeeFixtures}
          />
        ))}
      </div>
      <AccuracyChart
        sessions={sessions}
        models={models}
        versions={versions}
        production={production}
        available={available}
        shown={shown}
        selection={selection}
        onQuick={(kind) => setSelection({ kind })}
        onToggle={onToggle}
        range={range}
        onRangeChange={setRange}
        now={now}
      />
      <VersionCompare comparisons={comparisons} now={now} />
      <AllModelsTable
        models={models}
        lanes={lanes}
        head={head}
        available={available}
        shown={shown}
        onToggle={onToggle}
        monthlyNotes={monthlyNotes}
        now={now}
      />
    </div>
  );
}

ModelsTab.propTypes = {
  overview: PropTypes.shape({
    head: PropTypes.object,
    lanes: PropTypes.array.isRequired,
    models: PropTypes.array.isRequired,
    sessions: PropTypes.array.isRequired,
    versions: PropTypes.array.isRequired,
    verdict: PropTypes.object.isRequired,
    comparisons: PropTypes.array.isRequired,
    monthlyNotes: PropTypes.arrayOf(PropTypes.string),
  }).isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
  onRunCheck: PropTypes.func.isRequired,
  onSeeFixtures: PropTypes.func.isRequired,
};
