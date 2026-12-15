import React from 'react';
import PropTypes from 'prop-types';
import ComingUpOutsideDoor from './subregions/ComingUpOutsideDoor.jsx';
import WindowComingUpWarning from './WindowComingUpWarning.jsx';
import { EntryPanel, EntryRow } from './WindowComingUpEntryParts.jsx';
import {
  entryClassName,
  entryPanelId,
  isTideRunEntry,
  sparklineDrawn,
  tideDeltaText,
} from './windowComingUpEntryModel.js';

export { entryPanelId, tideDeltaText };

/**
 * One Further ahead entry: a one-line row that is itself the button, and the panel it opens
 * ({@code docs/engineering/strip-back-plan.md}, SB3). Everything shown is decided in
 * {@code utils/comingUpFeed.js}'s {@code buildEntryView}; this component only places it.
 *
 * <h2>The row is the button</h2>
 *
 * <p>{@code <button class="wf-cu-row" aria-expanded aria-controls>} with NO {@code aria-label}: its name is computed
 * from its content (the date, "watching," for a watched entry, the title, the tags, the metric), so the visible words
 * are the name (WCAG 2.5.3) and a screen reader reads what a sighted reader sees. A button holds phrasing content only,
 * so everything in it is a {@code span}; separators are real spaces or {@code sr-only} commas, which axe and the
 * accessible-name algorithm both need. The chevron is decorative.
 *
 * <h2>The opened panel, in order</h2>
 *
 * <ol>
 *   <li>{@code in N days} and one or two sentences (the served {@code prose}, else {@code detail}).</li>
 *   <li>The facts line: every served fact in served order joined with {@code " · "}, led, on a tide run, by the tide sparkline
 *       (its label carries the range and {@code +1.9 vs avg}) or, when no sparkline can draw, by {@code +1.9 m vs avg}
 *       (from {@code tide.delta}; never both); the Lite locked row and the "How tide entries work" {@code ?} stay with it.</li>
 *   <li>The coincidence lines, one each.</li>
 *   <li>The per-day chips (the doors) with one short caption, or the single action door, or the withheld note.</li>
 *   <li>The S5b-2 line for a Lite reader outside their picks.</li>
 *   <li>Watch this date (the only place it appears).</li>
 * </ol>
 *
 * <p>A Met Office warning keeps its chip, "Raised from" and the Met Office attribution (the licence) drawn closed
 * as well as open, so it is rendered by {@code WindowComingUpWarning} beside the row rather than inside the panel.
 *
 * @param {object}   props
 * @param {object}   props.entry       a view from {@code buildEntryView}
 * @param {function} props.onGoToPlan  takes the reader up to This week and moves focus there, given a date
 * @param {function} props.onShowOnMap opens the map view for a {@code kind:'further-ahead'} handoff object
 * @param {boolean}  [props.open]      whether the panel is shown (default false)
 * @param {boolean}  [props.watched]   whether the reader watches this entry (the bookmark mark and "watching,")
 * @param {?function} [props.onToggleOpen] the row's press; the pane owns the state
 * @param {?string[]} [props.watchedKeys] the stored watches bound to THIS entry (the pane's one-home rule)
 * @param {?Array<object>} [props.locations] the client roster, which names places in a warning's Includes line
 * @param {?function(object, (string|number|null)): void} [props.onShowWarningOnMap] opens the map with a warning's
 *        places picked out
 * @param {?function} [props.onWatchChange] called when the Watch control actually changed the reader's dates
 * @param {?string} [props.outsideLine] the S5b-2 line, or null (always null for Pro, Admin and an unshaped body)
 * @param {?object} [props.outsideDoor] the S5b-2 sub-regions door this entry carries, or null
 */
export default function WindowComingUpEntry({
  entry, onGoToPlan, onShowOnMap, outsideLine = null, outsideDoor = null, open = false, watched = false,
  onToggleOpen, watchedKeys, onWatchChange, locations, onShowWarningOnMap, todayStr,
}) {
  const panelId = entryPanelId(entry.id);

  return (
    // `data-entry-id` is the scroll-to-entry anchor: the lanes' jump button queries this attribute directly rather than
    // reaching for a real DOM `id`, so a run of numeric almanac ids can never collide with another element's.
    <div
      className={entryClassName(entry, watched)}
      role="listitem"
      data-testid="coming-up-entry"
      data-type={entry.type}
      data-family={entry.family}
      data-entry-id={entry.id}
      data-open={open ? 'true' : 'false'}
      data-watched={watched ? 'true' : undefined}
    >
      <EntryRow entry={entry} panelId={panelId} open={open} watched={watched} onToggleOpen={onToggleOpen} />

      {/* A warning keeps its chip, "Raised from" and the Met Office attribution drawn closed as well as open (the licence
          and the style guide); the full text sits in the panel it controls, so the warning owns the panel. */}
      {entry.warning ? (
        <WindowComingUpWarning
          entry={entry}
          open={open}
          panelId={panelId}
          onGoToPlan={onGoToPlan}
          locations={locations}
          onShowWarningOnMap={onShowWarningOnMap}
          todayStr={todayStr}
        />
      ) : (
        <div id={panelId} className="wf-cu-panel" data-testid="coming-up-panel" hidden={!open}>
          {open && (
            <EntryPanel
              entry={entry}
              lead={entry.prose || entry.detail}
              delta={sparklineDrawn(entry.tide) ? null : tideDeltaText(entry.tide)}
              isTideRun={isTideRunEntry(entry)}
              onGoToPlan={onGoToPlan}
              onShowOnMap={onShowOnMap}
              outsideLine={outsideLine}
              watchedKeys={watchedKeys}
              onWatchChange={onWatchChange}
            />
          )}
        </div>
      )}

      {/* The sub-regions door (S5b-2): outside the panel, so a closed row's door is still there, and it carries the
          line in its own note while the row is closed (open, the panel shows the line itself), so the door is always explained. */}
      {outsideDoor && (
        <ComingUpOutsideDoor
          subject={outsideDoor.subject}
          count={outsideDoor.count}
          zeroPicks={outsideDoor.zeroPicks}
          note={open ? null : outsideLine}
        />
      )}
    </div>
  );
}

