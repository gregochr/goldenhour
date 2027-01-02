import React, { useRef } from 'react';
import PropTypes from 'prop-types';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { REACH_TIERS, driveSummary } from '../utils/reachLens.js';
import { RATING_FLOORS } from '../utils/ratingLens.js';
import { FURTHER_AHEAD_HEADING_ID } from '../utils/screenSections.js';
import { LENS_RATING_WORDS } from '../utils/verdictWords.js';
import GuideLink, { GuideWhy } from './guide/GuideLink.jsx';
import LensSegment from './LensSegment.jsx';
import WindowFirstLensSheet from './WindowFirstLensSheet.jsx';
import Chevron from './shared/Chevron.jsx';

/**
 * A verdict string with each {@code " · "} separator hidden from assistive tech, so it is not read as "middle dot".
 */
function MarkedText({ text }) {
  // The parts of one sentence, never reordered, so their place is their identity.
  return text.split(' · ').map((part, index) => (
    <React.Fragment key={index}>
      {index > 0 && <span aria-hidden="true"> · </span>}
      {part}
    </React.Fragment>
  ));
}

MarkedText.propTypes = { text: PropTypes.string.isRequired };

/**
 * The verdict's one action — a button inside the readout, outside the ellipsising span on desktop
 * so it can never be clipped.
 */
function VerdictAction({ action, onAction }) {
  return (
    <button
      type="button"
      data-testid="window-first-lens-verdict-act"
      data-loosen={action.kind}
      className="wf-clash-act wf-lens-verdict-act"
      onClick={() => onAction?.(action)}
    >
      {action.label}
      <span aria-hidden="true">&nbsp;›</span>
    </button>
  );
}

VerdictAction.propTypes = {
  action: PropTypes.shape({
    kind: PropTypes.string.isRequired,
    id: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
  }).isRequired,
  onAction: PropTypes.func,
};

/** The fields of {@code useReachLens} the bar and its parts read. */
const LENS_SHAPE = PropTypes.shape({
  tierId: PropTypes.string.isRequired,
  defaultTier: PropTypes.shape({ label: PropTypes.string }).isRequired,
  overridden: PropTypes.bool.isRequired,
  locked: PropTypes.bool.isRequired,
  selectTier: PropTypes.func.isRequired,
  resetToDefault: PropTypes.func.isRequired,
});

const RATING_LENS_SHAPE = PropTypes.shape({
  floor: PropTypes.shape({ id: PropTypes.string, label: PropTypes.string }),
  floorId: PropTypes.string.isRequired,
  selectFloor: PropTypes.func.isRequired,
});

const VERDICT_SHAPE = PropTypes.shape({
  lead: PropTypes.string.isRequired,
  text: PropTypes.string.isRequired,
  action: PropTypes.shape({
    kind: PropTypes.string.isRequired,
    id: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
  }),
  announce: PropTypes.string.isRequired,
});

/**
 * Where focus goes when the filter sheet or its guide closes. The lens button; past This week the bar is inert, so
 * Further ahead's heading; and after a rotation to a wide layout (the button is gone) the pressed control in the bar.
 *
 * @param {?HTMLElement} button the lens button, or null once it has unmounted
 * @returns {?HTMLElement}
 */
function sheetReturnTarget(button) {
  const bar = document.querySelector('[data-testid="window-first-lens"]');
  if (bar?.closest('[inert]')) return document.getElementById(FURTHER_AHEAD_HEADING_ID);
  return button ?? bar?.querySelector('[aria-pressed="true"]:not(:disabled)') ?? null;
}

/** The bar's classes. A class for the stuck treatment, not a {@code data-} attribute: see the {@code .wf-lens} block. */
const lensClass = (stuck, hidden) => `wf-lens${stuck ? ' wf-lens-stuck' : ''}${hidden ? ' wf-lens-away' : ''}`;

