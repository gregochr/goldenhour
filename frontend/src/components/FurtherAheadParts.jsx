import React from 'react';
import PropTypes from 'prop-types';
import WindowComingUpEntry from './WindowComingUpEntry.jsx';
import GuideLink from './guide/GuideLink.jsx';
import BookmarkMark from './shared/BookmarkMark.jsx';
import { WarningFooter } from './WarningChip.jsx';
import { chipIconType } from '../utils/almanacIcons.js';
import TopicIcon from './map/TopicIcon.jsx';
import { ALMANAC_DAYS } from '../api/almanacApi.js';
import { entryContextOf } from './furtherAheadModel.js';
import { DeskRow, DetailPanel } from './FurtherAheadSplit.jsx';

/** The heading's words. The screen's own name for "dates known in advance", where the tab used to say "Coming up". */
export const FURTHER_AHEAD_HEADING = 'Further ahead';
export const FURTHER_AHEAD_SUBHEADING = 'dates known in advance';

/** The group's accessible name: the filter chips sit in the section bar, beside the heading, not inside it. */
export const FURTHER_AHEAD_FILTER_LABEL = 'Filter Further ahead by topic';

/**
 * The month rule: {@code DEC 2026 ───}, drawn above each month's run (the date column prints days only; this is what
 * says which month). {@code first} sits it close under the bar above (11px top padding).
 */
function MonthRule({
  monthLabel, year, first, testId,
}) {
  return (
    <div
      className="wf-cu-month"
      data-testid={testId}
      data-first={first ? 'true' : undefined}
    >
      <span className="wf-cu-month-name">{monthLabel}</span>
      <span className="wf-cu-month-year">{year}</span>
      <span className="wf-cu-month-rule" aria-hidden="true" />
    </div>
  );
}

MonthRule.propTypes = {
  monthLabel: PropTypes.string.isRequired,
  year: PropTypes.string.isRequired,
  first: PropTypes.bool.isRequired,
  testId: PropTypes.string.isRequired,
};

/** The heading's NEW badge: a diamond for an interrupt band, else the count. Hidden from assistive tech. */
function HeadingBadge({ badge }) {
  return (
    <span
      aria-hidden="true"
      data-testid="further-ahead-heading-badge"
      className={badge.band === 'interrupt' ? 'wf-jump-badge wf-jump-badge-rare' : 'wf-jump-badge'}
    >
      {badge.band === 'interrupt' ? '◆' : badge.count}
    </span>
  );
}

HeadingBadge.propTypes = {
  badge: PropTypes.shape({
    band: PropTypes.string,
    count: PropTypes.number,
  }).isRequired,
};

/** One filter chip: a toggle, `aria-pressed`, with the topic's dot and glyph unless it is All. */
function FilterChip({
  chip, pressed, chipRef, onChipFocus, onChipBlur, onChoose,
}) {
  return (
    <button
      ref={chipRef}
      type="button"
      className="wf-cu-chip"
      data-chip={chip.id}
      data-testid="coming-up-chip"
      // `aria-pressed`, not `aria-current`: this is a filter toggle and exactly one chip is on at a time.
      aria-pressed={pressed}
      onFocus={() => onChipFocus(chip.id)}
      onBlur={() => onChipBlur(chip.id)}
      onClick={() => onChoose(chip.id)}
    >
      {chip.id !== 'all' && (
        <>
          <span className="wf-cu-chip-dot" aria-hidden="true" />
          {chipIconType(chip.id) && (
            <span className="wf-cu-gi wf-cu-gi-chip" aria-hidden="true" data-testid="coming-up-chip-glyph">
              <TopicIcon type={chipIconType(chip.id)} className="wf-topic-ico-inline" />
            </span>
          )}
        </>
      )}
      {chip.label}
    </button>
  );
}

FilterChip.propTypes = {
  chip: PropTypes.shape({
    id: PropTypes.string.isRequired,
    label: PropTypes.string,
  }).isRequired,
  pressed: PropTypes.bool.isRequired,
  chipRef: PropTypes.shape({ current: PropTypes.any }),
  onChipFocus: PropTypes.func.isRequired,
  onChipBlur: PropTypes.func.isRequired,
  onChoose: PropTypes.func.isRequired,
};

