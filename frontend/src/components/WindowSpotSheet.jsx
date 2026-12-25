import React, { useState } from 'react';
import PropTypes from 'prop-types';
import Modal from './shared/Modal.jsx';
import BottomSheet from './BottomSheet.jsx';
import WindowSpotCard, { SPOT_SHAPE } from './WindowSpotCard.jsx';
import { locationTypeLabel } from '../utils/locationTypes.js';
import { REACH_TIERS, tierById } from '../utils/reachLens.js';
import { placesOf, spotOrderStatement } from '../utils/windowFirstSpots.js';
import {
  ANY_TYPE_ID,
  RATING_FLOORS,
  browseCountLine,
  browseEmptyLine,
  browseSpots,
  hasRatings,
  isWidened,
  ratingFloorById,
  spotTypes,
  typeOptionsFor,
} from '../utils/windowSpotBrowse.js';
import CloseButton from './shared/CloseButton.jsx';
import Facts from './shared/Facts.jsx';

/** One segmented control. The bar's own markup, so a chip reads the same wherever it sits. */
function Segment({ id, label, options, value, disabled, onSelect, segClassName = '' }) {
  return (
    <div className="wf-lens-controls">
      <span className="wf-lens-k" id={`${id}-label`}>{label}</span>
      <div
        className={`wf-seg${segClassName ? ` ${segClassName}` : ''}`}
        role="group"
        aria-labelledby={`${id}-label`}
        data-testid={id}
      >
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            data-testid={`${id}-option`}
            data-option={option.id}
            // `aria-pressed` rather than a radiogroup, matching the lens bar: these are toggle
            // buttons in a labelled group, not form inputs.
            aria-pressed={option.id === value}
            disabled={disabled}
            onClick={() => onSelect(option.id)}
            className={`wf-seg-btn${option.id === value ? ' on' : ''}`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

Segment.propTypes = {
  id: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  options: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
  })).isRequired,
  value: PropTypes.string.isRequired,
  disabled: PropTypes.bool,
  onSelect: PropTypes.func.isRequired,
  /** Marks the axis. The rating floor is green on both surfaces, or it is two settings. */
  segClassName: PropTypes.string,
};

/**
 * What the footer may say about how long each control's choice lives.
 *
 * <p>Derived rather than written out, because the design's line — "Rating floor is remembered ·
 * reach and type reset each visit" — names three controls unconditionally and two of them are
 * conditional. Claiming a setting is remembered on a window that offers no such control describes
 * something the reader cannot see; claiming type resets when no type control was drawn does the
 * same.
 *
 * <p><b>All three now reset, and the rating floor's clause changed with the handoff.</b> The floor
 * used to be stored from here, so the sentence read "Rating floor is remembered". It is now a
 * page-wide lens the bar owns and the sheet only inherits — what the reader changes in the dialog
 * is a browsing deviation that dies with it, exactly like reach — so saying it is remembered would
 * describe the bar's floor while pointing at a control that no longer keeps one.
 *
 * @param {object}  offered
 * @param {boolean} offered.rating whether the rating floor is on screen
 * @param {boolean} offered.type   whether the type control is on screen
 * @param {boolean} offered.reach  whether the reach control can be moved by this user
 * @returns {?string} the sentence, or null when there is nothing true to say
 */
function persistenceNote({ rating, type, reach }) {
  const perVisit = [
    reach ? 'reach' : null, rating ? 'rating' : null, type ? 'type' : null,
  ].filter(Boolean);
  if (perVisit.length === 0) return null;
  const verb = perVisit.length === 1 ? 'resets' : 'reset';
  const last = perVisit[perVisit.length - 1];
  const named = perVisit.length === 1
    ? last
    : `${perVisit.slice(0, -1).join(', ')} and ${last}`;
  // Sentence case on the leading clause, so the footer does not open lowercase beside the count.
  return `${named.charAt(0).toUpperCase() + named.slice(1)} ${verb} each visit`;
}