/** The desktop and tablet controls, with the override's marks and the Lite upsell between them. */
function WideControls({ lens, ratingLens, originBase }) {
  const {
    tierId, defaultTier, overridden, locked, selectTier, resetToDefault,
  } = lens;
  return (
    <>
      <LensSegment
        id="window-first-lens-tiers"
        groupTestId="window-first-lens-controls"
        // The caption names the base. (The phone's button says it in its accessible name, its sheet in the caption.)
        label={originBase ? `Drive from ${originBase}` : 'Drive from home'}
        options={REACH_TIERS}
        value={tierId}
        // A real `disabled` as well as the wrapper's `pointer-events: none`, because pointer-events
        // does not stop a keyboard.
        disabled={locked}
        onSelect={selectTier}
        // The lock dims the segment only: opacity composites its whole subtree, so on the group it would also dim the
        // caption ("Drive from home"), which is text a Lite reader must still be able to read.
        segClassName={locked ? 'wf-lens-locked' : ''}
        className="wf-lens-controls"
      />

      {overridden && (
        <span data-testid="window-first-lens-temporary" className="wf-lens-stick">today only</span>
      )}
      {locked && <span data-testid="window-first-lens-upsell" className="wf-lens-pro">Pro</span>}
      {locked && <GuideWhy section="lens" />}
      {overridden && (
        <button
          type="button"
          data-testid="window-first-lens-reset"
          className="wf-lens-reset"
          onClick={resetToDefault}
        >
          {`Back to ${defaultTier.label}`}
        </button>
      )}

      {/* Decorative. */}
      <span className="wf-lens-rule" aria-hidden="true" />

      <LensSegment
        id="window-first-lens-floors"
        groupTestId="window-first-lens-rating"
        segClassName="wf-seg-rating"
        label="Rated"
        options={RATING_FLOORS}
        value={ratingLens.floorId}
        onSelect={ratingLens.selectFloor}
        className="wf-lens-rating"
      />
    </>
  );
}

WideControls.propTypes = {
  lens: LENS_SHAPE.isRequired,
  ratingLens: RATING_LENS_SHAPE.isRequired,
  originBase: PropTypes.string,
};

/**
 * The phone's one button (screen-spec.md C5): the two values in words, "today only" while overridden, a Lite reader's Pro
 * pill, and the sheet behind it. The visible words lead its accessible name; away, the origin follows.
 */
function FiltersButton({
  buttonRef, lens, ratingLens, originBase, open, onOpen,
}) {
  const tier = REACH_TIERS.find((candidate) => candidate.id === lens.tierId) ?? lens.defaultTier;
  return (
    <button
      ref={buttonRef}
      type="button"
      className="wf-lens-filters"
      data-testid="window-first-lens-filters"
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={onOpen}
    >
      <span className="wf-lens-filters-t">
        {driveSummary(tier)}
        <span aria-hidden="true"> ·</span>
        <span className="sr-only">,</span>
        {' '}
        {LENS_RATING_WORDS[ratingLens.floorId] ?? LENS_RATING_WORDS.any}
        {lens.overridden && (
          <span data-testid="window-first-lens-temporary">
            <span aria-hidden="true"> ·</span>
            <span className="sr-only">,</span>
            {' '}
            today only
          </span>
        )}
      </span>
      {lens.locked && (
        <>
          {' '}
          <span className="wf-lens-pro" data-testid="window-first-lens-upsell">Pro</span>
        </>
      )}
      {originBase && <span className="sr-only">{`, Drive from ${originBase}`}</span>}
      <Chevron open={open} />
    </button>
  );
}

FiltersButton.propTypes = {
  buttonRef: PropTypes.shape({ current: PropTypes.instanceOf(Element) }).isRequired,
  lens: LENS_SHAPE.isRequired,
  ratingLens: RATING_LENS_SHAPE.isRequired,
  originBase: PropTypes.string,
  open: PropTypes.bool.isRequired,
  onOpen: PropTypes.func.isRequired,
};

/**
 * The readout box around the plan-level verdict. One element at both widths, so focus on it survives a resize; only
 * its classes and contents differ.
 */
