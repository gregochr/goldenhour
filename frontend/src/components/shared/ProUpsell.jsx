import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { limitAsWord } from '../../utils/subRegionCopy.js';
import { countWord } from '../../utils/pickGeography.js';
import { GuideWhy } from '../guide/GuideLink.jsx';

/**
 * The scores upsell's words (docs/engineering/pro-features-gate-plan.md §4). Placeholder copy until the
 * owner signs it off, as Ask's was. There is no upgrade button, no link and no "upgrade" text anywhere
 * (the App Store forbids pointing at a web purchase, and `/upgrade` is not a route).
 */
export const SCORES_UPSELL_LABEL = 'The sky and the why';
export const SCORES_UPSELL_HEADING = 'Red Sky and Golden Hour';
export const SCORES_UPSELL_BODY = 'See how promising the colour and light look at each location, with an explanation of why. '
  + 'You can also see how the forecast has changed and compare a few places before heading out.';

export const HIGHLIGHTS_UPSELL_LABEL = 'Highlights';
export const HIGHLIGHTS_UPSELL_HEADING = 'Highlights';
export const HIGHLIGHTS_UPSELL_BODY = 'See what a place is known for, and when something special is in season there, '
  + 'such as bluebells or autumn colour.';

export const BEST_BETS_UPSELL_LABEL = 'Best bets';
export const BEST_BETS_UPSELL_HEADING = 'Best bets';
export const BEST_BETS_UPSELL_BODY = "See the forecast's two best windows, and where to go for each.";

/**
 * The Coming up locked row's words (coming-up-tide-light-locked-row-plan.md Q2). The sentence is neutral on
 * purpose: the server also withholds the miss rows, so a withheld run may have no aligned morning or evening.
 */
export const TIDE_LIGHT_LOCKED_LABEL = 'High water at sunrise and sunset';
export const TIDE_LIGHT_LOCKED_BODY = 'Pro shows where high water falls against sunrise and sunset on this run.';

export const AURORA_UPSELL_HEADING = 'Aurora forecasts';
export const AURORA_UPSELL_BODY = 'See where the aurora should show, rated at each dark-sky location, with how far south it should reach.';

/**
 * The sub-regions doors' words (sub-regions-plan §11 S5a-3, handoff task 7). Every number is served data, never a
 * literal: the places and sub-regions come from the roster, "your n sub-regions" from the picks the server applies
 * (never the limit), and the example places from the sub-region options. Singular at one, always.
 */
export const SUBREGIONS_ALL_LABEL = 'Every sub-region';
export const SUBREGIONS_ALL_HEADING = 'Ratings in every sub-region';

/**
 * The "Every sub-region" body.
 *
 * @param {{total: number, subRegionCount: number, allowed: number, picked: number}} facts the roster's places and
 *        sub-regions, the places the picks cover, and the sub-regions the server applies
 * @returns {string}
 */
export function subregionsAllBody({
  total, subRegionCount, allowed, picked,
}) {
  const across = subRegionCount > 0
    ? `Pro rates all ${countWord(total, 'place', 'places')} across the ${countWord(subRegionCount, 'sub-region', 'sub-regions')}. `
    : `Pro rates all ${countWord(total, 'place', 'places')}. `;
  const yours = picked > 0
    ? `You see ratings for ${countWord(allowed, 'place', 'places')} in your ${limitAsWord(picked)} ${picked === 1 ? 'sub-region' : 'sub-regions'}.`
    : '';
  return `${across}${yours}`.trim();
}

/**
 * Coming up's two sub-regions doors (sub-regions-plan §11 S5b-2, item 12). The count is the roster's coastal or
 * dark-sky places by the Map's own predicates; singular at one, always.
 */
export const SUBREGIONS_COAST_LABEL = 'Coastal spots everywhere';
export const SUBREGIONS_COAST_HEADING = 'Coastal spots everywhere';

/**
 * @param {number} n the roster's coastal places
 * @returns {string}
 */
export function subregionsCoastBody(n) {
  return n === 1
    ? 'Pro rates the coastal spot on every morning and evening of the run.'
    : `Pro rates all ${n} coastal spots, Berwick to Bridlington, on every morning and evening of the run.`;
}

export const SUBREGIONS_DARKSKY_LABEL = 'Dark-sky spots everywhere';
export const SUBREGIONS_DARKSKY_HEADING = 'Dark-sky spots everywhere';

/**
 * @param {number} n the roster's dark-sky places
 * @returns {string}
 */
