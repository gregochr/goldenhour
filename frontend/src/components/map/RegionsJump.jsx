import { useRef } from 'react';
import PropTypes from 'prop-types';
import { foreignModalOverPaneOf } from '../../utils/mapForeignModal.js';
import { useOutsideDismiss } from '../../hooks/useOutsideDismiss.js';
import BestWord from './BestWord.jsx';
import { saysBest } from '../../utils/ratingFace.js';
import { isWorthIt } from '../../utils/tierUtils.js';
import { worthItCount } from '../../utils/verdictWords.js';
import { rampForKind } from '../../utils/kindRamp.js';
import { useTheme } from '../../hooks/useTheme.js';
import { formatDriveDuration } from '../../utils/briefingDisplay.js';
import BottomSheet from '../BottomSheet.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { useFitToFrame } from '../../hooks/useFitToFrame.js';
import { useFavourites } from '../../context/FavouritesContext.jsx';
import BookmarkMark from '../shared/BookmarkMark.jsx';
import { FavouriteUpsell, upsellEscape, useFavouriteUpsell } from '../shared/FavouriteToggle.jsx';
import { pickerEntries } from '../../utils/favourites.js';
import Caret from '../shared/Caret.jsx';

/** The way back, above the rows it undoes. Drawn only while a jump stands — see the class doc. */
function JumpReset({ activeRegion, resetLabel, onReset }) {
  if (!activeRegion || !onReset) return null;
  return (
    <button
      type="button"
      data-testid="wf-jump-reset"
      className="wf-jump-row wf-jump-reset"
      onClick={onReset}
    >
      <span className="wf-jump-name">
        <span aria-hidden="true">&#8634; </span>
        Back to {resetLabel}
      </span>
    </button>
  );
}

JumpReset.propTypes = {
  activeRegion: PropTypes.string,
  resetLabel: PropTypes.string,
  onReset: PropTypes.func,
};

/**
 * A Lite reader's one entry: the first of Your places, with the Pro pill, opening the worded upsell. A plain function, not
 * a component, so the section's node is kept when the reader turns from Lite to ready or back.
 */
function lockedFavourites(upsell) {
  // Named apart from the object, so that reading it for the ref is not a read of the upsell during render.
  const { setTrigger } = upsell;
  return (
    <div className="wf-fav-section" role="group" aria-label="Your places" data-testid="wf-jump-favourites-locked">
      <button
        type="button"
        ref={setTrigger}
        data-testid="wf-jump-favourite-locked"
        className="wf-jump-row"
        aria-expanded={upsell.open}
        aria-controls={upsell.open ? upsell.id : undefined}
        onClick={upsell.toggle}
        onKeyDown={upsellEscape(upsell)}
      >
        <span className="wf-jump-name"><BookmarkMark outline className="wf-yp-mark" />My places</span>
        <span className="wf-jump-drive" />
        <span className="wf-jump-score"><span className="wf-lens-pro">Pro</span></span>
      </button>
      <FavouriteUpsell upsell={upsell} testIdPrefix="wf-jump-favourite-upsell" />
    </div>
  );
}

/**
 * Your places (F4): `My places` (the served merged set) and one entry per bookmarked area, above the regions. A Lite
 * reader gets the same first entry with the Pro pill. Nothing for anyone else. The upsell's state is the parent's: it
 * outlives the list closing.
 */
function JumpFavourites({
  favourites, upsell, onSelectFavourite, activeFavourite,
}) {
  if (!onSelectFavourite) return null;
  if (favourites.status === 'locked') return lockedFavourites(upsell);
  if (favourites.status !== 'ready') return null;
  const entries = pickerEntries(favourites, favourites.bookmarkedAreas);
  if (entries.length === 0) return null;
  return (
    <div className="wf-fav-section" role="group" aria-label="Your places" data-testid="wf-jump-favourites">
      {entries.map((entry) => (
        <button
          key={entry.key}
          type="button"
          data-testid="wf-jump-favourite"
          className="wf-jump-row"
          aria-current={entry.key === activeFavourite ? 'true' : undefined}
          onClick={() => onSelectFavourite(entry)}
        >
          <span className="wf-jump-name">
            {entry.mark && <BookmarkMark className="wf-yp-mark" />}
            {entry.name}
          </span>
          <span className="wf-jump-drive">{`${entry.count} ${entry.count === 1 ? 'place' : 'places'}`}</span>
          <span className="wf-jump-score" />
        </button>
      ))}
    </div>
  );
}

