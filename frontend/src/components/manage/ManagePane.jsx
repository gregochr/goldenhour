import React, { useCallback } from 'react';
import PropTypes from 'prop-types';
import UserManagementView from '../UserManagementView.jsx';
import LocationManagementView from '../LocationManagementView.jsx';
import RegionManagementView from '../RegionManagementView.jsx';
import AreaManagementView from '../AreaManagementView.jsx';
import RunsView from '../runs/RunsView.jsx';
import ModelSelectionView from '../ModelSelectionView.jsx';
import SchedulerView from '../SchedulerView.jsx';
import TravelDaysView from '../TravelDaysView.jsx';
import SeasonsAdminView from '../SeasonsAdminView.jsx';
import { useSeasons } from '../../context/SeasonsContext.jsx';
import SkyEvalView from '../skyeval/SkyEvalView.jsx';
import HotTopicSimulation from '../HotTopicSimulation.jsx';
import WarningsAdminPanel from '../WarningsAdminPanel.jsx';
import RewindView from '../RewindView.jsx';
import TideManagementView from '../TideManagementView.jsx';
import WaitlistManagementView from '../WaitlistManagementView.jsx';

/** Phone (639px and under): the card is edge to edge, with no border, background or padding of its own. */
const EDGE_CARD_CLASSES = 'card phone:rounded-none phone:border-0 phone:bg-transparent phone:p-0';

/** A tab's view in the plain card. */
function card(view) {
  return <div className="card">{view}</div>;
}

/** A testing tool in a card under its own heading. */
function headedCard(heading, view) {
  return (
    <div className="card flex flex-col gap-4">
      <p className="text-sm font-semibold text-ink">{heading}</p>
      {view}
    </div>
  );
}

/**
 * What each tab draws, from the pane's props. A Map, because the tab name comes from the address: an unknown or
 * inherited name ({@code constructor}) has no entry and draws nothing.
 */
const PANES = new Map(Object.entries({
  users: () => card(<UserManagementView />),
  locations: ({ onPlacesChanged, onAttentionCountChange }) => card(
    <LocationManagementView onLocationsChanged={onPlacesChanged} onAttentionCountChange={onAttentionCountChange} />,
  ),
  regions: () => card(<RegionManagementView />),
  areas: () => card(<AreaManagementView />),
  seasons: () => card(<SeasonsAdminView />),
  tides: () => <div className={EDGE_CARD_CLASSES}><TideManagementView /></div>,
  waitlist: ({ onWaitlistCountChange }) => (
    <div className={EDGE_CARD_CLASSES}>
      <WaitlistManagementView onCountChange={onWaitlistCountChange} />
    </div>
  ),
  runs: ({ activeRunId, onActiveRunChange, onActiveRunClear, onLiveCountChange }) => card(
    <RunsView
      activeRunId={activeRunId}
      onActiveRunChange={onActiveRunChange}
      onActiveRunClear={onActiveRunClear}
      onLiveCountChange={onLiveCountChange}
    />,
  ),
  models: () => <ModelSelectionView />,
  skyeval: () => <SkyEvalView />,
  scheduler: () => card(<SchedulerView />),
  traveldays: () => card(<TravelDaysView />),
  hottopics: () => headedCard('Hot topic simulation', <HotTopicSimulation />),
  warnings: () => headedCard('Met Office weather warnings', <WarningsAdminPanel />),
  rewind: () => headedCard('Rewind', <RewindView />),
}));

/**
 * The Operations content slot: the active tab's view. The keyed wrapper replays the fade-in on every tab switch.
 *
 * @param {object} props
 * @param {string} props.activeTab the tab showing
 * @param {function} props.onComplete called after a change to locations so other views refresh
 * @param {function} props.onAttentionCountChange told how many locations need attention
 * @param {function} props.onWaitlistCountChange told how many are on the waitlist
 * @param {?number} props.activeRunId the run whose progress is followed
 * @param {function} props.onActiveRunChange sets that run
 * @param {function} props.onActiveRunClear clears it
 * @param {function} props.onLiveCountChange told how many runs are in flight
 */
export default function ManagePane(props) {
  const { activeTab, onComplete } = props;
  const { reload: reloadSeasons } = useSeasons();
  // A place's season ticks decide which seasons are served, so a place change re-reads them too.
  const onPlacesChanged = useCallback(() => {
    onComplete();
    void reloadSeasons();
  }, [onComplete, reloadSeasons]);
  const draw = PANES.get(activeTab);
  return (
    <div key={activeTab} className="min-w-0 flex-1 animate-popup-refresh w-full">
      {typeof draw === 'function' ? draw({ ...props, onPlacesChanged }) : null}
    </div>
  );
}

ManagePane.propTypes = {
  activeTab: PropTypes.string.isRequired,
  onComplete: PropTypes.func.isRequired,
  onAttentionCountChange: PropTypes.func.isRequired,
  onWaitlistCountChange: PropTypes.func.isRequired,
  activeRunId: PropTypes.number,
  onActiveRunChange: PropTypes.func.isRequired,
  onActiveRunClear: PropTypes.func.isRequired,
  onLiveCountChange: PropTypes.func.isRequired,
};