export function subregionsDarkskyBody(n) {
  return n === 1
    ? 'Pro rates the dark-sky spot on every night of the run.'
    : `Pro rates all ${n} dark-sky spots, in every sub-region, on every night of the run.`;
}

/** A region's name inside a sentence: a leading "The" goes lower case, a bare name stands bare. */
export function regionInSentence(name) {
  const text = String(name ?? '');
  return /^the\s/i.test(text) ? `the ${text.slice(4)}` : text;
}

/** A name's possessive: a name ending in "s" takes a bare apostrophe ("the Dales'"), any other "'s". */
export function possessive(name) {
  return /s$/i.test(name) ? `${name}'` : `${name}'s`;
}

/** The region door's trigger label, and its heading. */
export function subregionsRegionLabel(regionName) {
  return `Ratings across ${regionInSentence(regionName)}`;
}

/**
 * The region door's body: the places in the region and its sub-regions, with up to two example places.
 *
 * @param {{regionName: string, places: number, subRegionCount: number, examples: string[]}} facts
 * @returns {string}
 */
export function subregionsRegionBody({
  regionName, places, subRegionCount, examples = [],
}) {
  const named = examples.filter(Boolean).slice(0, 2);
  let among = '';
  if (named.length === 2) among = `, ${named[0]} and ${named[1]} among them`;
  else if (named.length === 1) among = `, ${named[0]} among them`;
  const region = regionInSentence(regionName);
  const subs = subRegionCount > 0
    ? ` in ${possessive(region)} ${limitAsWord(subRegionCount)} ${subRegionCount === 1 ? 'sub-region' : 'sub-regions'}`
    : ` in ${region}`;
  return `Pro rates all ${countWord(places, 'place', 'places')}${subs}${among}, for every sunrise and sunset.`;
}

/** The place door's trigger label, and its heading. */
export function subregionsPlaceLabel(place) {
  return `Ratings at ${place}`;
}

/** The place door's body. */
export function subregionsPlaceBody(place) {
  return `Pro gives every place in every sub-region its rating for each window, ${place} included.`;
}

/**
 * The aurora door's trigger label for a night row's label (docs/engineering/aurora-pro-door-plan.md §2.2):
 * {@code Tonight} becomes {@code Aurora tonight}, {@code Tomorrow night} becomes {@code Aurora tomorrow
 * night}, and {@code Tuesday night} becomes {@code Aurora Tuesday night} (a weekday keeps its capital).
 * The accessible name is this label, so the casing matters even though CSS uppercases the trigger.
 */
export function auroraUpsellLabel(nightLabel) {
  if (nightLabel === 'Tonight') return 'Aurora tonight';
  if (nightLabel === 'Tomorrow night') return 'Aurora tomorrow night';
  return `Aurora ${nightLabel}`;
}

/**
 * The generic upsell's content: the house pill, a heading and a body. No preview sketch: the two
 * existing sketches (tide, Ask) are feature drawings and a generic one would say nothing.
 * {@code headingRef} lets a popover move focus to the heading.
 */
export function ProUpsellContent({
  heading, body, headingId, headingRef = undefined, bodyId = undefined, testIdPrefix,
}) {
  return (
    <>
      <span className="wf-lens-pro" data-testid={`${testIdPrefix}-pill`}>Pro</span>
      <h3
        id={headingId}
        ref={headingRef}
        tabIndex={-1}
        className="wf-pro-upsell-heading"
        data-testid={`${testIdPrefix}-heading`}
      >
        {heading}
      </h3>
      <p id={bodyId} className="wf-pro-upsell-body" data-testid={`${testIdPrefix}-body`}>{body}</p>
    </>
  );
}

ProUpsellContent.propTypes = {
  heading: PropTypes.string.isRequired,
  body: PropTypes.string.isRequired,
  headingId: PropTypes.string.isRequired,
  headingRef: PropTypes.oneOfType([PropTypes.func, PropTypes.shape({ current: PropTypes.any })]),
  bodyId: PropTypes.string,
  testIdPrefix: PropTypes.string.isRequired,
};

/** Where focus goes if the door unmounts while focus is inside it: the host's nearest focusable ancestor. */
const FOCUSABLE_ANCESTOR = '[tabindex], a[href], button, input, select, textarea';

/**
 * The door's two effects while it is open: focus goes to the heading (and the popover is brought into view), and a
 * pointer press or a focus anywhere outside the door closes it.
 *
 * @param {object} options
 * @param {boolean} options.open - whether the popover is open
 * @param {Function} options.setOpen - the door's open setter
 * @param {{current: ?Element}} options.rootRef - the door's wrapper
 * @param {{current: ?Element}} options.headingRef - the popover's heading
 * @param {{current: ?Element}} options.popRef - the popover
 */
