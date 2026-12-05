import React, {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import PropTypes from 'prop-types';
import WindowComingUpEntry from './WindowComingUpEntry.jsx';
import WindowComingUpSinceLine from './WindowComingUpSinceLine.jsx';
import GuideLink from './guide/GuideLink.jsx';
import {
  buildChronology, chipCounts, chipCountsOf,
} from '../utils/comingUpFeed.js';
import { unlistedWatches, watchedKeysFor } from '../utils/watchedDates.js';
import { readFurtherAheadFilter, writeFurtherAheadFilter } from '../utils/furtherAheadFilter.js';
import { CHIP_GLYPHS } from '../utils/comingUpGlyphs.js';
import { ALMANAC_DAYS } from '../api/almanacApi.js';
import { comingUpOutsideFacts, entrySubject, outsideLineText } from '../utils/comingUpOutside.js';
import { isEntryOpen, readOpenOverrides, writeOpenOverrides } from '../utils/comingUpOpen.js';
import { useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { useWarnings } from '../context/WarningsContext.jsx';
import { useFavourites } from '../context/FavouritesContext.jsx';
import BookmarkMark from './shared/BookmarkMark.jsx';
import { WarningFooter } from './WarningChip.jsx';
import useListedFeed from '../hooks/useListedFeed.js';
import { warningDoorWindow } from '../utils/warningLens.js';

/** Served counts default to zero, matching a payload that has not arrived yet or a degraded
 * legacy shape ({@code {entries: []}}, which carries no {@code counts} key at all). */
const EMPTY_COUNTS = { fixed: 0, forecast: 0, byFamily: {} };

/** How long a Stop watching keeps its owed focus while the removal settles. */
const FOCUS_INTENT_MS = 1500;

/** No graduated entries: the default, so a caller that passes none lists everything the feed served. */
const NO_GRADUATED = new Set();

/**
 * The month rule: {@code DEC 2026 ───}, drawn above each month's run (the date column prints days only; this is what
 * says which month). {@code first} sits it close under the bar above (11px top padding).
 */
function MonthRule({
  monthLabel, year, first = false, testId,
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
  first: PropTypes.bool,
  testId: PropTypes.string.isRequired,
};

/** The heading's words. The screen's own name for "dates known in advance", where the tab used to say "Coming up". */
export const FURTHER_AHEAD_HEADING = 'Further ahead';
export const FURTHER_AHEAD_SUBHEADING = 'dates known in advance';

/** The group's accessible name: the filter chips sit in the section bar, beside the heading, not inside it. */
export const FURTHER_AHEAD_FILTER_LABEL = 'Filter Further ahead by topic';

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
 * ({@code graduatedIds}, which the heat strip reports from the lanes it drew). In-forecast entries with no lane stay,
 * in date order, and everything past the forecast days is listed; nothing shows twice and nothing vanishes from both.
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
 * @param {?Set<string>} [props.graduatedIds] ids of the entries This week already shows as lanes (D5); not listed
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
 */
export default function FurtherAhead({
  id, headingId, graduatedIds = NO_GRADUATED, onHeadingSeen = undefined, status, events: wireEvents, todayStr,
  onRetry, onGoToPlan, onShowOnMap, comingUpLastSeenDate, onMarkSeen, forecastDates = null, locations = undefined,
  focusRequest = null, onFocusHandled = undefined,
}) {
  // The remembered chip (D7), read once; a chip press writes it back (and the reset a deep link makes below does not).
  const favourites = useFavourites();
  const [storedFilter, setStoredFilter] = useState(readFurtherAheadFilter);
  const sectionRef = useRef(null);
  // A warning's "These N places on the map ›" (weather-warnings-plan.md section 16.6): through the Map door, withheld with
  // every other map door when the pane knows there is no forecast to map (`forecastDates` known empty).
  const warningMapDoor = (forecastDates == null || forecastDates.length > 0) && onShowOnMap
    ? (warning, regionId) => onShowOnMap({
      kind: 'warning',
      ...warningDoorWindow(warning, todayStr),
      warningId: warning.warningId,
      regionId: regionId ?? null,
    })
    : undefined;
  // Met Office warning entries (W3b) are reconciled against the polled warnings, and the entries This week draws as
  // lanes are taken out, in ONE place shared with the "Further ahead ↓" jump (`hooks/useListedFeed.js`), so the badge on
  // the jump and on this heading are the same number and neither counts an entry this section does not list.
  const {
    events, listedEntries, badge, sinceEntry,
  } = useListedFeed(wireEvents, graduatedIds, comingUpLastSeenDate);
  const served = useWarnings();
  // The reader's own open and close presses, by entry id, kept for the session and overriding the default
  // (utils/comingUpOpen.js): a row starts closed unless the reader watches it.
  const [openOverrides, setOpenOverrides] = useState(readOpenOverrides);
  useEffect(() => { writeOpenOverrides(openOverrides); }, [openOverrides]);
  const { allowedLocationIds } = useWindowFirstBriefing();

  const watchesReady = favourites.status === 'ready';
  const servedEntries = events?.entries;
  /** The stored watches bound to one entry (the one-home rule), for the row's mark, its default and its Watch control. */
  const watchedKeysOf = useCallback(
    (entry) => (watchesReady ? watchedKeysFor(favourites.dates, entry, servedEntries) : []),
    [watchesReady, favourites.dates, servedEntries],
  );
  // The watches the SERVED feed does not name: a muted row each, in its date's month, so they can still be taken away.
  const unlisted = useMemo(
    () => (watchesReady && status === 'ready'
      ? unlistedWatches({ dates: favourites.dates, entries: events?.entries, todayStr }) : []),
    [watchesReady, status, favourites.dates, events, todayStr],
  );
  // Watched entries show whatever the filter says.
  const watchedIds = useMemo(
    () => new Set((Array.isArray(listedEntries) ? listedEntries : [])
      .filter((entry) => watchedKeysOf(entry).length > 0).map((entry) => entry.id)),
    [listedEntries, watchedKeysOf],
  );

  // With nothing taken out the listed array is the served one, and the chips read the served counts as they always did.
  const trimmedAny = Array.isArray(events?.entries) && listedEntries.length !== events.entries.length;
  const counts = events?.counts ?? EMPTY_COUNTS;
  const totalEntries = listedEntries?.length ?? 0;
  const chips = useMemo(
    () => (trimmedAny ? chipCountsOf(listedEntries) : chipCounts(counts)),
    [trimmedAny, listedEntries, counts],
  );
  // A chip with nothing behind it is not drawn, and a remembered filter whose chip is not drawn reads as All (without
  // overwriting the stored choice, which comes back if the entries do).
  const visibleChips = useMemo(
    () => chips.filter((chip) => chip.id === 'all' || chip.count > 0),
    [chips],
  );
  const activeFilter = visibleChips.some((chip) => chip.id === storedFilter) ? storedFilter : 'all';
  const monthGroups = useMemo(
    () => buildChronology(
      listedEntries, todayStr, activeFilter, comingUpLastSeenDate, forecastDates, { keepIds: watchedIds, unlisted },
    ),
    [listedEntries, todayStr, activeFilter, comingUpLastSeenDate, forecastDates, watchedIds, unlisted],
  );
  const renderedEntries = useMemo(() => monthGroups.flatMap((group) => group.entries), [monthGroups]);
  const entryOpen = (entry) => isEntryOpen(entry, openOverrides, watchedKeysOf(entry).length > 0);
  const setOpenFor = (entryId, open) => setOpenOverrides((prev) => ({ ...prev, [entryId]: open }));
  // S5b-2: a Lite reader whose body the server shaped by their sub-region picks. `outsideFacts` is null on every
  // other body (Pro, Admin, enforcement off), so nothing below draws and the section is unchanged. The line sits on
  // every entry whose door row finds no matching allowed place; the ONE door goes on the first such entry.
  const outsideFacts = useMemo(
    () => comingUpOutsideFacts(locations, allowedLocationIds),
    [locations, allowedLocationIds],
  );
  const outsideByEntry = useMemo(() => {
    const byId = new Map();
    if (!outsideFacts || status !== 'ready') return { byId, doorId: null };
    let doorId = null;
    renderedEntries.forEach((entry) => {
      const subject = entrySubject(entry);
      const text = subject ? outsideLineText(subject, outsideFacts, entry.dayChips?.length === 1) : null;
      if (!text) return;
      byId.set(entry.id, { subject, text });
      if (doorId === null) doorId = entry.id;
    });
    return { byId, doorId };
  }, [outsideFacts, status, renderedEntries]);

  // The heading is the section's focus target, and what the NEW badge's bootstrap watches for (D6): every time it
  // reaches the viewport the shell is told, and the shell's own guard decides whether that is the one write. A browser
  // that cannot observe never tells it (the bootstrap is a write, so it does not fail open).
  const headingRef = useRef(null);
  const [headingNode, setHeadingNodeState] = useState(null);
  const setHeadingNode = useCallback((node) => {
    headingRef.current = node;
    setHeadingNodeState(node);
  }, []);
  useEffect(() => {
    if (!headingNode || !onHeadingSeen || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((observed) => {
      if (observed.some((item) => item.isIntersecting)) onHeadingSeen();
    });
    observer.observe(headingNode);
    return () => observer.disconnect();
  }, [headingNode, onHeadingSeen]);

  /** Where focus is owed once a Stop watching has removed the row the reader pressed. */
  const focusIntent = useRef(null);
  /** The chip the reader last focused, so a chip that then disappears can hand focus to All. */
  const focusedChip = useRef(null);
  const allChipRef = useRef(null);
  /** The focus-owed order of the unlisted rows and entry rows, as the page draws them (next row after a removal). */
  const rowOrder = useMemo(
    () => monthGroups.flatMap((group) => group.items.map((item) => (item.type === 'entry'
      ? { kind: 'entry', id: item.view.id }
      : { kind: 'unlisted', id: item.row.key }))),
    [monthGroups],
  );
  /** Records where focus is owed, for a few effect passes at most and FOCUS_INTENT_MS at most. */
  const oweFocus = (intent) => {
    focusIntent.current = intent;
    setTimeout(() => { if (focusIntent.current === intent) focusIntent.current = null; }, FOCUS_INTENT_MS);
  };
  /** Stop watching an unlisted row: the next row takes focus, else the section heading. */
  const stopUnlisted = (row) => {
    const at = rowOrder.findIndex((each) => each.kind === 'unlisted' && each.id === row.key);
    const next = at >= 0 ? rowOrder[at + 1] ?? null : null;
    oweFocus({ stoppedKey: row.key, next });
    void favourites.setStar('date', row.key, row.name, false);
  };
  useLayoutEffect(() => {
    const intent = focusIntent.current;
    if (intent?.watchedEntryId) {
      // The Watch control changed this entry's dates and the strip may then report a lane for it (a render later), which
      // unmounts the row holding focus: only if focus has actually fallen to <body> does it go to the heading.
      if (!document.querySelector(`[data-entry-id="${intent.watchedEntryId}"]`)) {
        focusIntent.current = null;
        if (!document.activeElement || document.activeElement === document.body) headingRef.current?.focus();
      }
    } else if (intent) {
      const find = (attribute, value) => [...document.querySelectorAll(`[${attribute}]`)]
        .find((node) => node.getAttribute(attribute) === value);
      // Only once the removed row is really gone, so the press is never answered a render early.
      if (!find('data-watch-key', intent.stoppedKey)) {
        focusIntent.current = null;
        let target = null;
        if (intent.next?.kind === 'unlisted') {
          target = find('data-watch-key', intent.next.id)?.querySelector('[data-testid="watching-unlisted-stop"]');
        } else if (intent.next?.kind === 'entry') {
          target = find('data-entry-id', intent.next.id)?.querySelector('[data-testid="coming-up-row"]');
        }
        (target ?? headingRef.current)?.focus();
      }
    }
    // A focused chip that is no longer drawn hands focus to All (never to <body>).
    const chip = focusedChip.current;
    if (chip && chip !== 'all' && !visibleChips.some((each) => each.id === chip)) {
      focusedChip.current = null;
      if (!document.activeElement || document.activeElement === document.body) allChipRef.current?.focus();
    }
  });
  const retryRef = useRef(null);
  const retriedRef = useRef(false);
  /** The last focus request this pane answered, so a re-run of the effect below never answers it twice. */
  const handledFocusSeq = useRef(null);
  /** Marks the press, so the effect below knows the focus move is owed to a reader action. */
  const handleRetry = () => {
    retriedRef.current = true;
    onRetry();
  };
  /**
   * Puts focus somewhere real after a retry settles.
   *
   * <p>Pressing the button unmounts it — the whole error paragraph is replaced by the rows, or by
   * a freshly mounted copy of itself — and focus on a removed element falls to {@code <body>},
   * which drops a keyboard reader at the top of the document with no idea whether anything
   * happened. On success focus goes to the section's heading (its focus target); on a second failure it goes
   * back to the new button, which is where they were.
   */
  useEffect(() => {
    if (!retriedRef.current || status === 'loading') return;
    retriedRef.current = false;
    (retryRef.current || headingRef.current)?.focus();
  }, [status]);

  /**
   * Honours the "Further ahead ↓" jump: the shell asks for focus on this section's heading once its dialogs have closed.
   * Answered once per request ({@code seq}), so a re-render never answers it twice.
   */
  useEffect(() => {
    if (!focusRequest) return;
    if (handledFocusSeq.current === focusRequest.seq) return;
    handledFocusSeq.current = focusRequest.seq;
    onFocusHandled?.();
  }, [focusRequest, onFocusHandled]);

  /** A filter press: remembered, and the section scrolls to its top (focus stays on the chip) so the new list starts in view. */
  const chooseFilter = (filterId) => {
    setStoredFilter(filterId);
    writeFurtherAheadFilter(filterId);
    sectionRef.current?.scrollIntoView?.({ block: 'start' });
  };

  /** One entry row. */
  const renderEntry = (entry) => {
    const outside = outsideByEntry.byId.get(entry.id);
    const watchedKeys = watchedKeysOf(entry);
    const open = entryOpen(entry);
    return (
      <WindowComingUpEntry
        key={entry.id}
        entry={entry}
        open={open}
        watched={watchedKeys.length > 0}
        onToggleOpen={() => setOpenFor(entry.id, !open)}
        watchedKeys={watchedKeys}
        // The panel holding the Watch control must not close when the control flips the row's default: the row's
        // current state is first stored as the reader's own press.
        onWatchChange={() => {
          setOpenFor(entry.id, open);
          oweFocus({ watchedEntryId: entry.id });
        }}
        onGoToPlan={onGoToPlan}
        onShowOnMap={onShowOnMap}
        locations={locations}
        onShowWarningOnMap={warningMapDoor}
        todayStr={todayStr}
        outsideLine={outside?.text ?? null}
        outsideDoor={outside && entry.id === outsideByEntry.doorId ? {
          subject: outside.subject,
          count: outsideFacts[outside.subject].roster,
          zeroPicks: outsideFacts.zeroPicks,
        } : null}
      />
    );
  };

  const showChips = status === 'ready' && totalEntries > 0;

  return (
    <section
      ref={sectionRef}
      id={id}
      aria-labelledby={headingId}
      className="wf-sec wf-further-ahead"
      data-testid="further-ahead"
    >
      {/* The sticky bar (D5/D11): the `<h2>`, the filter chips right of it and the topics `?`. The heading's accessible
          name stays its text (the badge is `aria-hidden`; the jump on This week's heading speaks the count), and the
          chips are a labelled group beside it, not inside it. `tabIndex=-1` makes the heading the section's focus
          target, and `scroll-margin` (index.css) keeps it clear of the sticky stack. */}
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
          {badge && (
            <span
              aria-hidden="true"
              data-testid="further-ahead-heading-badge"
              className={badge.band === 'interrupt' ? 'wf-jump-badge wf-jump-badge-rare' : 'wf-jump-badge'}
            >
              {badge.band === 'interrupt' ? '◆' : badge.count}
            </span>
          )}
        </h2>
        {/* Chips and the chronology itself are gated on `ready`: their counts and rows come from data that does not exist
            yet during `idle`/`loading`/`error`, and a row of chips reading zero everywhere would understate the sky
            rather than describe it. */}
        {showChips && (
          <>
            <div
              className="wf-cu-chips"
              role="group"
              aria-label={FURTHER_AHEAD_FILTER_LABEL}
              data-testid="coming-up-chips"
            >
              {visibleChips.map((chip) => (
                <button
                  key={chip.id}
                  ref={chip.id === 'all' ? allChipRef : undefined}
                  type="button"
                  className="wf-cu-chip"
                  data-chip={chip.id}
                  data-testid="coming-up-chip"
                  // `aria-pressed`, not `aria-current`: this is a filter toggle and exactly one chip is on at a time.
                  aria-pressed={activeFilter === chip.id}
                  onFocus={() => { focusedChip.current = chip.id; }}
                  onBlur={() => { if (focusedChip.current === chip.id) focusedChip.current = null; }}
                  onClick={() => chooseFilter(chip.id)}
                >
                  {chip.id !== 'all' && (
                    <>
                      <span className="wf-cu-chip-dot" aria-hidden="true" />
                      {CHIP_GLYPHS[chip.id] && (
                        <span className="wf-cu-gi wf-cu-gi-chip" aria-hidden="true" data-testid="coming-up-chip-glyph">
                          {CHIP_GLYPHS[chip.id]}
                        </span>
                      )}
                    </>
                  )}
                  {chip.label}
                </button>
              ))}
            </div>
            <GuideLink section="furtherAheadTopics" label="Every topic explained" />
          </>
        )}
      </div>
      <div className="wf-cu">
        {/* One always-mounted live region holding whichever of the notes applies.
            ALWAYS mounted, and that is the load-bearing half:
            `docs/engineering/window-first-redesign-plan.md` §5f records that a live region
            inserted in the same commit as its content is unreliably announced, which is why
            `WindowSpotSheet` puts `role="status"` on the element that is there whatever happens
            rather than on the conditional paragraph.

            The empty line is gated on `ready`, not on entry count. "Nothing in the next 90 days"
            rendered while the request is still in flight is a false claim about the sky, and it is
            the state a reader sees for the whole of the first round-trip. */}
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
                onClick={handleRetry}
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
          {status === 'ready' && totalEntries === 0 && unlisted.length === 0 && (
            <p className="wf-cu-note" data-testid="coming-up-empty">
              {`No dates coming up in the next ${ALMANAC_DAYS} days.`}
            </p>
          )}
        </div>

        {/* The since-line (design §6's "the badge must land somewhere"; plan D3/D12/P5), between the bar and the list.
            Gated on `ready`: `badge`/`sinceEntry` both read `events.entries`/`events.bands`, neither of which exists
            before the fetch has answered. Renders nothing of its own when `badge` is null, which covers the
            overwhelmingly common case — "silence is the normal state" (design §6). */}
        {status === 'ready' && (
          <WindowComingUpSinceLine badge={badge} entry={sinceEntry} onMarkSeen={onMarkSeen} />
        )}

        {/* The stale admission for Met Office warnings (W3b): when the warnings feed has not been checked lately,
            the list may be missing or still holding a warning, so say so. There is deliberately no "no warnings"
            state anywhere in this pane, and nothing at all while the feature is off. */}
        {status === 'ready' && served.enabled && served.stale && (
          <WarningFooter
            showAttribution={false}
            stale
            lastCheckedAt={served.lastCheckedAt}
            attribution={served.attribution}
            href={served.metOfficeUrl}
            className="mb-2"
          />
        )}

        {status === 'ready' && monthGroups.map((group, i) => (
          <div key={group.key}>
            <MonthRule
              monthLabel={group.monthLabel}
              year={group.year}
              first={i === 0}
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
              {group.items.map((item) => (item.type === 'entry' ? renderEntry(item.view) : (
                <div
                  key={item.row.key}
                  role="listitem"
                  className="wf-cu-unlisted"
                  data-testid="watching-unlisted"
                  data-watch-key={item.row.key}
                >
                  <span className="wf-cu-unlisted-text">
                    <span className="wf-cu-date">{item.row.dateText}</span>
                    <span className="sr-only">, </span>
                    <span className="wf-cu-unlisted-name">
                      <BookmarkMark className="wf-cu-watchmark" />
                      <span className="sr-only">watching, </span>
                      {item.row.title}
                      <span aria-hidden="true">{' · '}</span>
                      <span className="sr-only">, </span>
                      no longer listed
                    </span>
                  </span>
                  <button
                    type="button"
                    className="wf-cu-unlisted-stop"
                    data-testid="watching-unlisted-stop"
                    onClick={() => stopUnlisted(item.row)}
                  >
                    Stop watching
                    {' '}
                    <span className="sr-only">{item.row.name}</span>
                  </button>
                </div>
              )))}
            </div>
          </div>
        ))}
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
};
