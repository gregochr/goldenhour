import React from 'react';
import PropTypes from 'prop-types';
import WindowComingUpSinceLine from './WindowComingUpSinceLine.jsx';
import { useWarnings } from '../context/WarningsContext.jsx';
import { useFavourites } from '../context/FavouritesContext.jsx';
import {
  FeedBody, FurtherAheadBar, StaleWarningFooter, StatusNotes,
} from './FurtherAheadParts.jsx';
import {
  chipBarProps, chipsShown, emptyNoteShown, feedFor, warningMapDoorFor,
} from './furtherAheadModel.js';
import useFurtherAheadLayout from './useFurtherAheadLayout.js';
import useFurtherAheadView, { useChipFilter, useOpenOverrides } from './useFurtherAheadView.js';
import useFurtherAheadFocus from './useFurtherAheadFocus.js';

export {
  FURTHER_AHEAD_HEADING, FURTHER_AHEAD_SUBHEADING, FURTHER_AHEAD_FILTER_LABEL,
} from './FurtherAheadParts.jsx';

/** No graduated entries: the default, so a caller that passes none lists everything the feed served. */
const NO_GRADUATED = new Set();

/**
 * Further ahead — the 90-day almanac chronology (coming-up-plan.md §6, P3a), as the bottom section of the forecast
 * screen ({@code docs/engineering/one-screen-plan.md} O2), stripped back to one chronological list of one-line rows
 * ({@code docs/engineering/strip-back-plan.md}, SB3).
 *
 * <h2>A section, not a pane</h2>
 *
 * <p>A {@code <section aria-labelledby>} under a sticky bar: the {@code <h2>} "Further ahead · dates known in advance"
 * and, right of it, the filter chips and the topics {@code ?}. The heading is the section's focus target
 * ({@code tabIndex=-1}): the "Further ahead ↓" jump, a lane jump and a retry all land focus there. It carries the NEW
 * badge as an {@code aria-hidden} span, so its accessible name stays clean. The chips are NOT inside the heading: they
 * are a {@code role="group"} labelled "Filter Further ahead by topic", with no counts.
 *
 * <h2>What it lists (D5, "graduation")</h2>
 *
 * <p>An entry is left out only when This week renders a lane that carries its jump, or a watched date's lane
 * ({@code graduatedIds}, which the heat strip reports from the lanes it drew), and it is not a run: runs (the
 * {@code NEVER_GRADUATES} types) stay listed, since the row holds their details. In-forecast entries with no lane stay,
 * in date order, and everything past the forecast days is listed; a graduated entry shows once, and nothing vanishes from both.
 *
 * <h2>One chronological list</h2>
 *
 * <p>There is no Watching group. A watched entry stays in its month, marked with the bookmark mark and open by default
 * (every other row starts closed). A watch whose key matches no entry in the SERVED feed is a muted one-line row in its
 * date's month, {@code <date> · <title> · no longer listed}, with a real Stop watching button. Watched and unlisted rows
 * show under every filter. After Stop watching, focus goes to the next row, else this section's heading.
 *
 * <h2>The filters</h2>
 *
 * <p>A chip is hidden when the counts the list already uses give it 0 ({@code chipCountsOf(listed)} when entries were
 * taken out, else the served {@code counts}). A remembered filter (D7, {@code localStorage['furtherAheadFilter']}) whose
 * chip is hidden renders as All without overwriting the stored choice; if the focused chip disappears, focus moves to All.
 * A filter change scrolls the section to its top, so the shorter list is not read from the middle.
 *
 * <h2>No role gate</h2>
 *
 * <p>{@code GET /api/almanac} has no role gate and no DTO mapper, so this section is identical for LITE, PRO and ADMIN,
 * except that a Lite reader's tide rows carry the Pro mark and the worded upsell.
 *
 * @param {object}   props
 * @param {string}   props.id       the section's element id
 * @param {string}   props.headingId the {@code <h2>}'s element id, the section's {@code aria-labelledby}
 * @param {?Set<string>} [props.graduatedIds] ids of the entries This week already shows as lanes (D5); not listed unless a run
 * @param {function} [props.onHeadingSeen] called when the heading reaches the viewport (the NEW badge's one-off
 *                                    bootstrap write, D6); never called without an {@code IntersectionObserver}
 * @param {string}   props.status   `idle` | `loading` | `ready` | `error`
 * @param {?object}  props.events   the wrapped wire payload once it has arrived — see {@code ComingUpResponse}
 * @param {string}   props.todayStr the reader's today, `YYYY-MM-DD`
 * @param {function} props.onRetry  re-runs the fetch after a failure
 * @param {function} props.onGoToPlan takes the reader up to This week and moves focus there; takes an
 *                                    optional date — a `plan`-action row passes its own date
 * @param {function} props.onShowOnMap opens the map view (the structured door) for a `coastal-spots`/`dark-sky-spots`
 *                                     action (D8, plan §6b) — forwarded to every entry
 * @param {(string|null)} [props.comingUpLastSeenDate] the reader's stored `comingUpLastSeenDate`
 *                                     (D3), or null/undefined before it is known — drives NEW flags and the since-line
 * @param {?Array<string>} [props.forecastDates] the dates (`YYYY-MM-DD`) the reader holds a colour
 *                                     forecast for — a map door onto any other date is withheld, with its reason
 *                                     printed (plan §11.24). Three-valued: null/absent is "not known yet"
 * @param {function} props.onMarkSeen  clears the badge and every NEW flag (plan §6/P5)
 * @param {?{seq: number}} [props.focusRequest] a request from the "Further ahead ↓" jump to put focus on this
 *                                     section's heading, after the shell's dialogs have closed
 * @param {function} [props.onFocusHandled] `()` — called exactly once per request, so the shell can move focus
 * @param {Array} [props.locations] the served enabled roster (`/api/locations`): a Lite reader on a shaped
 *                                     body gets the outside-your-sub-regions line from its coastal and
 *                                     dark-sky facts (S5b-2); unused on every other body
 * @param {boolean} [props.hidden] kept mounted but not displayed, while This week's first drawing is held
 */