/**
 * The footer's sort claim. Under the warning lens the list is two sections, so the claim says so: the order inside
 * each is still {@link spotOrderStatement}'s.
 *
 * @param {Array<object>} spots the spots as rendered
 * @param {boolean} split whether the list is split into "In this warning" and "Others"
 * @returns {string}
 */
function orderClaim(spots, split) {
  const base = spotOrderStatement(spots);
  if (!split) return base;
  return `In this warning first, then the others, each ${base.charAt(0).toLowerCase()}${base.slice(1)}`;
}

/** The dialog's heading: kicker, window and time, the "widened" mark, and (outside a bottom sheet) its ✕. */
function SheetHead({
  card, label, widened, presentation, onClose,
}) {
  return (
    <div className="wf-sheet-head">
      {/* The KICKER as well as the title, and it is not decoration. On a lead card `when` is
          the bare event — "Sunset" — because the day has moved into the kicker; without it the
          header of a dialog opened from a six-window page reads "Sunset · 22:41" and names no
          day at all. Found in the browser, not by a test. It takes the card's own accent so the
          two headings read as the same heading. */}
      {card.kicker && (
        <span data-testid="window-spot-sheet-kicker" className="wf-sheet-k">
          {card.kicker}
        </span>
      )}
      <span data-testid="window-spot-sheet-title" className="wf-sheet-t">
        <Facts items={[card.when, card.time]} />
      </span>
      {/* c6's own remedy, and only while it is true. */}
      {widened && (
        <span data-testid="window-spot-sheet-widened" className="wf-sheet-w">
          widened for browsing
        </span>
      )}
      {/* In a bottom sheet the sheet's own ✕ closes it; a second one here would be two. */}
      {presentation !== 'sheet' && (
        <CloseButton label={`Close ${label}`} testId="window-spot-sheet-close" onClick={onClose} />
      )}
    </div>
  );
}

SheetHead.propTypes = {
  card: PropTypes.shape({ when: PropTypes.string.isRequired, kicker: PropTypes.string, time: PropTypes.string }).isRequired,
  label: PropTypes.string.isRequired,
  widened: PropTypes.bool.isRequired,
  presentation: PropTypes.oneOf(['modal', 'sheet']).isRequired,
  onClose: PropTypes.func.isRequired,
};

/**
 * The three browsing controls. Each group is one object: {@code rating} and {@code type} are null when their control
 * is not offered. The values and setters are the sheet's.
 */
function SheetFilters({ reach, rating, type }) {
  // The greying stops at the controls, exactly as the lens bar's does: WCAG 1.4.3 exempts an
  // inactive component, which is what licenses a greyed tier — it does not license the
  // upsell that explains it, which sits outside.
  return (
    <div className="wf-sheet-fbar">
      <div
        data-testid="window-spot-sheet-reach-wrap"
        className={`wf-sheet-seg-wrap${reach.locked ? ' wf-lens-locked' : ''}`}
      >
        <Segment
          id="window-spot-sheet-reach"
          // The bar's own phone shortening of this same control, and deliberately origin-free:
          // the sheet inherits whatever origin the bar is on and takes no `originBase`, so
          // `Drive` is true under home and away alike. It read `How far` until 2026-09-05,
          // which shared a stem with the bar's then-`How far tonight` — when that caption
          // became `Drive from home`, this one was the only reach control on the tab still
          // speaking the old vocabulary, and c6's "one source" reads as one source only while
          // the two ends sound like one control.
          label="Drive"
          options={REACH_TIERS}
          value={reach.value}
          // `disabled` as well as the wrapper's `pointer-events: none`, because pointer-events
          // does not stop a keyboard.
          disabled={reach.locked}
          onSelect={reach.onSelect}
        />
      </div>
      {reach.locked && (
        <span data-testid="window-spot-sheet-upsell" className="wf-lens-pro">Pro</span>
      )}

      {/* Offered only where there is something to floor — see `windowSpotBrowse.js`. The gate
          keys on the same predicate, so a floor can never run without its control on screen. */}
      {rating && (
        <Segment
          id="window-spot-sheet-rating"
          segClassName="wf-seg-rating"
          label="At least"
          options={RATING_FLOORS}
          value={rating.value}
          onSelect={rating.onSelect}
        />
      )}

      {/* Empty whenever the window's spots offer fewer than two distinct types, which is when a
          type control would be a label wearing a control's clothes. */}
      {type && (
        <Segment
          id="window-spot-sheet-type"
          label="Type"
          options={type.options}
          value={type.value}
          onSelect={type.onSelect}
        />
      )}
    </div>
  );
}

