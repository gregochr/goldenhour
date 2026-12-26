import PropTypes from 'prop-types';
import UnderlineTabs from '../shared/UnderlineTabs.jsx';

/** The two tabs, in order: the query's key and the tab's words. */
const TABS = [
  { key: 'day', label: "Day's jobs" },
  { key: 'all', label: 'All jobs' },
];

/** The id of a tab and of the panel it controls, shared with {@link SchedulerView}'s panel wrapper. */
export const schedulerTabId = (key) => `scheduler-tab-${key}`;
export const SCHEDULER_PANEL_ID = 'scheduler-tab-panel';

/**
 * The tabs under the Scheduler header (Day's jobs, All jobs), underline style ({@code UnderlineTabs}). Each carries
 * a small word: "Today" beside Day's jobs, the job total beside All jobs. A tablist with a roving tab stop: Left and
 * Right (and Home and End) move between the tabs and select them.
 *
 * @param {object} props
 * @param {string} props.view the active tab's key
 * @param {(view: string) => void} props.onChange called with the chosen tab's key
 * @param {number|null} [props.total] the served job total, beside All jobs
 * @param {string} [props.dayWord] the viewed day beside Day's jobs ("Today", "Tomorrow", "Fri 30 Oct")
 */
export default function SchedulerTabs({ view, onChange, total = null, dayWord = 'Today' }) {
  return (
    <UnderlineTabs
      label="Scheduler views"
      testId="scheduler-tabs"
      tabs={TABS}
      view={view}
      onChange={onChange}
      tabId={schedulerTabId}
      panelId={SCHEDULER_PANEL_ID}
      wordFor={(key) => (key === 'day' ? dayWord : (total ?? ''))}
    />
  );
}

SchedulerTabs.propTypes = {
  view: PropTypes.oneOf(['day', 'all']).isRequired,
  onChange: PropTypes.func.isRequired,
  total: PropTypes.number,
  dayWord: PropTypes.string,
};
