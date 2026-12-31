import React, { useMemo } from 'react';
import PropTypes from 'prop-types';
import { useFavourites } from '../context/FavouritesContext.jsx';
import { useAreaOutlook } from '../hooks/useAreaFind.js';
import useInViewOnce from '../hooks/useInViewOnce.js';
import useHintLatch from '../hooks/useHintLatch.js';
import { QUIET_BELOW, placesRows, windowOfRow } from '../utils/placesRows.js';
import { YOUR_PLACES } from '../utils/favourites.js';
import BookmarkMark from './shared/BookmarkMark.jsx';
import MarkedRating from './shared/MarkedRating.jsx';
import { NOTHING_BETTER, VERDICT_WORDS } from '../utils/verdictWords.js';
import { FavouriteUpsell, upsellEscape, useFavouriteUpsell } from './shared/FavouriteToggle.jsx';
import CloseButton from './shared/CloseButton.jsx';

/** The one-time hint (screen-spec.md D8): it teaches the next action for a reader with nothing saved. */
const PLACES_HINT_LEAD = 'Your places';
const PLACES_HINT_REST = ' appear here. Bookmark one from the map.';
/** The Lite reader's upsell, one body covering places and dates (it replaces the two per-toggle teasers' separate words). */
const PLACES_HINT_UPSELL_HEADING = 'Build your plan';
const PLACES_HINT_UPSELL_BODY = 'Pro keeps your own list of bookmarked places and areas, and can watch dates known in advance. Places get a line of their own above This week; a watched date is marked in Further ahead and, once it is forecast, becomes a lane on its day.';

/**
 * What follows a chip's name: the served figure with its window, or the honest reason there is none. {@code key} is the
 * line as the reader sees it, so rows that say the same thing can be grouped.
 *
 * @param {object} row an area or place row
 * @returns {{node: React.ReactNode, lead: React.ReactNode, key: string, quiet: boolean}}
 */
function lineOf(row) {
  const quietText = (text) => ({ node: text, lead: text, key: text, quiet: true });
  const notRated = () => quietText('not rated yet');
  const best = (label, rating) => ({
    node: <>{`${label}, `}<MarkedRating rating={rating} /></>,
    lead: <>{`${label} · `}<MarkedRating rating={rating} /></>,
    key: `${label}|${rating}`,
    quiet: false,
  });
  if (row.kind === 'area') {
    const { figure } = row;
    if (!figure || (figure.topRating == null && figure.gatedMembers === 0)) return notRated();
    if (figure.topRating == null) return quietText(`${figure.gatedMembers} outside your picks`);
    if (figure.topRating < QUIET_BELOW) return quietText(NOTHING_BETTER);
    return best(figure.label, figure.topRating);
  }
  if (row.gated) return quietText('outside your picks');
  if (row.ruledOut) return quietText(VERDICT_WORDS.STAND_DOWN);
  if (!row.top) return notRated();
  if (row.top.rating < QUIET_BELOW) return quietText(NOTHING_BETTER);
  return best(row.top.label, row.top.rating);
}

/**
 * The rows with where each stands among its neighbours. Consecutive rows with the same line form a group, which prints
 * that line once; the order is never changed. {@code breaks}: on a phone, where anything is grouped, every
 * entry that starts a group (a single is one) starts its own line.
 *
 * @param {Array<object>} rows the rows in the order drawn
 * @returns {Array<object>} each row with its line and its place in its group
 */
function grouped(rows) {
  const lines = rows.map(lineOf);
  const sizes = lines.map(() => 1);
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].key === lines[i - 1].key) sizes[i] = sizes[i - 1] + 1;
  }
  for (let i = lines.length - 2; i >= 0; i -= 1) {
    if (lines[i].key === lines[i + 1].key) sizes[i] = sizes[i + 1];
  }
  const anyGroup = sizes.some((size) => size > 1);
  return rows.map((row, i) => {
    const first = i === 0 || lines[i].key !== lines[i - 1].key;
    const last = i === rows.length - 1 || lines[i].key !== lines[i + 1].key;
    return {
      row, line: lines[i], inGroup: sizes[i] > 1, first, last,
      breaks: anyGroup && i > 0 && first,
    };
  });
}

/**
 * The one-time hint in the row's place: the line, its ✕, and for a Lite reader the Pro pill that opens the upsell.
 * The upsell's state is the row's, handed down.
 */