JumpFavourites.propTypes = {
  favourites: PropTypes.shape({
    status: PropTypes.string.isRequired,
    locationIds: PropTypes.instanceOf(Set),
    bookmarkedAreas: PropTypes.array,
  }).isRequired,
  upsell: PropTypes.shape({
    open: PropTypes.bool.isRequired,
    id: PropTypes.string.isRequired,
    toggle: PropTypes.func.isRequired,
    setTrigger: PropTypes.func.isRequired,
  }).isRequired,
  onSelectFavourite: PropTypes.func,
  activeFavourite: PropTypes.string,
};

/** One region row, as {@code utils/regionsJump.buildJumpRows} builds it. */
const ROW_SHAPE = PropTypes.shape({
  name: PropTypes.string.isRequired,
  driveMinutes: PropTypes.number,
  beyondArea: PropTypes.bool.isRequired,
  bestRating: PropTypes.number,
  /** Best-first rows only: the served verdict word, its tier, and the drilldown's "k of m at 4★+" counts. */
  verdictLabel: PropTypes.string,
  tier: PropTypes.string,
  atFourPlus: PropTypes.number,
  placeCount: PropTypes.number,
  showCounts: PropTypes.bool,
  /** A shaped region with none of the reader's picks: a Pro pill for the ceiling, and the outside-count words. */
  outside: PropTypes.bool,
  outsideCount: PropTypes.number,
});

/** A row's drive words, with the "beyond your area" suffix; nothing when the drive was never measured. */
function driveWords(row) {
  if (row.driveMinutes == null) return '';
  return `${formatDriveDuration(row.driveMinutes)}${row.beyondArea ? ' · beyond your area' : ''}`;
}

/**
 * A row's score cell: the Pro pill, a dash, or the best place: its mark and word where it adds one (a night row has no
 * word of its own, so it always does), or on a past window its stars.
 */
function scoreCell(row, ramp, words, eventType) {
  if (row.outside) return <span className="wf-lens-pro" data-testid="wf-jump-pro">Pro</span>;
  if (row.bestRating == null) return <span className="wf-jump-unscored">&mdash;</span>;
  if (words) {
    return saysBest(row.bestRating, row.verdictLabel, eventType)
      ? <BestWord rating={row.bestRating} color={ramp.hex(row.bestRating)} eventType={eventType} />
      : null;
  }
  return (
    <>
      <i aria-hidden="true" style={{ background: ramp.hex(row.bestRating) }} />
      {row.bestRating}&#9733;
    </>
  );
}

/** One region row. */
function JumpRow({
  row, words, ramp, eventType, current, onSelectRegion,
}) {
  return (
    <button
      type="button"
      data-testid="wf-jump-row"
      className="wf-jump-row"
      // The jump in force, marked where it was chosen — nothing else on this tab names it. A CSS
      // treatment rather than an extra glyph or a fourth grid column, both of which would move the
      // marked row's own text out of line with every other row's.
      aria-current={current ? 'true' : undefined}
      onClick={() => onSelectRegion(row.name)}
    >
      <span className="wf-jump-name">{row.name}</span>
      <span data-testid="wf-jump-drive" className="wf-jump-drive">{driveWords(row)}</span>
      <span className="wf-jump-score">{scoreCell(row, ramp, words, eventType)}</span>
      {/* The second line, only for a region the window's served verdict answers for (best-first order,
          glance-to-map-plan.md G1). The count is never "in reach": it is of the
          places the window could rate in the scope, the drilldown's figure, and the reach words carry a different
          claim (`reachWordHolds`). A shaped region with none of the reader's picks says what the drilldown says. */}
      {row.verdictLabel && (
        <span data-testid="wf-jump-sub" className="wf-jump-sub">
          <span data-testid="wf-jump-word" className="wf-jump-word" data-tier={row.tier}>{row.verdictLabel}</span>
          {row.showCounts && (
            <span data-testid="wf-jump-count">
              {words
                ? worthItCount(row.atFourPlus, row.placeCount, isWorthIt(row))
                : `${row.atFourPlus} of ${row.placeCount} at 4\u2605+`}
            </span>
          )}
          {row.outside && (
            <span data-testid="wf-jump-outside">
              {`Outside your sub-regions \u00b7 ${row.outsideCount} ${row.outsideCount === 1 ? 'place' : 'places'}`}
            </span>
          )}
        </span>
      )}
    </button>
  );
}

