import PropTypes from 'prop-types';
import AskReadyPanel from './cost/AskReadyPanel.jsx';
import RunsCostView from './cost/RunsCostView.jsx';
import RunsDayView from './day/RunsDayView.jsx';
import RunsTimingView from './timing/RunsTimingView.jsx';
import WeatherCallsView from './weather/WeatherCallsView.jsx';
import { DEFAULT_MEASURE } from '../../utils/runsQuery.js';

/**
 * The view under the tabs: Day, Cost trends, Timing or Weather calls, whichever the address names.
 *
 * @param {object} props
 * @param {object} props.address the address's query and its handlers ({@code useRunsAddress})
 * @param {object} props.views the served views and their parameters ({@code useRunsViews})
 * @param {string|null} [props.selectedKey] the Day row whose panel is open
 * @param {boolean} props.panelOpen whether a panel is open
 * @param {(row: object) => void} props.onOpenDetail a Day row's "Open run detail"
 */
export default function RunsViewBody({ address, views, selectedKey = null, panelOpen, onOpenDetail }) {
  const {
    query, handleDatePress, handleFilterChange, handleParams, handleOpenDay,
  } = address;
  if (query.view === 'day') {
    return (
      <RunsDayView
        day={views.day}
        date={query.date}
        onDateChange={handleDatePress}
        filter={query.filter}
        onFilterChange={handleFilterChange}
        selectedKey={selectedKey}
        panelOpen={panelOpen}
        onOpenDetail={onOpenDetail}
      />
    );
  }
  if (query.view === 'cost') {
    return (
      <>
        <RunsCostView
          cost={views.cost}
          range={views.costRange}
          onRangeChange={(range) => handleParams({ range })}
          selected={query.type}
          onSelect={(type) => handleParams({ type })}
          onOpenDay={handleOpenDay}
        />
        <AskReadyPanel ask={views.ask} />
      </>
    );
  }
  if (query.view === 'weather') {
    return (
      <WeatherCallsView
        weather={views.weather}
        range={views.weatherRange}
        onRangeChange={(range) => handleParams({ range })}
      />
    );
  }
  return (
    <RunsTimingView
      timing={views.timing}
      type={views.timingType}
      onTypeChange={(type) => handleParams({ type, measure: DEFAULT_MEASURE })}
      range={views.timingRange}
      onRangeChange={(range) => handleParams({ range })}
      measure={views.timingMeasure}
      onMeasureChange={(measure) => handleParams({ measure })}
      onOpenDay={handleOpenDay}
    />
  );
}

RunsViewBody.propTypes = {
  address: PropTypes.shape({
    query: PropTypes.object.isRequired,
    handleDatePress: PropTypes.func.isRequired,
    handleFilterChange: PropTypes.func.isRequired,
    handleParams: PropTypes.func.isRequired,
    handleOpenDay: PropTypes.func.isRequired,
  }).isRequired,
  views: PropTypes.shape({
    day: PropTypes.object.isRequired,
    cost: PropTypes.object.isRequired,
    ask: PropTypes.object.isRequired,
    costRange: PropTypes.oneOfType([PropTypes.number, PropTypes.string]).isRequired,
    timing: PropTypes.object.isRequired,
    timingType: PropTypes.string.isRequired,
    timingRange: PropTypes.number.isRequired,
    timingMeasure: PropTypes.string.isRequired,
    weather: PropTypes.object.isRequired,
    weatherRange: PropTypes.number.isRequired,
  }).isRequired,
  selectedKey: PropTypes.string,
  panelOpen: PropTypes.bool.isRequired,
  onOpenDetail: PropTypes.func.isRequired,
};
