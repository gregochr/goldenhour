import { useRef } from 'react';
import PropTypes from 'prop-types';

/**
 * Underline-style view tabs (the Runs and Scheduler headers): the active one in ink with a 2px ink underline, each with
 * an optional small word after its label. A tablist with a roving tab stop: Left and Right (and Home and End) move
 * between the tabs and select them, and say so with {@code preventDefault}, so a view's own Left/Right stepping never
 * also fires.
 *
 * @param {object} props
 * @param {string} props.label the tablist's accessible name
 * @param {string} props.testId the tablist's test id
 * @param {Array<{key: string, label: string, shortLabel?: string}>} props.tabs the tabs, in order; a
 *   {@code shortLabel} is shown in place of the label on a phone, the accessible name staying the label
 * @param {boolean} [props.tightOnPhone] less space between tabs on a phone
 * @param {string} props.view the active tab's key
 * @param {(view: string) => void} props.onChange called with the chosen tab's key
 * @param {(key: string) => string} props.tabId a tab's id, also its test id ({@code -word} is added for the small word)
 * @param {string} props.panelId the id of the panel the tabs control
 * @param {(key: string) => string|number} props.wordFor the small word after a tab's label, or '' for none
 */
export default function UnderlineTabs({ label, testId, tabs, view, onChange, tabId, panelId, wordFor, tightOnPhone = false }) {
  const refs = useRef({});

  function handleKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const index = tabs.findIndex((tab) => tab.key === view);
    let next;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    onChange(tabs[next].key);
    refs.current[tabs[next].key]?.focus();
  }

  return (
    <div role="tablist" aria-label={label} className={`flex gap-5 border-b border-line ${tightOnPhone ? 'phone:gap-3' : ''}`} data-testid={testId}>
      {tabs.map((tab) => {
        const on = tab.key === view;
        const word = wordFor(tab.key);
        return (
          <button
            key={tab.key}
            ref={(node) => { refs.current[tab.key] = node; }}
            id={tabId(tab.key)}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={panelId}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(tab.key)}
            onKeyDown={handleKeyDown}
            className={`-mb-px cursor-pointer border-b-2 pb-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-focus phone:min-h-11 ${
              on ? 'border-ink text-ink' : 'border-transparent text-ink-2 hover:text-ink'
            }`}
            data-testid={tabId(tab.key)}
          >
            {tab.shortLabel ? (
              <>
                <span className="phone:sr-only">{tab.label}</span>
                <span className="hidden phone:inline" aria-hidden="true">{tab.shortLabel}</span>
              </>
            ) : tab.label}
            {word !== '' && (
              <small className="ml-2 text-meta font-normal text-ink-3" data-testid={`${tabId(tab.key)}-word`}>
                {word}
              </small>
            )}
          </button>
        );
      })}
    </div>
  );
}

UnderlineTabs.propTypes = {
  label: PropTypes.string.isRequired,
  testId: PropTypes.string.isRequired,
  tabs: PropTypes.arrayOf(PropTypes.shape({
    key: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    shortLabel: PropTypes.string,
  })).isRequired,
  tightOnPhone: PropTypes.bool,
  view: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
  tabId: PropTypes.func.isRequired,
  panelId: PropTypes.string.isRequired,
  wordFor: PropTypes.func.isRequired,
};