function VerdictReadout({ verdict, isMobile, onAction }) {
  return (
    <span
      data-testid="window-first-lens-readout"
      data-variant="verdict"
      className={isMobile ? 'wf-lens-count wf-lens-count--verdict' : 'wf-lens-res wf-lens-res--verdict'}
      // Focusable (never a tab stop) so the shell has somewhere to put focus when a verdict action
      // leaves no card or verdict button to land on.
      tabIndex={-1}
    >
      {isMobile ? (
        <>
          <b>{verdict.lead}</b>
          {' '}
          <MarkedText text={verdict.text} />
          {verdict.action && (
            <>
              <span aria-hidden="true"> · </span>
              <VerdictAction action={verdict.action} onAction={onAction} />
            </>
          )}
        </>
      ) : (
        <>
          {/* Wrapped, because `.wf-lens-res` is the flex BOX that right-aligns and this span is what
              ellipsises — see the stylesheet for why those cannot be one element. The verdict's
              button is a SIBLING of the span for the same reason: inside it, it would be clipped. */}
          <span title={`${verdict.lead} ${verdict.text}`}>
            <b>{verdict.lead}</b>
            {' '}
            <MarkedText text={verdict.text} />
          </span>
          {verdict.action && <VerdictAction action={verdict.action} onAction={onAction} />}
        </>
      )}
    </span>
  );
}

VerdictReadout.propTypes = {
  verdict: VERDICT_SHAPE.isRequired,
  isMobile: PropTypes.bool.isRequired,
  onAction: PropTypes.func,
};