JumpRow.propTypes = {
  row: ROW_SHAPE.isRequired,
  words: PropTypes.bool.isRequired,
  eventType: PropTypes.string,
  ramp: PropTypes.shape({ hex: PropTypes.func.isRequired }).isRequired,
  current: PropTypes.bool.isRequired,
  onSelectRegion: PropTypes.func.isRequired,
};

/** The list's own trigger. */
function JumpChip({ open, onOpenChange }) {
  return (
    <button
      type="button"
      data-testid="wf-jump-chip"
      className="wf-jump-chip"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls="wf-jump-menu"
      onClick={() => onOpenChange(!open)}
    >
      <span aria-hidden="true">&#9678; </span>
      Regions
      <Caret />
    </button>
  );
}

JumpChip.propTypes = {
  open: PropTypes.bool.isRequired,
  onOpenChange: PropTypes.func.isRequired,
};

/** The list's own chip, in its root. */
const chipOf = (root) => root?.querySelector('[data-testid="wf-jump-chip"]') ?? null;

/**
 * The Map tab's Regions jump list (map-tab-v2-plan.md §3 P11,
 * `docs/design/map-tab-v2/README.md` §2 "Regions jump list — search, without a text field") —
 * "search, without a text field": `◎ Regions ▾` opens one row per region, nearest measured drive
 * first, and selecting a row is the whole interaction.
 *
 * <p>Purely presentational and fully controlled, exactly like `FiltersPopover`/`MapLegendPanel`:
 * every row is a prop (`rows`, from `utils/regionsJump.buildJumpRows`) and this component owns only
 * its own open/close plumbing (click-outside, `Escape`) plus the row markup. It derives nothing —
 * the sort, the "beyond your area" suffix and the best-score join all happen in the caller, off the
 * SAME data every other chrome on this tab reads, so a second implementation cannot disagree with
 * the first about where a region sits.
 *
 * <h2>Phone: the same rows, in a {@code BottomSheet} (map-tab-v2-plan.md §3 P12)</h2>
 *
 * <p>README "Responsive" table: the 300px popover becomes a bottom sheet under the app's own
 * {@code useIsMobile} breakpoint, the exact same treatment `FiltersPopover` takes and for the same
 * reasons — see that component's class doc for the full reasoning (shared row markup, `modal={false}`
 * because this is a disclosure widget rather than a dialog, and the outside-click listener gated off
 * on the phone because `BottomSheet` owns its own backdrop dismissal there).
 *
 * <h2>The way back is a row in this list, not a control somewhere else</h2>
 *
 * <p>A jump is a completed navigation, so its inverse belongs beside the action that caused it.
 * Before this, undoing one meant `CentreOnHomeControl`'s `⌂` or `FiltersPopover`'s scope
 * segment — and on the phone the first is hidden outright (`map.css`'s
 * `.wf-map-tab .map-home-control { display: none }`, because the bottom bar covers Leaflet's
 * bottom-right corner) while the second is withheld whenever the area frame does not narrow
 * (`heat.hasHome`). A phone reader with no saved postcode therefore had NO way back at all, and one
 * with a postcode had a way back filed under a different chip that never mentions regions. So
 * `resetLabel`/`onReset` render one more row at the top of the list, and `activeRegion` marks the
 * row whose jump is in force. ⚠️ Not the only thing on the tab that names it — the map's lens note
 * carries the region clause too — but that note shows only on a Plan-door arrival carrying that same
 * region, so on every other route here this list is the only place the framed region is named.
 *
 * <p>The reset row is drawn ONLY while a jump stands (`activeRegion` non-null). With no jump there
 * is nothing to undo and the row would be the no-op control `FiltersPopover`'s own scope comment
 * bans outright. Its label names the scope the reader LANDS in rather than saying "all regions",
 * because a reader whose scope is My area lands back in My area — a subset — and the
 * caller is the only place that knows which (see `useMapScope`'s `jumpResetLabel`).
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {Function} props.onOpenChange
 * @param {Array<{name: string, driveMinutes: ?number, beyondArea: boolean, bestRating: ?number}>}
 *        props.rows from {@code utils/regionsJump.buildJumpRows}
 * @param {(regionName: string) => void} props.onSelectRegion
 * @param {?string} [props.activeRegion] the region the map's jump-fit override is currently framing
 *        ({@code useMapScope}'s {@code jumpFitOverride.regionName}), or null when no jump stands
 * @param {?string} [props.resetLabel] the scope the reset row returns to, already resolved by the
 *        caller — "My area", "Everywhere", or an away origin's own "Around …"
 * @param {?Function} [props.onReset] clears the standing jump ({@code useMapScope}'s {@code clearRegionJump})
 * @param {?Function} [props.onSelectFavourite] Your places (F4): frames a bookmarked set ({@code My places}, or one
 *        bookmarked area) the way a region is framed, given the entry from {@code pickerEntries}. Absent, the section is
 *        not drawn. The entries are a separate labelled section, never a rank position among the regions
 * @param {?string} [props.activeFavourite] the entry key whose frame is in force
 * @param {boolean} [props.words] whether the window on screen speaks words ({@code speaksWords})
 * @param {string} [props.eventType] the window on screen's kind: its marks' ramp, and whether it has a Standout
 */