SheetFilters.propTypes = {
  reach: PropTypes.shape({
    value: PropTypes.string.isRequired, locked: PropTypes.bool.isRequired, onSelect: PropTypes.func.isRequired,
  }).isRequired,
  rating: PropTypes.shape({ value: PropTypes.string.isRequired, onSelect: PropTypes.func.isRequired }),
  type: PropTypes.shape({
    options: PropTypes.arrayOf(PropTypes.object).isRequired,
    value: PropTypes.string.isRequired,
    onSelect: PropTypes.func.isRequired,
  }),
};

/** The scroll list: the cards, in two headed sections under the warning lens, or the empty sentence. */
function SheetSpotList({
  visible, warnIds, browseArgs, showTypes, typesByName, onOpenSpot,
}) {
  const renderSpot = (spot) => (
    <WindowSpotCard
      key={spot.key}
      spot={spot}
      // Words rather than icons, and only where the control that uses them is on screen:
      // the chip says "Seascape" and so does the card, which is the whole reason the type
      // is stated here at all.
      typeLabels={showTypes
        ? spotTypes(spot, typesByName).map(locationTypeLabel)
        : undefined}
      onOpen={() => onOpenSpot?.(spot)}
    />
  );
  let cards;
  if (warnIds) {
    // The warning lens (plan section 16.6): the same list in the same order, split in two under headings. A partition of
    // `visible`, so the count below and the order within each section are the ones the sheet has always had.
    const inWarning = visible.filter((spot) => warnIds.has(Number(spot.locationId)));
    const others = visible.filter((spot) => !warnIds.has(Number(spot.locationId)));
    cards = (
      <>
        {inWarning.length > 0 && (
          <h3 data-testid="window-spot-sheet-in-warning" className="wf-sheet-sec">In this warning</h3>
        )}
        {inWarning.map(renderSpot)}
        {others.length > 0 && (
          <h3 data-testid="window-spot-sheet-others" className="wf-sheet-sec">Others</h3>
        )}
        {others.map(renderSpot)}
      </>
    );
  } else {
    cards = visible.map(renderSpot);
  }
  // Always mounted, and the empty message lives INSIDE it — which is what the mock does
  // and what the retired pick dialog does with its own prose. This is the card's only scroll
  // container: swapping it for a sibling paragraph when nothing matches leaves a short
  // viewport (a landscape phone, a 400% zoom) with a header, three rows of controls and a
  // footer inside `overflow: hidden` and nothing able to scroll.
  return (
    <div data-testid="window-spot-sheet-list" className="wf-sheet-list">
      {visible.length > 0 ? cards : (
        <p data-testid="window-spot-sheet-empty" className="wf-sheet-none tabular-nums">
          {/* The same arguments the list was built from, so the sentence is derived from the
              very call that produced nothing rather than from a parallel reading of the state. */}
          {browseEmptyLine(browseArgs)}
        </p>
      )}
    </div>
  );
}

SheetSpotList.propTypes = {
  visible: PropTypes.arrayOf(PropTypes.shape(SPOT_SHAPE)).isRequired,
  warnIds: PropTypes.instanceOf(Set),
  /** The arguments {@code visible} was built from, so the empty sentence reads the same call. */
  browseArgs: PropTypes.object.isRequired,
  showTypes: PropTypes.bool.isRequired,
  typesByName: PropTypes.instanceOf(Map),
  onOpenSpot: PropTypes.func,
};

