import PropTypes from 'prop-types';
import UnderlineTabs from '../shared/UnderlineTabs.jsx';

/** The four views, in order: the hash's key and the tab's words. */
const TABS = [
  { key: 'day', label: 'Day' },
  { key: 'cost', label: 'Cost trends', shortLabel: 'Cost' },
  { key: 'timing', label: 'Timing' },
  { key: 'weather', label: 'Weather calls', shortLabel: 'Weather' },
];

/** The id of a tab and of the panel it controls, shared with {@link RunsView}'s panel wrapper. */
export const tabId = (key) => `runs-view-tab-${key}`;
export const PANEL_ID = 'runs-view-panel';

/**
 * The view tabs under the Runs header (Day, Cost trends, Timing, Weather calls), underline style: the active one in ink with a 2px
 * ink underline. The Day tab carries a small word for the day it shows ("Today", "Yesterday", "Mon 26 Oct").
 * On a phone two labels are shortened (Cost, Weather) so all four fit one line; the accessible names stay long.
 * A tablist with a roving tab stop: Left and Right (and Home and End) move between the tabs and select them,
 * and say so with {@code preventDefault}, so the Day view's own Left/Right stepping never also fires.
 *
 * @param {object} props
 * @param {string} props.view the active view's key
 * @param {(view: string) => void} props.onChange called with the chosen view's key
 * @param {string} [props.dayWord] the small word beside Day
 */
export default function RunsViewTabs({ view, onChange, dayWord = '' }) {
  return (
    <UnderlineTabs
      label="Runs views"
      testId="runs-view-tabs"
      tabs={TABS}
      view={view}
      onChange={onChange}
      tabId={tabId}
      panelId={PANEL_ID}
      wordFor={(key) => (key === 'day' ? dayWord : '')}
      tightOnPhone
    />
  );
}

RunsViewTabs.propTypes = {
  view: PropTypes.oneOf(['day', 'cost', 'timing', 'weather']).isRequired,
  onChange: PropTypes.func.isRequired,
  dayWord: PropTypes.string,
};