function PlacesHint({ locked, upsell, onDismiss }) {
  const { setTrigger } = upsell;
  return (
    <div className="wf-fav-section wf-yp wf-yp-hint-wrap" data-testid="your-places-hint">
      <div className="wf-yp-hint">
        {locked ? (
          <button
            type="button"
            ref={setTrigger}
            className="wf-yp-hint-t wf-yp-hint-lite"
            data-testid="your-places-hint-button"
            aria-expanded={upsell.open}
            aria-controls={upsell.open ? upsell.id : undefined}
            onClick={upsell.toggle}
            onKeyDown={upsellEscape(upsell)}
          >
            <BookmarkMark outline className="wf-yp-mark" />
            <span><b className="wf-yp-hint-lead">{PLACES_HINT_LEAD}</b>{PLACES_HINT_REST}</span>
            {' '}
            <span className="wf-lens-pro">Pro</span>
          </button>
        ) : (
          <p className="wf-yp-hint-t m-0" data-testid="your-places-hint-text">
            <BookmarkMark className="wf-yp-mark" />
            <span><b className="wf-yp-hint-lead">{PLACES_HINT_LEAD}</b>{PLACES_HINT_REST}</span>
          </p>
        )}
        <CloseButton size="s" label="Dismiss places hint" testId="your-places-hint-dismiss" onClick={onDismiss} />
      </div>
      {locked && (
        <FavouriteUpsell
          upsell={upsell}
          testIdPrefix="your-places-upsell"
          heading={PLACES_HINT_UPSELL_HEADING}
          body={PLACES_HINT_UPSELL_BODY}
        />
      )}
    </div>
  );
}

PlacesHint.propTypes = {
  locked: PropTypes.bool.isRequired,
  upsell: PropTypes.shape({
    open: PropTypes.bool.isRequired,
    id: PropTypes.string.isRequired,
    toggle: PropTypes.func.isRequired,
    setTrigger: PropTypes.func.isRequired,
  }).isRequired,
  onDismiss: PropTypes.func.isRequired,
};

/**
 * One entry: the name then the served line, as a text button, or plain text when there is nothing to open. In a group the
 * line is printed once, as a lead before the group's first name (hidden from a screen reader); every button still speaks
 * its own name then its own line. The button always sits in the same span, so a re-rank that moves a place in or out of a
 * group never remounts it.
 */
function PlaceItem({
  entry, pressable, onPress,
}) {
  const {
    row, line, inGroup, first, last, breaks,
  } = entry;
  const Chip = pressable ? 'button' : 'span';
  return (
    <li
      className="wf-yp-item"
      data-grouped={inGroup ? 'true' : undefined}
      data-end={last ? 'true' : undefined}
      data-break={breaks ? 'true' : undefined}
    >
      {inGroup && first && (
        <span
          aria-hidden="true"
          className={`wf-yp-lead${line.quiet ? ' wf-yp-quiet' : ''}`}
          data-testid="your-places-lead"
        >
          {line.lead}
          :
        </span>
      )}
      {/* Always there, so a re-rank never remounts the button. On a phone it keeps a name and its `·` on one line. */}
      <span className="wf-yp-pair">
        <Chip
          {...(pressable ? { type: 'button', onClick: (event) => onPress(row, event) } : {})}
          data-testid="your-places-chip"
          data-kind={row.kind}
          data-quiet={line.quiet ? 'true' : undefined}
          className={`wf-yp-chip text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-focus${line.quiet ? ' wf-yp-quiet' : ''}`}
        >
          <span className="wf-yp-name">{row.name}</span>
          <span className="sr-only">,</span>
          {' '}
          <span className={`wf-yp-detail${inGroup ? ' sr-only' : ''}`} data-testid="your-places-detail">{line.node}</span>
        </Chip>
        {inGroup && !last && <span aria-hidden="true" className="wf-yp-sep">·</span>}
      </span>
    </li>
  );
}

PlaceItem.propTypes = {
  entry: PropTypes.shape({
    row: PropTypes.shape({
      kind: PropTypes.oneOf(['area', 'place']).isRequired,
      name: PropTypes.string.isRequired,
    }).isRequired,
    line: PropTypes.shape({
      node: PropTypes.node, lead: PropTypes.node, quiet: PropTypes.bool,
    }).isRequired,
    inGroup: PropTypes.bool.isRequired,
    first: PropTypes.bool.isRequired,
    last: PropTypes.bool.isRequired,
    breaks: PropTypes.bool.isRequired,
  }).isRequired,
  pressable: PropTypes.bool.isRequired,
  onPress: PropTypes.func.isRequired,
};

/**
 * The quiet lines under the list: bookmarked areas not named yet, or nothing of the reader's on the plan.
 */