export default function RegionsJump({
  open, onOpenChange, rows, onSelectRegion, words = false, eventType,
  activeRegion = null, resetLabel = null, onReset = null,
  chipHidden = false, restoreFallback = null, onSelectFavourite = null, activeFavourite = null,
}) {
  // The theme's ramp (F4a): a theme change re-renders this and re-colours the swatch.
  const ramp = rampForKind(eventType, useTheme());
  const rootRef = useRef(null);
  const favourites = useFavourites();
  const favouriteUpsell = useFavouriteUpsell();
  const isMobile = useIsMobile();
  /**
   * Focus-in-and-restore for the DESKTOP popover — never containment (`useDialogFocus`'s own class
   * doc records why this app refuses to trap app-wide). The phone twin has had this since it was
   * built, because `BottomSheet` runs the same hook; the popover never did, and pressing a row
   * unmounts it while that row still holds focus, which browsers reset to `<body>` — the exact
   * failure that hook's doc names. Harmless while every row was a jump, and no longer: the reset
   * row's whole job is recovery, so ending a press with the reader's place thrown away is the
   * opposite of what it is for. Passing `open && !isMobile` keeps it a no-op on the phone, where
   * `BottomSheet` already owns it — running both would restore focus twice.
   *
   * <p>The fallback is the chip: a popover reopened with the Lite upsell still open has that upsell take focus
   * first, so the "opener" the hook records is a node inside the popover, which is gone when it closes.
   */
  const popoverRef = useDialogFocus(open && !isMobile, { restoreFallback: () => chipOf(rootRef.current) });
  useFitToFrame(popoverRef, rootRef, { direction: 'down', open, disabled: isMobile });

  // Desktop/tablet only — `FiltersPopover`'s identical guard, for the identical reason.

  // A press on the MAP dismisses nothing on desktop and tablet — `useOutsideDismiss` carries that
  // rule for all six map panels so they cannot drift apart.
  //
  // ⚠️ **The phone is genuinely different, and the rule does not hold there.** `enabled: !isMobile`
  // withholds the listener because the `BottomSheet` below is portalled outside `rootRef` and this
  // would close it on the first tap inside it — but that sheet's own backdrop is `fixed inset-0`
  // with `onClick={onClose}` and it locks body scroll, so a tap on the map DOES dismiss here and
  // the map cannot be panned at all while it is open. Pre-existing (the sheet's behaviour, not
  // L3's) and recorded rather than fixed, because changing it means changing `BottomSheet`'s own
  // dismiss surface — map-landing-plan.md §6 Q9.
  useOutsideDismiss({
    open, rootRef, onDismiss: () => onOpenChange(false), enabled: !isMobile,
  });

  function onKeyDown(e) {
    // ⚠️ Stand down entirely while a dialog from OUTSIDE the map pane is over it — the same
    // predicate `MapView`'s pane handler and the drilldown's two panels read. Without it this
    // operates the map BEHIND an open sheet: `map-landing-plan.md`
    // §4 #37 recorded that for the two panels, and an accessibility lens then found this control
    // is on the very route that reaches them — a keyboard reader gets here by Tabbing out of the
    // non-trapping sheet onto the pill, so the drilldown cannot be opened behind a sheet without
    // opening THIS first.
    if (foreignModalOverPaneOf(rootRef.current)) return;
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      onOpenChange(false);
    }
  }

  // The rows themselves — identical on every viewport. Only the wrapper differs (popover on
  // desktop/tablet, `BottomSheet` on the phone), `FiltersPopover`'s own pattern.
  const panelBody = rows.length === 0 ? (
    <div data-testid="wf-jump-empty" className="wf-jump-empty">No regions yet</div>
  ) : rows.map((row) => (
    <JumpRow
      key={row.name}
      row={row}
      words={words} ramp={ramp} eventType={eventType}
      current={row.name === activeRegion}
      onSelectRegion={onSelectRegion}
    />
  ));

  const listBody = (
    <>
      <JumpReset activeRegion={activeRegion} resetLabel={resetLabel} onReset={onReset} />
      <JumpFavourites
        favourites={favourites} upsell={favouriteUpsell}
        onSelectFavourite={onSelectFavourite} activeFavourite={activeFavourite}
      />
      {panelBody}
    </>
  );

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={rootRef} data-testid="wf-jump" className="wf-jump" onKeyDown={onKeyDown}>
      {/* ⚠️ Withheld, not merely hidden, on the phone Layers section's host mount
          (map-mobile-sheet-plan.md §3 M2 task 6): the trigger there is a Layers row inside the
          peek sheet, not this chip — a second, invisible-but-present button would still take a tab
          stop and a hit-test no reader could see the reason for. */}
      {!chipHidden && <JumpChip open={open} onOpenChange={onOpenChange} />}

      {isMobile ? (
        <BottomSheet
          open={open}
          onClose={() => onOpenChange(false)}
          label="Jump to a region"
          back="close"
          modal={false}
          reserveCloseStrip
          restoreFallback={restoreFallback}
        >
          <div id="wf-jump-menu" data-testid="wf-jump-menu" className="wf-jump-sheet">
            {listBody}
          </div>
        </BottomSheet>
      ) : (
        open && (
          <div
            ref={popoverRef}
            tabIndex={-1}
            id="wf-jump-menu"
            data-testid="wf-jump-menu"
            className="wf-jump-menu"
            role="dialog"
            aria-label="Jump to a region"
          >
            {listBody}
          </div>
        )
      )}
    </div>
  );
}

RegionsJump.propTypes = {
  words: PropTypes.bool,
  eventType: PropTypes.string,
  open: PropTypes.bool.isRequired,
  onOpenChange: PropTypes.func.isRequired,
  rows: PropTypes.arrayOf(ROW_SHAPE).isRequired,
  onSelectRegion: PropTypes.func.isRequired,
  activeRegion: PropTypes.string,
  resetLabel: PropTypes.string,
  onReset: PropTypes.func,
  onSelectFavourite: PropTypes.func,
  activeFavourite: PropTypes.string,
  /**
   * Withholds the standalone trigger chip while still mounting the sheet/popover — the phone
   * Layers section provides its own trigger row instead (map-mobile-sheet-plan.md §3 M2 task 6).
   */
  chipHidden: PropTypes.bool,
  /** Forwarded to `BottomSheet`'s own prop of the same name (phone only). */
  restoreFallback: PropTypes.func,
};