/** The footer: the live count with what it is sorted by, and how long the choices last. */
function SheetFoot({
  spots, visible, split, note,
}) {
  const visibleMine = placesOf(visible);
  return (
    <div className="wf-sheet-foot tabular-nums">
      {/* The sort claim is dropped when nothing is drawn. `spotOrderStatement` derives its
          sentence from the spots, and over an empty list every key is absent — so it falls
          through to "Listed alphabetically", which is vacuously true and reads as a claim about
          an ordering that never happened. §6 asks that a footer's claimed sort match what is
          rendered; with nothing rendered the honest answer is to say nothing. */}
      {/* `role="status"` on the ALWAYS-mounted count, not on the conditional empty paragraph:
          a live region inserted into the DOM in the same commit as its content is unreliably
          announced, so the one element that survives every filter press is the one that can
          carry it. Pressing a chip otherwise rewrites the list in silence. */}
      <span data-testid="window-spot-sheet-count" role="status">
        <Facts
          items={[
            browseCountLine(visibleMine.length, placesOf(spots).length),
            // The places outside the reader's sub-regions (S5b-1) are in neither half of the count: named after it.
            visible.length > visibleMine.length ? `${visible.length - visibleMine.length} outside` : null,
            visibleMine.length > 0 ? orderClaim(visibleMine, split) : null,
          ]}
        />
      </span>
      {note && <span data-testid="window-spot-sheet-note">{note}</span>}
    </div>
  );
}

SheetFoot.propTypes = {
  spots: PropTypes.arrayOf(PropTypes.shape(SPOT_SHAPE)).isRequired,
  visible: PropTypes.arrayOf(PropTypes.shape(SPOT_SHAPE)).isRequired,
  split: PropTypes.bool.isRequired,
  note: PropTypes.string,
};

/**
 * The drill-down — one window's whole spot list, with the filters that only matter while browsing.
 *
 * <h2>⚠️ The rating floor moved to the bar; this one inherits it</h2>
 *
 * <p>Plan §5f put the floor here and argued the scope. The design handoff overrules that and makes
 * it a page-wide lens; {@code utils/ratingLens.js} records why §5f's stated hazard does not fire.
 * What this sheet keeps is the <em>browsing</em> half: it opens on the bar's floor and its own
 * changes are local, which is precisely how the reach control here has always worked. Nothing in
 * this component reads or writes storage any more.
 *
 * <p>Its option list is one step longer than the bar's — the 5★ step lives here and nowhere else.
 * A floor that usually empties the rendered windows at once is no use on a sticky bar; over one window's
 * whole list "show me only the best" is a real question, and it is a browsing choice that dies with
 * the dialog rather than a stored preference the bar could not then draw a pressed chip for.
 *
 * <h2>The reach control inherits, and says so only when it has moved</h2>
 *
 * <p>{@code Adversarial Review.html} charge c6 ("Reach is stated in three places", Guilty) asks for
 * exactly one source: "the lens shows it, the rail stops repeating it, the drilldown inherits and
 * says 'widened for browsing'". So the sheet opens on the bar's tier and the header carries the
 * clause only while the two differ — a widening that is temporary by construction, since closing
 * the sheet unmounts the state that held it.
 *
 * <p><b>The reach control takes the same LITE lock the bar does.</b> §7 makes reach a PRO control
 * and {@code useReachLens} pins a LITE user to "Any" so that nothing is ever withheld. A second,
 * unlocked reach control one click away would hand back the ability to narrow that the greyed bar
 * had just reserved, and would make the "Pro" pill describe nothing. The rating floor and the type
 * are <em>not</em> gated: they need no per-user data, they withhold nothing a role could not
 * already see, and CLAUDE.md's rule is breadcrumbs rather than paywalls.
 *
 * <h2>No star in the header</h2>
 *
 * <p>The design's header reads {@code N spots · best B}. The star goes, and the count moves to the
 * footer where the sort claim already lives. {@code compareSpots} ranks rating-first and sorts
 * nulls last, so whenever <em>anything</em> in the list is rated the first card is the best-rated
 * one and carries its own badge, drawn 40px below — printing the number above it marks one fact
 * twice (§2.7). And where nothing is rated there is no best to state at all: the window card's own
 * header omits its star in exactly that case, so the header loses nothing it could have said.
 *
 * <p>It also removes the one thing here that could contradict the card behind it. That card's
 * {@code best N★} is deliberately NOT re-derived from any filtered set (§5c`:913-918`), so a sheet
 * header repeating it above a list its own rating floor had trimmed would print a star no card in
 * view could account for.
 *
 * @param {object}   props
 * @param {object}   props.card         the window card descriptor, carrying {@code allSpots}
 * @param {string}   props.barTierId    the Map's active drive tier — the comparand for "widened for
 *        browsing", and the tier the sheet inherits
 * @param {string}   props.barFloorId   the lens bar's active rating floor, on the same terms: the
 *        value the sheet opens on and the comparand for "widened for browsing"
 * @param {boolean}  [props.reachLocked] true when reach is inert for this user (LITE)
 * @param {?Map<string, string[]>} [props.typesByName] location name → {@code locationType} array
 * @param {Function} props.onClose      dismisses the sheet
 * @param {Function} [props.onOpenSpot] opens the map centred on a spot
 * @param {'modal'|'sheet'} [props.presentation] {@code 'sheet'} hosts the card in a bottom sheet (the Map's phone list)
 * @param {?Set<number>} [props.warnIds] the places inside the warning the Map has picked out (the warning lens, plan
 *        section 16.6): the list then shows "In this warning" first and "Others" after, each in the usual order
 */