WindowComingUpEntry.propTypes = {
  entry: PropTypes.shape({
    id: PropTypes.string.isRequired,
    type: PropTypes.string,
    family: PropTypes.string.isRequired,
    isForecast: PropTypes.bool.isRequired,
    rail: PropTypes.shape({
      dow: PropTypes.string,
      day: PropTypes.string.isRequired,
      month: PropTypes.string.isRequired,
      text: PropTypes.string.isRequired,
      from: PropTypes.string,
      to: PropTypes.string,
      isRange: PropTypes.bool.isRequired,
      countdown: PropTypes.string,
    }).isRequired,
    title: PropTypes.string.isRequired,
    superlative: PropTypes.string,
    metric: PropTypes.string,
    prose: PropTypes.string,
    detail: PropTypes.string,
    facts: PropTypes.arrayOf(PropTypes.shape({
      segments: PropTypes.arrayOf(PropTypes.shape({
        text: PropTypes.string.isRequired,
        tone: PropTypes.oneOf(['base', 'strong', 'accent']).isRequired,
      })).isRequired,
    })).isRequired,
    action: PropTypes.shape({
      label: PropTypes.string.isRequired,
      kind: PropTypes.string,
      date: PropTypes.string,
    }).isRequired,
    interactive: PropTypes.bool.isRequired,
    // A Met Office warning entry only: the polled warning the card is drawn from (W3b).
    warning: PropTypes.object,
    actionWithheld: PropTypes.bool,
    actionNote: PropTypes.string,
    dayChips: PropTypes.arrayOf(PropTypes.shape({
      date: PropTypes.string.isRequired,
      dow: PropTypes.string.isRequired,
      day: PropTypes.string.isRequired,
      monthWord: PropTypes.string,
      dateLabel: PropTypes.string.isRequired,
      today: PropTypes.bool.isRequired,
      gone: PropTypes.bool.isRequired,
      peak: PropTypes.bool.isRequired,
      marks: PropTypes.arrayOf(PropTypes.shape({
        label: PropTypes.string.isRequired,
        family: PropTypes.string.isRequired,
      })),
      live: PropTypes.bool.isRequired,
    })),
    doorNoun: PropTypes.string,
    tide: PropTypes.shape({
      range: PropTypes.number.isRequired,
      delta: PropTypes.number.isRequired,
      phase: PropTypes.oneOf(['HW', 'LW']).isRequired,
    }),
    coincidence: PropTypes.arrayOf(PropTypes.shape({
      family: PropTypes.string.isRequired,
      name: PropTypes.string.isRequired,
      factsLabel: PropTypes.string.isRequired,
    })),
    isNew: PropTypes.bool.isRequired,
    inNext4Days: PropTypes.bool,
    lightRowsWithheld: PropTypes.bool,
  }).isRequired,
  onGoToPlan: PropTypes.func.isRequired,
  onShowOnMap: PropTypes.func.isRequired,
  /** The S5b-2 line, or null (always null for Pro, Admin and an unshaped body). */
  outsideLine: PropTypes.string,
  /** Whether the panel is shown. */
  open: PropTypes.bool,
  /** Whether the reader watches this entry: the bookmark mark and the spoken "watching,". */
  watched: PropTypes.bool,
  /** The row's press. */
  onToggleOpen: PropTypes.func,
  watchedKeys: PropTypes.arrayOf(PropTypes.string),
  onWatchChange: PropTypes.func,
  locations: PropTypes.arrayOf(PropTypes.object),
  onShowWarningOnMap: PropTypes.func,
  todayStr: PropTypes.string,
  /** The S5b-2 sub-regions door this entry carries, or null. */
  outsideDoor: PropTypes.shape({
    subject: PropTypes.oneOf(['coastal', 'darkSky']).isRequired,
    count: PropTypes.number.isRequired,
    zeroPicks: PropTypes.bool.isRequired,
  }),
};