/**
 * The global lens bar — two controls (drive reach and rating floor) and the verdict readout, applied to every window on
 * the page.
 *
 * <h2>It is sticky, and it is never suppressed</h2>
 *
 * <p>Plan §2.5: "Do not suppress the lens bar — that makes a {@code position: sticky} element appear
 * per-user." A user with no home postcode gets the bar, the tiers and the readout; the gate simply
 * finds no drive time to act on and passes everything, which is the visible no-op rule 1 asks for
 * rather than a silently emptied page. The prompt to fix that is the masthead's button into settings
 * ({@code MastheadToday}).
 *
 * <h2>The drive caption names its origin, never a time</h2>
 *
 * <p>It read {@code HOW FAR TONIGHT} until 2026-09-05, which is a claim this control does not
 * honour. The gate runs over <em>every</em> window the shell draws — up to eight of them
 * ({@code PlanRenderLimits.MAX_VISIBLE_EVENTS}), so sunrise and sunset across up to four whole days —
 * and the readout on this same row used to say so out loud, in an "N spots across M windows" clause.
 * Tomorrow's sunrise card is gated by these chips exactly as tonight's sunset is.
 *
 * <p><b>The setting's lifetime is not the gate's scope.</b> Only a chosen tier is day-bound, and for an unlocked
 * reader the amber {@code today only} pill says so. A LITE reader is pinned to "Any" and has nothing to expire.
 * Plan §6's sweep polices the scope one element over — "no count describes a set that was never filtered".
 *
 * <p><b>The away caption never made the claim</b> ({@code Drive from Keswick}), so one control was
 * carrying two captions that disagreed about what it did, and the time claim vanished the moment a
 * reader picked an origin — without the gate changing at all. Naming the origin at both ends makes
 * them one sentence shape, and {@code WindowSpotSheet}'s inherited reach control was recaptioned
 * {@code Drive} in the same commit for the same reason: it seeds from this bar's tier and gates the
 * same axis through the same {@code gateSpotsByReach}, so leaving it on {@code How far} would have
 * made it the only reach control on the tab still speaking the retired vocabulary. That is
 * {@code Adversarial Review.html} charge c6 ("Reach is stated in three places") <em>extended</em>,
 * not applied: c6 ruled on where the reach <em>value</em> lives, and its "one source" remedy reads
 * as one source only while the two ends sound like one control. Its own clause about the drilldown
 * saying "widened for browsing" is unaffected — that sentence lives in the sheet's header, not in
 * this caption.
 *
 * <p><b>⚠️ The home arm is a literal where the away arm is data-driven, and that asymmetry is
 * deliberate — do not "fix" it with a third arm keyed on {@code reachMeasured}.</b> The away branch
 * renders only when an origin exists, so a reader with no saved postcode gets {@code DRIVE FROM
 * HOME} one row under the masthead's own {@code Set a postcode to see sunrise and sunset} nudge —
 * a from-point named by the caption while the page above asks them to create it. That looks like
 * the honesty rule CLAUDE.md states for reach, and is not it: that rule governs saying <em>"within
 * reach"</em>, a claim that a gate ran and produced a count, which the count line no longer makes at all
 * (screen-spec.md D7). A caption naming the origin a
 * measurement would be taken from asserts no result and no filtering — {@code Rated} makes no claim
 * that anything is rated either. The two rows agree rather than argue: both point at the same
 * missing input, where {@code HOW FAR TONIGHT} named something the reader already had and gave no
 * hint that a postcode was the piece in the way. Shortening to a bare {@code Drive} in that state
 * would take the hint back out and leave the chips inert with nothing on the bar explaining why —
 * which is, to be exact about it, what the phone already does at every width below 640px, postcode
 * or not. That is the room argument below winning over this one where the two collide, and it is
 * survivable because the masthead's nudge renders at both widths; it is not a reason to give up the
 * hint on the width that has room for it.
 *
 * <p>The swap costs no width: {@code .wf-lens-k} is set in Figtree and both captions are fifteen
 * characters, so the phone reasoning in the next section holds closely — and the phone caption itself is unchanged. Measured in the
 * browser against the real stylesheet on 2026-09-05: both render at 105.313px, and the bar's height
 * (53.5px) and overflow are unchanged at 1440px and in the 640–781px band the CSS comment flags.
 *
 * <h2>One button on a phone</h2>
 *
 * <p>A phone draws the two values in one 44px button, "Any drive · Maybe and up", and the guide's {@code ?}. The button
 * opens {@code WindowFirstLensSheet}, which holds the same segmented groups, "today only" and "Back to"; a Lite reader's
 * button carries the {@code Pro} pill and the sheet's drive group is the worded upsell. Desktop and tablet keep the
 * segmented controls. The sheet's open state belongs to the shell, which clears it in {@code closeShellLayers}; the
 * sheet is a sibling of the bar so its events never reach the bar's focus handlers.
 *
 * <p>The caption text switches in JS rather than by rendering both and hiding one, because {@code aria-labelledby} resolves
 * through {@code display: none}. {@code useIsMobile} is the app's own phone boundary.
 *
 * <h2>The readout is the verdict only</h2>
 *
 * <p>The pressed chips already say what both controls are set to, and the count line ({@code 6 spots · 4 windows}) that
 * once sat beside them is deleted (screen-spec.md section 4, amended 2026-12-02, strip-back-plan.md SB2): per window the
 * map's counts footer says {@code N of M shown}. With no verdict the readout renders nothing; on a phone the {@code ?}
 * ends the row.
 *
 * <h2>The override is marked twice, and both marks are cheap</h2>
 *
 * <p>An amber "today only" pill states the policy — the choice is discarded at the day roll — and a
 * reset button named for the default it returns to makes it one click to undo. Both key on the same
 * {@code overridden} flag the hook derives, so they cannot disagree, and both are absent while the
 * bar sits on its default. That is deliberately not the "marking the same fact twice" §2.7 warns
 * about: the pill is a statement and the button is an action, and a statement with no route back is
 * the shape this project has already had to fix once ("the setting appeared to do nothing"). On a phone the words are on
 * the button and both marks are in the sheet.
 *
 * <p>Both belong to <em>reach</em> and neither has a rating twin, because nothing about the floor
 * expires: the rating filter's {@code Any} chip is its own reset and is on screen whenever the floor is.
 *
 * <h2>Role gating stops at reach</h2>
 *
 * <p>Plan §7 makes the reach bar a PRO control taking CLAUDE.md's LITE treatment. The rating floor
 * is <b>not</b> gated — it needs no per-user data and withholds nothing a role could not already
 * see, which is the same call {@code WindowSpotSheet} made for it at P11 and is what CLAUDE.md's
 * "breadcrumbs not paywalls" asks for. So a LITE reader gets greyed drive chips beside a live rating control (on a
 * phone, a button carrying the Pro pill whose sheet keeps the rating group live), which is the honest picture of what
 * they have.
 *
 * @param {object}   props
 * @param {object}   props.lens         the value from {@code useReachLens}
 * @param {object}   props.ratingLens   the value from {@code useRatingLens}
 * @param {?object}  [props.verdict] the plan-level conflict line from {@code buildPlanConflict}
 *        ({@code {lead, text, action, announce}}). Set, the readout is the verdict (amber lead, the
 *        sentence, one action); null draws no readout at all. It was a card
 *        above the matrix until lens-verdict-line-plan.md moved it here.
 * @param {?string}  [props.originBase] the away origin's base town. Present, the drive caption
 *        names it — the design's {@code DRIVE FROM KESWICK} — because every figure the control
 *        gates is measured from there, and a caption still naming home would be the one thing this
 *        bar must not say. Null is home, and the caption names it.
 */