/** The filter chips, labelled as a group, and the topics link beside them. */
export function FilterChips({
  visibleChips, activeFilter, allChipRef, onChipFocus, onChipBlur, onChoose,
}) {
  return (
    <>
      <div
        className="wf-cu-chips"
        role="group"
        aria-label={FURTHER_AHEAD_FILTER_LABEL}
        data-testid="coming-up-chips"
      >
        {visibleChips.map((chip) => (
          <FilterChip
            key={chip.id}
            chip={chip}
            pressed={activeFilter === chip.id}
            chipRef={chip.id === 'all' ? allChipRef : undefined}
            onChipFocus={onChipFocus}
            onChipBlur={onChipBlur}
            onChoose={onChoose}
          />
        ))}
      </div>
      <GuideLink section="furtherAheadTopics" label="Every topic explained" />
    </>
  );
}

FilterChips.propTypes = {
  visibleChips: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.string.isRequired })).isRequired,
  activeFilter: PropTypes.string.isRequired,
  allChipRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  onChipFocus: PropTypes.func.isRequired,
  onChipBlur: PropTypes.func.isRequired,
  onChoose: PropTypes.func.isRequired,
};

/**
 * The sticky bar (D5/D11): the `<h2>`, the filter chips right of it and the topics `?`. The heading's accessible
 * name stays its text (the badge is `aria-hidden`; the jump on This week's heading speaks the count), and the
 * chips are a labelled group beside it, not inside it. `tabIndex=-1` makes the heading the section's focus
 * target, and `scroll-margin` (index.css) keeps it clear of the sticky stack.
 *
 * <p>While the chips are not here yet ({@code reserveChips}) an invisible chip holds their row. On a phone the row is a
 * second line, and a sticky bar that grows when the feed lands makes scroll anchoring move the page by that height:
 * a reader who had just jumped here was left with the section's top off the screen.
 */
export function FurtherAheadBar({
  headingId, setHeadingNode, badge, showChips, reserveChips, chips,
}) {
  return (
    <div className="wf-sec-bar wf-sec-bar-ahead" data-testid="further-ahead-bar">
      <h2
        id={headingId}
        ref={setHeadingNode}
        data-focus-fallback="further-ahead"
        tabIndex={-1}
        className="wf-sec-h"
        data-testid="further-ahead-heading"
      >
        <span>{FURTHER_AHEAD_HEADING}</span>
        {' '}
        <span className="wf-sec-h-sub">{`· ${FURTHER_AHEAD_SUBHEADING}`}</span>
        {badge && <HeadingBadge badge={badge} />}
      </h2>
      {/* Chips and the chronology itself are gated on `ready`: their counts and rows come from data that does not exist
          yet during `idle`/`loading`/`error`, and a row of chips reading zero everywhere would understate the sky
          rather than describe it. */}
      {showChips && <FilterChips {...chips} />}
      {reserveChips && (
        <div className="wf-cu-chips invisible" aria-hidden="true" data-testid="coming-up-chips-reserve">
          <span className="wf-cu-chip">All</span>
        </div>
      )}
    </div>
  );
}

FurtherAheadBar.propTypes = {
  headingId: PropTypes.string.isRequired,
  setHeadingNode: PropTypes.func.isRequired,
  badge: PropTypes.shape({
    band: PropTypes.string,
    count: PropTypes.number,
  }),
  showChips: PropTypes.bool.isRequired,
  reserveChips: PropTypes.bool.isRequired,
  chips: PropTypes.shape(FilterChips.propTypes).isRequired,
};

/**
 * One always-mounted live region holding whichever of the notes applies.
 * ALWAYS mounted, and that is the load-bearing half:
 * `docs/engineering/window-first-redesign-plan.md` §5f records that a live region
 * inserted in the same commit as its content is unreliably announced, which is why
 * `WindowSpotSheet` puts `role="status"` on the element that is there whatever happens
 * rather than on the conditional paragraph.
 *
 * The empty line is gated on `ready`, not on entry count. "Nothing in the next 90 days"
 * rendered while the request is still in flight is a false claim about the sky, and it is
 * the state a reader sees for the whole of the first round-trip.
 */