function PlaceNotes({ unresolved, empty }) {
  return (
    <>
      {/* A bookmarked area the directory has not named yet is said, never silently left out. */}
      {unresolved > 0 && (
        <p className="wf-cu-note" data-testid="your-places-areas-pending">
          {`${unresolved} bookmarked ${unresolved === 1 ? 'area is' : 'areas are'} not shown yet.`}
        </p>
      )}
      {empty && unresolved === 0 && (
        <p className="wf-cu-note" data-testid="your-places-offplan">
          Your bookmarked places are not on the plan right now.
        </p>
      )}
    </>
  );
}

PlaceNotes.propTypes = {
  unresolved: PropTypes.number.isRequired,
  empty: PropTypes.bool.isRequired,
};

/**
 * Your places (find-and-favourites-plan.md F4, D3, D4; one-screen-plan.md D15; screen-spec.md D2; your-places-line-plan.md): the
 * reader's own bookmarked areas and places as ONE LINE OF TEXT above This week, a SEPARATE labelled section that is a
 * sibling of This week's section (not inside it), ruled off beneath. Each place is its name then its status, with no box;
 * the list wraps (hanging under the first place, never under the label) and never scrolls sideways. Each place is a
 * 28 px-tall text button (a named exception to the 34/44 px control heights, screen-spec.md section 3 C4). Places and
 * areas only: a watched date is never here (it is a marked row in Further ahead, and also its day's lane once
 * forecast).
 *
 * <p><b>The order</b> (a licensed client derivation, architecture-decisions.md "Backend-heavy"): best served rating
 * first, the figure the entry prints; ties by drive minutes, then by name (an area has no drive, so it sorts with a
 * place whose drive is unknown: by name). Quiet rows (nothing better than Poor, not rated yet, outside the reader's picks) come
 * last and read muted ({@code wf-yp-quiet}). It is a sort of the reader's own rows by a served figure, never a
 * verdict, a pick or a re-rank of any rating (screen-spec.md "Honesty"). <b>It sorts only once its figures are in</b>:
 * until the area outlook and the place scores have landed the row keeps its insertion order, areas then places.
 *
 * <p>Every figure is served. A place's is its own best window (the same walk Find's place row and the area sheet make,
 * {@code topWindowFor}); an area's is the per-reader outlook ({@code GET /api/areas/outlook}) with its window, never
 * "best of the area" as a verdict, and a Lite-style gated member is counted and never rated. One entry per place:
 * {@code Crimdon Beach Fri sunrise, Worth it}. Consecutive places that would print the same line share it:
 * {@code Fri sunrise · Worth it: Crimdon Beach · Bamburgh}, one flat list still, each name its own button. Below 3★ a place reads quietly
 * ({@code NOTHING_BETTER}); a place or area with nothing rated says so.
 *
 * <p><b>What a tap does.</b> A place with a worthwhile window opens the map view on that window, focused on the place
 * or area ({@code onOpenWindow}). A place with no window to open (quiet, outside the reader's picks, not rated yet)
 * opens the map on the place at its best rated window, or on the map's own window when it has none
 * ({@code onOpenPlace}); an area with none opens its sheet. With no map (no forecast) a chip with nothing to open is
 * plain text, so a control never opens nothing.
 *
 * <p><b>Fetching.</b> {@code useAreaOutlook} fetches only once the row has been on screen, so a reader who never
 * scrolls to a bookmarked area never pays for it.
 *
 * <p><b>The one-time hint</b> (screen-spec.md D8). A reader with nothing saved, while the server says it is still due
 * ({@code hintDue}, {@code placesHintDue}), sees one filled panel in this row's place (Fell F5i §C): {@code Your places appear here. Bookmark one from the map.}
 * with a ✕ ("Dismiss"). A Lite reader sees the same line with the Pro pill, which opens a
 * worded upsell beneath it (one body for places and dates). The ✕ hides it at once, writes the flag and puts focus on
 * the This week heading; the first save, or a dismissal, ends it for good. With the hint gone, a reader with nothing
 * bookmarked sees no row at all (no empty heading, no teaser): a Lite reader meets the upsell on the locked toggles.
 *
 * @param {object} props
 * @param {Array} props.spots the heat spots
 * @param {Array} props.windows the strip's descriptors
 * @param {?object} props.scoreIndex from {@code buildScoreIndex}
 * @param {?Map} props.reachById the reach map the page plans from
 * @param {*} props.allowedLocationIds the briefing's served allowed list, on a shaped body only
 * @param {?function(object): void} props.onOpenWindow opens the map view; given
 *        {@code {window: {date, eventType}, focus, from}}. Null when there is no map
 * @param {?function(object, Element): void} props.onOpenPlace opens the map on a place, given the heat spot and the
 *        pressed control. Null when there is no map; the chip is then plain text
 * @param {function(object, Element): void} props.onOpenArea opens an area's sheet, given the directory entry and the
 *        pressed control
 * @param {boolean} [props.hintDue] whether the one-time hint is still due
 * @param {?function(): void} [props.onDismissHint] records the hint's dismissal
 */