function useUpsellDismiss({
  open, setOpen, rootRef, headingRef, popRef,
}) {
  useEffect(() => {
    if (!open) return;
    headingRef.current?.focus({ preventScroll: true });
    // On a short viewport the popover can open below the fold; jsdom has no scrollIntoView.
    popRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open, headingRef, popRef]);

  useEffect(() => {
    if (!open) return undefined;
    const inside = (node) => !!rootRef.current?.contains(node);
    const onPointerDown = (e) => { if (!inside(e.target)) setOpen(false); };
    const onFocusIn = (e) => { if (!inside(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [open, setOpen, rootRef]);
}

/**
 * Unmount while open (the host re-rendered the door away): if focus is inside, hand it to the host's nearest
 * focusable ancestor before the nodes go, so it does not fall to <body>. A layout cleanup runs while the nodes
 * are still attached.
 *
 * <p>A host may name where focus goes instead ({@code unmountFocusRef}). Read through a ref so the cleanup sees the
 * latest value.
 *
 * @param {{current: ?Element}} rootRef - the door's wrapper
 * @param {?{current: ?Element}} unmountFocusRef - where focus goes instead
 */
function useUnmountHandoff(rootRef, unmountFocusRef) {
  const handoffRef = useRef(unmountFocusRef);
  useEffect(() => { handoffRef.current = unmountFocusRef; });
  useLayoutEffect(() => () => {
    const root = rootRef.current;
    if (!root?.contains(document.activeElement)) return;
    const target = handoffRef.current;
    (target?.current ?? root.parentElement?.closest(FOCUSABLE_ANCESTOR))?.focus({ preventScroll: true });
  }, [rootRef]);
}

/**
 * The open popover: the dialog, its content, the optional note and guide door, and "Not now".
 *
 * @param {object} props
 * @param {{pop: string, heading: string, body: string, note: string}} props.ids - element ids
 * @param {object} props.popRef - the dialog's ref
 * @param {object} props.headingRef - the heading's ref
 * @param {object} props.triggerRef - the trigger, where the guide returns focus
 * @param {string} props.heading - see the door's own prop
 * @param {string} props.body - see the door's own prop
 * @param {?string} props.note - see the door's own prop
 * @param {?object} props.guide - see the door's own prop
 * @param {string} props.testIdPrefix - see the door's own prop
 * @param {Function} props.onDismiss - "Not now"
 * @param {boolean} props.mapObstacle - see the door's {@code popoverIsMapObstacle}
 */
function UpsellPopover({
  ids, popRef, headingRef, triggerRef, heading, body, note, guide, testIdPrefix, onDismiss, mapObstacle,
}) {
  return (
    <div
      id={ids.pop}
      ref={popRef}
      tabIndex={-1}
      role="dialog"
      aria-labelledby={ids.heading}
      aria-describedby={note ? `${ids.body} ${ids.note}` : ids.body}
      className="wf-pro-upsell"
      data-testid={`${testIdPrefix}-popover`}
      data-map-obstacle={mapObstacle ? 'box' : undefined}
    >
      <ProUpsellContent
        heading={heading}
        body={body}
        headingId={ids.heading}
        headingRef={headingRef}
        bodyId={ids.body}
        testIdPrefix={testIdPrefix}
      />
      {note && (
        <p id={ids.note} className="wf-pro-upsell-body" data-testid={`${testIdPrefix}-note`}>{note}</p>
      )}
      {/* The popover closes on focus-out, so by the time the guide closes this link is gone: the guide
          returns focus to the trigger, which outlives it. */}
      {guide && (
        <GuideWhy
          section={guide.section}
          page={guide.page}
          returnFocus={() => triggerRef.current}
          testId={`${testIdPrefix}-guide`}
        />
      )}
      <button
        type="button"
        className="wf-pro-upsell-dismiss"
        data-testid={`${testIdPrefix}-dismiss`}
        onClick={onDismiss}
      >
        Not now
      </button>
    </div>
  );
}

UpsellPopover.propTypes = {
  ids: PropTypes.shape({
    pop: PropTypes.string.isRequired,
    heading: PropTypes.string.isRequired,
    body: PropTypes.string.isRequired,
    note: PropTypes.string.isRequired,
  }).isRequired,
  popRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  headingRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  triggerRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  heading: PropTypes.string.isRequired,
  body: PropTypes.string.isRequired,
  note: PropTypes.string,
  guide: PropTypes.shape({ section: PropTypes.string, page: PropTypes.string }),
  testIdPrefix: PropTypes.string.isRequired,
  onDismiss: PropTypes.func.isRequired,
  mapObstacle: PropTypes.bool.isRequired,
};

/**
 * A self-contained Pro upsell door: a trigger button (the label, with the {@code wf-lens-pro} pill INSIDE
 * it) and a non-modal popover, with the whole lifecycle owned here so a host only renders
 * {@code <ProUpsellDoor .../>} (plan §4):
 * <ol>
 *   <li>open state, {@code aria-expanded}, {@code aria-controls};</li>
 *   <li>an inline, absolutely positioned {@code role="dialog"} (no {@code aria-modal}) named by its heading
 *       and described by its body, the heading focused on open, and a "Not now" button;</li>
 *   <li>Escape on the popover or the trigger closes it, returns focus to the trigger and STOPS the key
 *       (propagation and default) so it never reaches a host {@code Modal}'s document listener;</li>
 *   <li>an outside {@code pointerdown} (capture) closes it (Safari gives a null {@code relatedTarget}, so
 *       blur alone is not enough);</li>
 *   <li>a {@code focusin} anywhere outside the door closes it, leaving focus where the reader put it;</li>
 *   <li>unmounting while open closes it and does not strand focus on {@code <body>}.</li>
 * </ol>
 *
 * <p>⚠️ No foreign-modal stand-down predicate. Such a predicate counts any dialog, including the sheet this
 * door lives in, so one Escape would close the whole sheet. The door is only ever the topmost layer while it
 * is open, so it handles its own keys unconditionally. It is not a {@code Modal} and adds no dialog to the
 * two-dialog count.
 */
export default function ProUpsellDoor({
  label, heading, body, testIdPrefix, className = '', unmountFocusRef = null,
  note = null, guide = null, popoverIsMapObstacle = false,
}) {
  const [open, setOpen] = useState(false);
  const uid = useId();
  const ids = {
    pop: `${uid}-pop`, heading: `${uid}-heading`, body: `${uid}-body`, note: `${uid}-note`,
  };
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const headingRef = useRef(null);

  const popRef = useRef(null);

  useUpsellDismiss({
    open, setOpen, rootRef, headingRef, popRef,
  });
  useUnmountHandoff(rootRef, unmountFocusRef);

  function close(returnFocus) {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus({ preventScroll: true });
  }

  function onKeyDown(e) {
    if (e.key !== 'Escape' || !open) return;
    e.stopPropagation();
    e.preventDefault();
    close(true);
  }

  return (
    // The wrapper owns Escape for both its children (trigger and popover); it is not itself interactive.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      ref={rootRef}
      className={`wf-pro-upsell-door ${className}`.trim()}
      data-testid={`${testIdPrefix}-door`}
      onKeyDown={onKeyDown}
    >
      <button
        ref={triggerRef}
        type="button"
        className="wf-pro-upsell-trigger"
        data-testid={`${testIdPrefix}-trigger`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={ids.pop}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="wf-pro-upsell-trigger-label">{label}</span>
        {' '}
        <span className="wf-lens-pro">Pro</span>
      </button>
      {open && (
        <UpsellPopover
          ids={ids}
          popRef={popRef}
          headingRef={headingRef}
          triggerRef={triggerRef}
          heading={heading}
          body={body}
          note={note}
          guide={guide}
          testIdPrefix={testIdPrefix}
          onDismiss={() => close(true)}
          mapObstacle={popoverIsMapObstacle}
        />
      )}
    </div>
  );
}

ProUpsellDoor.propTypes = {
  label: PropTypes.string.isRequired,
  heading: PropTypes.string.isRequired,
  body: PropTypes.string.isRequired,
  testIdPrefix: PropTypes.string.isRequired,
  className: PropTypes.string,
  /** Where focus goes if the door unmounts while focused, instead of the nearest focusable ancestor. */
  unmountFocusRef: PropTypes.shape({ current: PropTypes.any }),
  /** Leave focus to fall to {@code <body>} on such an unmount, for a host whose own rescue acts on that. */
  /** One extra line under the body, described with it (`aria-describedby` names both). */
  note: PropTypes.string,
  /**
   * A guide door at the end of the popover body: {@code { section }} (a GUIDE_SECTIONS key) or {@code { page }}.
   * Pass it only where the door is the lock, which is the only place this component is rendered.
   */
  guide: PropTypes.shape({ section: PropTypes.string, page: PropTypes.string }),
  /** The open popover hides map labels (it stands over the map): it declares itself to the label placer. */
  popoverIsMapObstacle: PropTypes.bool,
};