export function StatusNotes({
  status, retryRef, onRetry, showEmpty,
}) {
  return (
    <div role="status" data-testid="coming-up-status">
      {status === 'loading' && (
        <p className="wf-cu-note" data-testid="coming-up-loading">Looking ahead…</p>
      )}

      {status === 'error' && (
        <p className="wf-cu-note" data-testid="coming-up-error">
          {'Could not load what is coming up. '}
          <button
            type="button"
            className="wf-cu-retry"
            ref={retryRef}
            onClick={onRetry}
          >
            Try again
          </button>
        </p>
      )}

      {/* ⚠️ SCOPED TO THE DATED LIST — "No dates", never a bare "Nothing coming up".
          `totalEntries` counts `events.entries` alone, while weather-driven topics (which have no
          row here) are shown on This week's day headers, so a broader sentence would deny content
          the app does show — which is what the pre-copy-pass wording avoided with the word "dated",
          and what a Codex review of #748 caught when the copy pass dropped it. */}
      {showEmpty && (
        <p className="wf-cu-note" data-testid="coming-up-empty">
          {`No dates coming up in the next ${ALMANAC_DAYS} days.`}
        </p>
      )}
    </div>
  );
}

StatusNotes.propTypes = {
  status: PropTypes.string.isRequired,
  retryRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  onRetry: PropTypes.func.isRequired,
  showEmpty: PropTypes.bool.isRequired,
};

/**
 * The stale admission for Met Office warnings (W3b): when the warnings feed has not been checked lately,
 * the list may be missing or still holding a warning, so say so. There is deliberately no "no warnings"
 * state anywhere in this pane, and nothing at all while the feature is off.
 */
export function StaleWarningFooter({ status, served }) {
  if (!(status === 'ready' && served.enabled && served.stale)) return null;
  return (
    <WarningFooter
      showAttribution={false}
      stale
      lastCheckedAt={served.lastCheckedAt}
      attribution={served.attribution}
      href={served.metOfficeUrl}
      className="mb-2"
    />
  );
}

StaleWarningFooter.propTypes = {
  status: PropTypes.string.isRequired,
  served: PropTypes.shape({
    enabled: PropTypes.bool,
    stale: PropTypes.bool,
    lastCheckedAt: PropTypes.any,
    attribution: PropTypes.any,
    metOfficeUrl: PropTypes.any,
  }).isRequired,
};

/** A watched date the served feed no longer names: a muted row, with a real Stop watching button. */
function UnlistedRow({ row, onStop }) {
  return (
    <div
      role="listitem"
      className="wf-cu-unlisted"
      data-testid="watching-unlisted"
      data-watch-key={row.key}
    >
      <span className="wf-cu-unlisted-text">
        <span className="wf-cu-date">{row.dateText}</span>
        <span className="sr-only">, </span>
        <span className="wf-cu-unlisted-name">
          <BookmarkMark className="wf-cu-watchmark" />
          <span className="sr-only">watching, </span>
          {row.title}
          <span aria-hidden="true">{' · '}</span>
          <span className="sr-only">, </span>
          no longer listed
        </span>
      </span>
      <button
        type="button"
        className="wf-cu-unlisted-stop"
        data-testid="watching-unlisted-stop"
        onClick={() => onStop(row)}
      >
        Stop watching
        {' '}
        <span className="sr-only">{row.name}</span>
      </button>
    </div>
  );
}

UnlistedRow.propTypes = {
  row: PropTypes.shape({
    key: PropTypes.string.isRequired,
    dateText: PropTypes.string,
    title: PropTypes.string,
    name: PropTypes.string,
  }).isRequired,
  onStop: PropTypes.func.isRequired,
};

/**
 * One entry row.
 *
 * @param {object} entry the entry
 * @param {object} feed what the row needs of the section: the outside-your-picks lines, the open and watch state, the
 *                      doors and the owed-focus recorder
 * @returns {React.ReactElement} the row
 */