export default function YourPlacesRow({
  spots, windows, scoreIndex, reachById, allowedLocationIds, onOpenWindow, onOpenPlace, onOpenArea,
  hintDue = false, onDismissHint = null, onSettleHint = null,
}) {
  const favourites = useFavourites();
  const upsell = useFavouriteUpsell();
  const [viewRef, inView] = useInViewOnce();
  const ready = favourites.status === 'ready';
  const outlook = useAreaOutlook(inView && ready && favourites.areaIds.size > 0);
  const {
    locked, nothingStarred, hintShown, dismissHint,
  } = useHintLatch({
    favourites, hintDue, onDismissHint, onSettleHint,
  });

  const rows = useMemo(() => (ready ? placesRows({
    bookmarkedAreas: favourites.bookmarkedAreas,
    placeIds: favourites.placeIds,
    spots,
    windows,
    scoreIndex,
    reachById,
    allowedLocationIds,
    outlook,
  }) : []), [
    ready, favourites.bookmarkedAreas, favourites.placeIds, spots, windows, scoreIndex, reachById, allowedLocationIds,
    outlook,
  ]);

  // The one-time hint (screen-spec.md D8) takes this row's place while it is shown (`useHintLatch`).
  if (hintShown) {
    return <PlacesHint locked={locked} upsell={upsell} onDismiss={dismissHint} />;
  }
  // Nothing bookmarked: the row is absent (no empty heading, no teaser). A Lite reader meets the upsell on the locked
  // toggles only, once the hint is gone.
  if (locked || !ready || nothingStarred) return null;

  const entries = grouped(rows);
  const windowOf = (row) => windowOfRow(row, windows, outlook);
  // With no map there is nothing to press for a place (an area still has its sheet): the line is text.
  const isPressable = (row) => {
    if (windowOf(row)) return Boolean(onOpenWindow);
    return Boolean(row.kind === 'area' ? onOpenArea : onOpenPlace);
  };

  const press = (row, event) => {
    const win = windowOf(row);
    if (!win) {
      if (row.kind === 'area') onOpenArea(row.area, event.currentTarget);
      else onOpenPlace(row.spot, event.currentTarget);
      return;
    }
    onOpenWindow({
      window: win,
      focus: row.kind === 'area' ? { kind: 'area', area: row.area } : { kind: 'location', id: row.spot.id, name: row.spot.name },
      from: event.currentTarget,
    });
  };

  return (
    <section
      ref={viewRef}
      className="wf-fav-section wf-yp"
      aria-labelledby="your-places-h"
      data-testid="your-places"
    >
      <h2 id="your-places-h" className="wf-fav-section-h">
        <BookmarkMark className="wf-yp-mark" />
        {YOUR_PLACES}
      </h2>
      {rows.length > 0 && (
        <ul
          className="wf-yp-row m-0 list-none p-0"
          data-testid="your-places-row"
          data-grouped={entries.some((entry) => entry.inGroup) ? 'true' : undefined}
        >
          {entries.map((entry) => (
            <PlaceItem key={entry.row.key} entry={entry} pressable={isPressable(entry.row)} onPress={press} />
          ))}
        </ul>
      )}
      <PlaceNotes unresolved={favourites.areasUnresolved} empty={rows.length === 0} />
    </section>
  );
}

YourPlacesRow.propTypes = {
  /** Whether the one-time hint is still due (the server's `placesHintDue`). */
  hintDue: PropTypes.bool,
  /** Records the hint's dismissal; called once from the ✕. */
  onDismissHint: PropTypes.func,
  /** Called once after the first save while the hint was due. */
  onSettleHint: PropTypes.func,
  spots: PropTypes.arrayOf(PropTypes.object),
  windows: PropTypes.arrayOf(PropTypes.object),
  scoreIndex: PropTypes.shape({ byId: PropTypes.instanceOf(Map), byName: PropTypes.instanceOf(Map) }),
  reachById: PropTypes.instanceOf(Map),
  allowedLocationIds: PropTypes.arrayOf(PropTypes.number),
  onOpenWindow: PropTypes.func,
  onOpenPlace: PropTypes.func,
  onOpenArea: PropTypes.func.isRequired,
};