export default function FurtherAhead({
  id, headingId, graduatedIds = NO_GRADUATED, onHeadingSeen = undefined, status, events: wireEvents, todayStr,
  onRetry, onGoToPlan, onShowOnMap, comingUpLastSeenDate, onMarkSeen, forecastDates = null, locations = undefined,
  focusRequest = null, onFocusHandled = undefined, hidden = false,
}) {
  const favourites = useFavourites();
  const { sectionRef, storedFilter, chooseFilter } = useChipFilter();
  const warningMapDoor = warningMapDoorFor(onShowOnMap, forecastDates, todayStr);
  const view = useFurtherAheadView({
    wireEvents, graduatedIds, comingUpLastSeenDate, status, todayStr, forecastDates, locations, storedFilter, favourites,
  });
  const served = useWarnings();
  const open = useOpenOverrides();
  const focus = useFurtherAheadFocus({
    visibleChips: view.visibleChips,
    rowOrder: view.rowOrder,
    favourites,
    status,
    onRetry,
    onHeadingSeen,
    focusRequest,
    onFocusHandled,
  });
  const layout = useFurtherAheadLayout(view, sectionRef);
  const feed = feedFor({
    view,
    oweFocus: focus.oweFocus,
    open,
    doors: { onGoToPlan, onShowOnMap, locations, warningMapDoor, todayStr },
    selection: layout.split ? layout.selection : null,
  });

  return (
    <section
      ref={sectionRef}
      id={id}
      aria-labelledby={headingId}
      className="wf-sec wf-further-ahead"
      data-testid="further-ahead"
      // Only while the feed is still to arrive does the section keep a screen-tall floor (index.css), so a jump pressed
      // before it lands has room to scroll. `ready` and `error` are as tall as their content. A background refetch
      // stays `ready`.
      data-pending={status === 'idle' || status === 'loading' ? 'true' : undefined}
      // Not drawn while This week's first drawing is held (it would sit under the loading line and then jump far down).
      // Hidden, not unmounted: its fetch starts at boot, and a hidden heading is never "seen".
      hidden={hidden}
    >
      <FurtherAheadBar
        headingId={headingId}
        setHeadingNode={focus.setHeadingNode}
        badge={view.badge}
        showChips={chipsShown(status, view.totalEntries)}
        reserveChips={status !== 'ready'}
        chips={chipBarProps(view, focus, chooseFilter)}
      />
      <div className="wf-cu">
        <StatusNotes
          status={status}
          retryRef={focus.retryRef}
          onRetry={focus.handleRetry}
          showEmpty={emptyNoteShown(status, view.totalEntries, view.unlisted)}
        />

        {/* The since-line (design §6's "the badge must land somewhere"; plan D3/D12/P5), between the bar and the list.
            Gated on `ready`: `badge`/`sinceEntry` both read `events.entries`/`events.bands`, neither of which exists
            before the fetch has answered. Renders nothing of its own when `badge` is null, which covers the
            overwhelmingly common case — "silence is the normal state" (design §6). */}
        {status === 'ready' && (
          <WindowComingUpSinceLine badge={view.badge} entry={view.sinceEntry} onMarkSeen={onMarkSeen} />
        )}

        <StaleWarningFooter status={status} served={served} />

        {status === 'ready' && view.monthGroups.length > 0 && (
          <FeedBody
            groups={view.monthGroups}
            layout={layout}
            feed={feed}
            onStopUnlisted={focus.stopUnlisted}
          />
        )}
      </div>
    </section>
  );
}

FurtherAhead.propTypes = {
  id: PropTypes.string.isRequired,
  headingId: PropTypes.string.isRequired,
  graduatedIds: PropTypes.instanceOf(Set),
  onHeadingSeen: PropTypes.func,
  status: PropTypes.oneOf(['idle', 'loading', 'ready', 'error']).isRequired,
  events: PropTypes.shape({
    entries: PropTypes.array,
    counts: PropTypes.shape({
      fixed: PropTypes.number,
      forecast: PropTypes.number,
      byFamily: PropTypes.object,
    }),
    bands: PropTypes.shape({
      list: PropTypes.number,
      announce: PropTypes.number,
      interrupt: PropTypes.number,
    }),
  }),
  todayStr: PropTypes.string,
  onRetry: PropTypes.func.isRequired,
  onGoToPlan: PropTypes.func.isRequired,
  onShowOnMap: PropTypes.func.isRequired,
  comingUpLastSeenDate: PropTypes.string,
  forecastDates: PropTypes.arrayOf(PropTypes.string),
  onMarkSeen: PropTypes.func.isRequired,
  locations: PropTypes.array,
  focusRequest: PropTypes.shape({
    seq: PropTypes.number.isRequired,
  }),
  onFocusHandled: PropTypes.func,
  hidden: PropTypes.bool,
};