export function renderFeedEntry(entry, feed) {
  // The desktop layout draws a one-line selectable row; its panel is the detail beside the list.
  if (feed.split) return <DeskRow key={entry.id} entry={entry} feed={feed} />;
  const {
    watchedKeys, open, outsideLine, outsideDoor,
  } = entryContextOf(entry, feed);
  return (
    <WindowComingUpEntry
      key={entry.id}
      entry={entry}
      open={open}
      watched={watchedKeys.length > 0}
      onToggleOpen={() => feed.setOpenFor(entry.id, !open)}
      watchedKeys={watchedKeys}
      // The panel holding the Watch control must not close when the control flips the row's default: the row's
      // current state is first stored as the reader's own press.
      onWatchChange={() => {
        feed.setOpenFor(entry.id, open);
        feed.oweFocus({ watchedEntryId: entry.id });
      }}
      onGoToPlan={feed.onGoToPlan}
      onShowOnMap={feed.onShowOnMap}
      locations={feed.locations}
      onShowWarningOnMap={feed.warningMapDoor}
      todayStr={feed.todayStr}
      outsideLine={outsideLine}
      outsideDoor={outsideDoor}
    />
  );
}

/** One month: its rule, then one list of its entry rows and unlisted watches. */
export function MonthGroup({
  group, first, feed, onStopUnlisted,
}) {
  return (
    <div>
      <MonthRule
        monthLabel={group.monthLabel}
        year={group.year}
        first={first}
        testId="coming-up-month"
      />
      {/* One list per month, not one list interrupted by month-rule divs: a `role="list"`
          may only own `listitem` children, and a heading between two runs of entries would
          break that contract. */}
      <div
        role="list"
        data-testid="coming-up-list"
        aria-label={`${group.monthLabel} ${group.year}`}
      >
        {group.items.map((item) => (item.type === 'entry'
          ? renderFeedEntry(item.view, feed)
          : <UnlistedRow key={item.row.key} row={item.row} onStop={onStopUnlisted} />))}
      </div>
    </div>
  );
}

MonthGroup.propTypes = {
  group: PropTypes.shape({
    key: PropTypes.string.isRequired,
    monthLabel: PropTypes.string.isRequired,
    year: PropTypes.string.isRequired,
    items: PropTypes.array.isRequired,
  }).isRequired,
  first: PropTypes.bool.isRequired,
  feed: PropTypes.object.isRequired,
  onStopUnlisted: PropTypes.func.isRequired,
};

/**
 * The list and, on a desktop, its detail: every month group under its heading, and
 * the selected entry's detail panel beside it (Fell F5h). Narrower screens draw the one column.
 *
 * @param {object} props
 * @param {Array} props.groups the month groups
 * @param {object} props.layout the layout state (`useFurtherAheadLayout`)
 * @param {object} props.feed the feed context
 * @param {function} props.onStopUnlisted a Stop watching on an unlisted row
 */
export function FeedBody({
  groups, layout, feed, onStopUnlisted,
}) {
  return (
    <div
      className="wf-cu-body"
      data-layout={layout.split ? 'split' : 'stack'}
      data-testid="further-ahead-body"
      onFocusCapture={layout.focusKeep.onFocusCapture}
      onBlurCapture={layout.focusKeep.onBlurCapture}
    >
      <div className="wf-cu-listcol">
        {groups.map((group, i) => (
          <MonthGroup key={group.key} group={group} first={i === 0} feed={feed} onStopUnlisted={onStopUnlisted} />
        ))}
      </div>
      {layout.selected && <DetailPanel key={layout.selected.id} entry={layout.selected} feed={feed} />}
    </div>
  );
}

FeedBody.propTypes = {
  groups: PropTypes.array.isRequired,
  layout: PropTypes.shape({
    split: PropTypes.bool.isRequired,
    focusKeep: PropTypes.object.isRequired,
    selected: PropTypes.object,
  }).isRequired,
  feed: PropTypes.object.isRequired,
  onStopUnlisted: PropTypes.func.isRequired,
};