export default function WindowFirstLensBar({
  lens, ratingLens,
  originBase = null, stuck = false, hidden = false, attachLens, focusProps, verdict = null,
  onVerdictAction, sheetOpen = false, onSheetOpenChange,
}) {
  const isMobile = useIsMobile();
  const filtersRef = useRef(null);

  return (
    <>
      <div
        ref={attachLens}
        data-testid="window-first-lens"
        className={lensClass(stuck, hidden)}
        // Past This week the lens is not drawn but keeps its sticky slot (`visibility`, never `display`), and `inert` takes it
        // out of the tab order and the accessibility tree (lens-this-week-only-plan.md).
        inert={hidden || undefined}
        {...focusProps}
      >
        {isMobile ? (
          <>
            <FiltersButton
              buttonRef={filtersRef}
              lens={lens}
              ratingLens={ratingLens}
              originBase={originBase}
              open={sheetOpen}
              onOpen={() => onSheetOpenChange?.(true)}
            />
            <GuideLink section="lens" size="large" label="How the drive and rating bar works" />
          </>
        ) : (
          // The greying is on the tier chips alone (`.wf-lens-locked`) and the upsell is outside it: WCAG 1.4.3 exempts
          // an inactive control, but the "Pro" pill is the call to action and at that opacity it failed the floor.
          <WideControls lens={lens} ratingLens={ratingLens} originBase={originBase} />
        )}

        {/* The readout is the plan-level verdict and nothing else: with none, no element is drawn. */}
        {verdict && <VerdictReadout verdict={verdict} isMobile={isMobile} onAction={onVerdictAction} />}
        {!isMobile && <GuideLink className="wf-lens-q" section="lens" label="How the drive and rating bar works" />}
      </div>
      {/* A sibling of the bar, never inside it (see the sheet's own doc). */}
      {isMobile && (
        <WindowFirstLensSheet
          open={sheetOpen}
          onClose={() => onSheetOpenChange?.(false)}
          lens={lens}
          ratingLens={ratingLens}
          originBase={originBase}
          returnFocus={() => sheetReturnTarget(filtersRef.current)}
        />
      )}
      {/* ⚠️ Always mounted, and a sibling of the bar, OUTSIDE its `inert` subtree: a `role` added to a node that mounts with
          its content is not announced, and the verdict appears in response to a chip press right
          above it. Outside the `isMobile` branch so a resize does not remount it, and never inside
          the lens (the commit that clears `inert` would then also write the text, and the region would enter the tree already
          holding it: the failure this comment warns about) and never inside `.wf-lens-res`, whose `> span` rule would clip it. The visible line is not a live region —
          the count changes on every chip press and would be noise. */}
      <span
        role="status"
        aria-live="polite"
        data-testid="window-first-lens-verdict-status"
        className="sr-only"
      >
        {verdict?.announce ?? ''}
      </span>
    </>
  );
}

WindowFirstLensBar.propTypes = {
  lens: LENS_SHAPE.isRequired,
  ratingLens: RATING_LENS_SHAPE.isRequired,
  /** The away origin's base town, or null at home. */
  originBase: PropTypes.string,
  /** Whether the bar has left its resting place — the shell's sentinel answers it (M3). */
  stuck: PropTypes.bool,
  /**
   * Whether the lens is past its welcome: This week is behind the reader, so the controls (which gate nothing below it) are
   * not drawn (`visibility: hidden` and `inert`; the sticky slot stays). The shell owns the state (`useLensPastWeek`).
   */
  hidden: PropTypes.bool,
  /** The callback ref the shell's `useLensPastWeek` measures the lens through. */
  attachLens: PropTypes.func,
  /** The focus handlers that hold the lens drawn under KEYBOARD focus (`useLensPastWeek`). */
  focusProps: PropTypes.shape({ onFocus: PropTypes.func, onBlur: PropTypes.func }),
  /** The plan-level verdict line, or null. See the component's own note. */
  verdict: VERDICT_SHAPE,
  /** Applies a verdict action; the shell moves the lens and focus. */
  onVerdictAction: PropTypes.func,
  /** Whether the phone's filter sheet is up (the shell's state, cleared by {@code closeShellLayers}). */
  sheetOpen: PropTypes.bool,
  /** Sets it. */
  onSheetOpenChange: PropTypes.func,
};