export default function WindowSpotSheet({
  card, barTierId, barFloorId, reachLocked = false, typesByName, onClose, onOpenSpot, escapeEnabled = true,
  presentation = 'modal', warnIds = null,
}) {
  const spots = card.allSpots || [];
  // Inherited from the bar, exactly as the tier below is, and local from there on. Type is the one
  // that starts loose rather than inheriting, because the bar has no type control to inherit from.
  const [ratingFloorId, setRatingFloorId] = useState(barFloorId);
  // The bar's tier — the sheet inherits, which is charge c6's own remedy; a widening is local and dies with the sheet.
  const [tierId, setTierId] = useState(barTierId);
  const [typeId, setTypeId] = useState(ANY_TYPE_ID);

  const ratingOffered = hasRatings(spots);
  const typeOptions = typeOptionsFor(spots, typesByName);
  const limitMinutes = tierById(tierId)?.limitMinutes ?? null;
  // `measured` is the card's own reader-level answer (reach-scoped-card-plan D2): the sheet browses the gate the
  // card ran, so a place with no route is dropped here under a finite tier exactly as it was on the card. The
  // sheet widened to "Any" still lists those places, with no drive shown, which is consistent:
  // under "Any" nothing is dropped.
  const browseArgs = {
    spots, limitMinutes, ratingFloorId, typeId, typesByName, measured: Boolean(card.reachMeasured),
  };
  const visible = browseSpots(browseArgs);

  const chooseRating = (id) => {
    if (!ratingFloorById(id)) return;
    setRatingFloorId(id);
  };

  const widened = isWidened({
    tierId, barTierId, ratingFloorId, barFloorId,
  });
  const note = persistenceNote({
    rating: ratingOffered,
    type: typeOptions.length > 0,
    reach: !reachLocked,
  });

  const label = `All spots — ${[card.kicker, card.when].filter(Boolean).join(' ')}`;
  // Opened from the Map (glance-to-map-plan.md G1): the card in a bottom sheet on a phone, which is that tab's dialog
  // shape, and in the centred Modal on desktop and tablet. The shell registers the Back layer for both presentations,
  // so the sheet takes none of its own.
  const sheetBody = (
      <div className={`wf-sheet-card${presentation === 'sheet' ? ' wf-sheet-card--in-sheet' : ''}`} data-testid={presentation === 'sheet' ? 'window-spot-sheet' : undefined}>
        <SheetHead card={card} label={label} widened={widened} presentation={presentation} onClose={onClose} />

        <SheetFilters
          reach={{ value: tierId, locked: reachLocked, onSelect: setTierId }}
          rating={ratingOffered ? { value: ratingFloorId, onSelect: chooseRating } : null}
          type={typeOptions.length > 0 ? { options: typeOptions, value: typeId, onSelect: setTypeId } : null}
        />

        <SheetSpotList
          visible={visible}
          warnIds={warnIds}
          browseArgs={browseArgs}
          showTypes={typeOptions.length > 0}
          typesByName={typesByName}
          onOpenSpot={onOpenSpot}
        />

        <SheetFoot spots={spots} visible={visible} split={warnIds != null} note={note} />
      </div>
  );
  if (presentation === 'sheet') {
    return (
      <BottomSheet open onClose={onClose} label={label} closeOnEscape={escapeEnabled} reserveCloseStrip>
        {sheetBody}
      </BottomSheet>
    );
  }
  return (
    <Modal
      label={label}
      onClose={onClose}
      bare
      // Nothing here is lost by dismissing: three filters over data already in memory, none of
      // which this dialog persists. (It said the floor was "written the moment it is chosen" — that
      // write moved to the bar with P15c and is no longer made anywhere in this file, which is what
      // the footer's "Reach, rating and type reset each visit" has told the reader all along.)
      // ⚠️ Conditional since M2, and that IS the Escape order. `Modal` installs a document-level
      // Escape listener per instance, so two open dialogs both close on one press. Each layer
      // declines the key while something sits over it, which makes a press take exactly one layer
      // (plan-matrix §6 M2.5). Defaults to true, so a caller that does not stack is unchanged.
      closeOnEscape={escapeEnabled}
      /* ⚠️ ONE predicate, two consequences, and they must never come apart: the layer that
         answers Escape is the layer that is not `inert`. M5 measured the alternative in a browser —
         three `aria-modal` dialogs at once and a Tab out of the top one landing inside the dialog
         underneath — so a stacked layer holds no tab stops and leaves the accessibility tree, while
         the top one keeps both. Derived from `escapeEnabled` rather than taking a second prop
         precisely so a future caller cannot set one and forget the other. See `Modal`'s own note
         for what this is NOT: it is not a focus trap, and Tab still leaves the topmost dialog. */
      stacked={!escapeEnabled}
      data-testid="window-spot-sheet"
    >
      {sheetBody}
    </Modal>
  );
}

WindowSpotSheet.propTypes = {
  /**
   * Whether Escape closes THIS dialog. False while another layer sits over it — the shell owns that
   * ordering, because only it knows what else is open (plan-matrix §6 M2.5).
   */
  escapeEnabled: PropTypes.bool,
  card: PropTypes.shape({
    when: PropTypes.string.isRequired,
    kicker: PropTypes.string,
    time: PropTypes.string,
    allSpots: PropTypes.arrayOf(PropTypes.shape(SPOT_SHAPE)),
    /** The reader-level "a drive is measured" the card's own reach gate ran with (reach-scoped-card-plan D2). */
    reachMeasured: PropTypes.bool,
  }).isRequired,
  barTierId: PropTypes.string.isRequired,
  barFloorId: PropTypes.string.isRequired,
  reachLocked: PropTypes.bool,
  typesByName: PropTypes.instanceOf(Map),
  onClose: PropTypes.func.isRequired,
  onOpenSpot: PropTypes.func,
  /** {@code 'sheet'}: hosted in a bottom sheet (the Map's phone list); the default is the centred dialog. */
  presentation: PropTypes.oneOf(['modal', 'sheet']),
  warnIds: PropTypes.instanceOf(Set),
};
