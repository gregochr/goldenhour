import React from 'react';
import PropTypes from 'prop-types';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { REACH_TIERS } from '../utils/reachLens.js';
import { LENS_RATING_FLOORS } from '../utils/ratingLens.js';
import GuideLink, { GuideWhy } from './guide/GuideLink.jsx';
import LensDisclosure from './WindowFirstLensDisclosure.jsx';

/** The default for a bar mounted without a shell: nothing to tell. */
const NO_POPOVER_CHANGE = () => {};

/**
 * One segmented control — a caption and its chips, wrapped together so a wrap can never orphan one
 * from the other.
 *
 * <p>{@code aria-labelledby} pointing at the visible caption rather than an {@code aria-label} of
 * its own, and that is load-bearing on a bar whose captions change with the viewport. An
 * {@code aria-label} of "Drive time" over a visible "Drive from home" fails WCAG 2.5.3, because the
 * visible words are not in the accessible name; pointing at the caption makes the two the same
 * string by construction, at every width.
 *
 * <p><b>{@code aria-pressed} toggle buttons in a named group, not a radiogroup.</b> The handoff asks
 * for {@code role="radiogroup"} / {@code role="radio"}; this arm has shipped the toggle-group idiom
 * on this bar and on the drill-down's three controls since P8, and a radiogroup carries an APG
 * obligation the handoff does not mention — arrow-key roving with a single tab stop — which a
 * half-built one would announce and then not honour. What the handoff's bullet actually asks for is
 * satisfied either way: the group is named, the selection is exposed, and it does not rest on colour
 * alone (the 600 weight carries it). Recorded rather than silently skipped.
 */
function LensSegment({
  id, groupTestId, label, options, value, disabled, onSelect, className, segClassName = '', after = null,
}) {
  return (
    <div className={`wf-lens-group ${className}`} data-testid={groupTestId}>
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
            aria-pressed={option.id === value}
            disabled={disabled}
            onClick={() => onSelect(option.id)}
            className={`wf-seg-btn${option.id === value ? ' on' : ''}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {after}
    </div>
  );
}

LensSegment.propTypes = {
  id: PropTypes.string.isRequired,
  groupTestId: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  options: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
  })).isRequired,
  value: PropTypes.string.isRequired,
  disabled: PropTypes.bool,
  onSelect: PropTypes.func.isRequired,
  className: PropTypes.string,
  /** Marks the axis, so the selected chip can take that axis's own colour. */
  segClassName: PropTypes.string,
  /** A node after the chips, inside the group (the phone's `?`). */
  after: PropTypes.node,
};

/**
 * A verdict string with its two decorations marked up for assistive tech: each {@code N★} keeps the
 * glyph for the eye ({@code aria-hidden}) and speaks "stars" (NVDA does not read U+2605, so
 * "best is 3★" would announce as "best is 3" — the number stripped of its unit; the same pattern as other star readouts), and each {@code " · "} separator is hidden so
 * it is not read as "middle dot". Keys are the match offsets, which are stable for one string.
 */
function MarkedText({ text }) {
  const out = [];
  const re = /(\d)★| · /g;
  let last = 0;
  let match = re.exec(text);
  while (match !== null) {
    if (match.index > last) out.push(text.slice(last, match.index));
    if (match[1] !== undefined) {
      out.push(
        <React.Fragment key={match.index}>
          {match[1]}
          <span aria-hidden="true">★</span>
          <span className="sr-only">{match[1] === '1' ? ' star' : ' stars'}</span>
        </React.Fragment>,
      );
    } else {
      out.push(<span key={match.index} aria-hidden="true"> · </span>);
    }
    last = match.index + match[0].length;
    match = re.exec(text);
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

MarkedText.propTypes = { text: PropTypes.string.isRequired };

/**
 * The verdict's one action — a button inside the readout, outside the ellipsising span on desktop
 * so it can never be clipped. Its label goes through {@code MarkedText} so "Drop to 3★+" is spoken
 * "Drop to 3 stars+" and the accessible name contains every visible word (WCAG 2.5.3).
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
      <MarkedText text={action.label} />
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

const POPOVER_NAME = PropTypes.oneOf(['drive', 'rating']);

/** The bar's classes. A class for the stuck treatment, not a {@code data-} attribute: see the {@code .wf-lens} block. */
const lensClass = (stuck, hidden) => `wf-lens${stuck ? ' wf-lens-stuck' : ''}${hidden ? ' wf-lens-away' : ''}`;

/**
 * The override's marks and the Lite upsell. On a desktop they sit between the two controls, as they always have; on a
 * phone they follow the two chip rows (and wrap to a row of their own only while one is showing), so the focus order
 * stays the visual order.
 */
function LensMarks({ lens, isMobile }) {
  const { defaultTier, overridden, locked, resetToDefault } = lens;
  return (
    <>
      {overridden && (
        <span data-testid="window-first-lens-temporary" className="wf-lens-stick">today only</span>
      )}
      {/* On a phone the Lite reader's Pro pill and "What does this do?" live in the Drive button and its popover. */}
      {locked && !isMobile && (
        <span data-testid="window-first-lens-upsell" className="wf-lens-pro">Pro</span>
      )}
      {locked && !isMobile && <GuideWhy section="lens" />}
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
    </>
  );
}

LensMarks.propTypes = { lens: LENS_SHAPE.isRequired, isMobile: PropTypes.bool.isRequired };

/** The drive control: a disclosure button on a phone, the segmented group otherwise. */
function DriveControl({ lens, originBase, isMobile, popover, hidden, onPopoverChange }) {
  const { tierId, defaultTier, locked, selectTier } = lens;
  const tier = REACH_TIERS.find((candidate) => candidate.id === tierId) ?? defaultTier;
  return isMobile ? (
    <LensDisclosure
      id="window-first-lens-tiers"
      groupTestId="window-first-lens-controls"
      // Away, the caption stays beside the button ("From Keswick"); at home the button says "Drive 1h 30min".
      caption={originBase ? `From ${originBase}` : null}
      prefix={originBase ? null : 'Drive'}
      name={originBase ? `Drive from ${originBase}` : 'Drive from home'}
      valueLabel={tier.label}
      options={REACH_TIERS}
      value={tierId}
      onSelect={selectTier}
      open={popover === 'drive' && !hidden}
      onOpenChange={(next) => onPopoverChange(next ? 'drive' : null)}
      locked={locked}
    />
  ) : (
    <LensSegment
      id="window-first-lens-tiers"
      groupTestId="window-first-lens-controls"
      // The desktop and tablet caption names the base. (The phone's disclosure button names it too: "From Keswick"
      // beside the button, or "Drive" inside it at home.)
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
  );
}

DriveControl.propTypes = {
  lens: LENS_SHAPE.isRequired,
  originBase: PropTypes.string,
  isMobile: PropTypes.bool.isRequired,
  popover: POPOVER_NAME,
  hidden: PropTypes.bool.isRequired,
  onPopoverChange: PropTypes.func.isRequired,
};

/** The rating floor: a disclosure button on a phone (ending in the guide's {@code ?}), the segmented group otherwise. */
function RatingControl({ ratingLens, isMobile, popover, hidden, onPopoverChange }) {
  return isMobile ? (
    <LensDisclosure
      id="window-first-lens-floors"
      groupTestId="window-first-lens-rating"
      segClassName="wf-seg-rating"
      caption="Rated"
      name="Rated"
      valueLabel={LENS_RATING_FLOORS.find((floor) => floor.id === ratingLens.floorId)?.label ?? 'Any rating'}
      options={LENS_RATING_FLOORS}
      value={ratingLens.floorId}
      onSelect={ratingLens.selectFloor}
      open={popover === 'rating' && !hidden}
      onOpenChange={(next) => onPopoverChange(next ? 'rating' : null)}
      after={<GuideLink section="lens" size="compact" label="How the drive and rating bar works" />}
    />
  ) : (
    <LensSegment
      id="window-first-lens-floors"
      groupTestId="window-first-lens-rating"
      segClassName="wf-seg-rating"
      label="Rated"
      options={LENS_RATING_FLOORS}
      value={ratingLens.floorId}
      onSelect={ratingLens.selectFloor}
      className="wf-lens-rating"
    />
  );
}

RatingControl.propTypes = {
  ratingLens: RATING_LENS_SHAPE.isRequired,
  isMobile: PropTypes.bool.isRequired,
  popover: POPOVER_NAME,
  hidden: PropTypes.bool.isRequired,
  onPopoverChange: PropTypes.func.isRequired,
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
 * The global lens bar — three controls, applied to every window on the page.
 *
 * <h2>It is sticky, and it is never suppressed</h2>
 *
 * <p>Plan §2.5: "Do not suppress the lens bar — that makes a {@code position: sticky} element appear
 * per-user." A user with no home postcode gets the bar, the tiers and the readout; the gate simply
 * finds no drive time to act on and passes everything, which is the visible no-op rule 1 asks for
 * rather than a silently emptied page. The prompt to fix that lives in the masthead's tick line,
 * as the origin button's empty state since M3 — it was the rail footer's until that row went, and
 * design reserves the slot.
 *
 * <h2>The drive caption names its origin, never a time</h2>
 *
 * <p>It read {@code HOW FAR TONIGHT} until 2026-09-05, which is a claim this control does not
 * honour. The gate runs over <em>every</em> window the shell draws — up to eight of them
 * ({@code PlanRenderLimits.MAX_VISIBLE_EVENTS}), so sunrise and sunset across up to four whole days —
 * and the readout on this same row used to say so out loud, in an "N spots across M windows" clause.
 * Tomorrow's sunrise card is gated by these chips exactly as tonight's sunset is.
 * {@code reachLens.defaultTierIdFor} had already written the mismatch down while explaining why
 * Friday counts as a weekday: "the bar is one control over up to eight windows spanning four days".
 *
 * <p><b>What "tonight" was reaching for is the setting's lifetime, not the gate's scope.</b> Two
 * things here really are day-bound — the default tier is a pure function of today's date, and a
 * manual choice is discarded at the day roll — and for an unlocked reader the bar states both
 * already: the amber {@code today only} pill (the readout's default clause, {@code weekday default}, went
 * with the count-only readout, screen-spec.md D7). A LITE reader sees neither,
 * because {@code useReachLens} pins them to "Any" so nothing is in force to expire — which is why
 * the caption is the wrong place to carry the lifetime even for them. So it was spending its words
 * restating what the readout says, and getting the filter's reach wrong in exchange. Plan §6's
 * sweep polices the second half one element over — "no count describes a set that was never
 * filtered" — and §2.7 states the first half for the confidence channel; neither clause is written
 * about captions, so read this as their family rather than as either rule quoted.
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
 * HOME} one row under the masthead's own {@code Set a postcode for light and drive times} nudge —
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
 * <h2>Fell F5d: one row on a phone, two disclosure buttons</h2>
 *
 * <p>What the next section describes (two full-width chip rows) is the phone's history. Since F5d a phone draws Drive and
 * Rated as two disclosure buttons on ONE row ({@code WindowFirstLensDisclosure}: the button prints the current value, a
 * non-modal popover holds today's segmented group, stacked; screen-spec.md C5). The same state, the same guide {@code ?}; a
 * Lite reader's Drive button carries the Pro pill and opens a worded upsell. Desktop and tablet keep the segmented controls.
 * The popover's open state ({@code popover}) belongs to the shell, which clears it in {@code closeShellLayers}.
 *
 * <h2>Two rows on a phone, and the label is what buys the room</h2>
 *
 * <p>The bar used to be a hidden-scrollbar horizontal scroller at every width, so on a 390px screen
 * the tiers past "1h 30min" were off the right edge with nothing saying so. The handoff's fix is
 * layout rather than affordance — "a fade would advertise a scroll that shouldn't need to exist" —
 * and the room comes from the caption: the full fifteen-character label — {@code HOW FAR TONIGHT}
 * when P14 measured this, {@code DRIVE FROM HOME} since, identical in width for the reason the
 * section above gives — eats about a third of a phone viewport inline, where {@code Drive} on its
 * own does not. Each control then takes a full row with {@code flex: 1} chips, and nothing
 * overflows at 320px.
 *
 * <p>The caption text switches in JS rather than by rendering both and hiding one, because
 * {@code aria-labelledby} resolves through {@code display: none} — two captions would put both
 * strings in one accessible name at every width. {@code useIsMobile} is the app's own 639px
 * boundary; the handoff says 620px, and a second breakpoint 19px away would be one more thing to
 * keep in step with {@code .wf-spots}, {@code .wf-lens} and the sheet for no gain.
 *
 * <h2>The readout is the verdict only</h2>
 *
 * <p>The pressed chips already say what both controls are set to, and the count line ({@code 6 spots · 4 windows}) that
 * once sat beside them is deleted (screen-spec.md section 4, amended 2026-12-02, strip-back-plan.md SB2): per window the
 * map's counts footer says {@code N of M shown}. With no verdict the readout renders nothing; on a phone the {@code ?}
 * ends the Rated row and the override's marks follow the rows.
 *
 * <h2>The override is marked twice, and both marks are cheap</h2>
 *
 * <p>An amber "today only" pill states the policy — the choice is discarded at the day roll — and a
 * reset button named for the default it returns to makes it one click to undo. Both key on the same
 * {@code overridden} flag the hook derives, so they cannot disagree, and both are absent while the
 * bar sits on its default. That is deliberately not the "marking the same fact twice" §2.7 warns
 * about: the pill is a statement and the button is an action, and a statement with no route back is
 * the shape this project has already had to fix once ("the setting appeared to do nothing").
 *
 * <p>Both belong to <em>reach</em> and neither has a rating twin, because nothing about the floor
 * expires: the {@code Any rating} chip is its own reset and is on screen whenever the floor is. They
 * sit between the two groups rather than inside the first, so that on a phone they wrap onto their
 * own row directly beneath the control they describe instead of squeezing four chips into a third of
 * a row.
 *
 * <h2>Role gating stops at reach</h2>
 *
 * <p>Plan §7 makes the reach bar a PRO control taking CLAUDE.md's LITE treatment. The rating floor
 * is <b>not</b> gated — it needs no per-user data and withholds nothing a role could not already
 * see, which is the same call {@code WindowSpotSheet} made for it at P11 and is what CLAUDE.md's
 * "breadcrumbs not paywalls" asks for. So a LITE reader gets a greyed drive row above a live rating
 * row, which is the honest picture of what they have.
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
  onVerdictAction, popover = null, onPopoverChange = NO_POPOVER_CHANGE,
}) {
  const isMobile = useIsMobile();
  const marks = <LensMarks lens={lens} isMobile={isMobile} />;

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
      {/* The greying stops HERE, and the upsell below is deliberately outside it. WCAG 1.4.3
          exempts an inactive control from the contrast floor, which is what lets the tiers sit
          at 0.45 — but the "Pro" pill is not inactive, it is the call to action, and inside the
          wrapper it rendered at 3.68:1 against a 4.5:1 floor (measured on the running app;
          12.59:1 outside it). The now-deleted `HotTopicStrip` shipped its own upsell as a sibling
          of the blurred content for the same reason. */}
      <DriveControl
        lens={lens}
        originBase={originBase}
        isMobile={isMobile}
        popover={popover}
        hidden={hidden}
        onPopoverChange={onPopoverChange}
      />

      {!isMobile && marks}

      {/* Decorative, and it is the one element the phone layout loses: with each control on its own
          full-width row there is no seam left for a rule to mark. */}
      <span className="wf-lens-rule" aria-hidden="true" />

      <RatingControl
        ratingLens={ratingLens}
        isMobile={isMobile}
        popover={popover}
        hidden={hidden}
        onPopoverChange={onPopoverChange}
      />

      {isMobile && marks}

      {/* The readout is the plan-level verdict and nothing else: with none, no element is drawn. */}
      {verdict && <VerdictReadout verdict={verdict} isMobile={isMobile} onAction={onVerdictAction} />}
      {!isMobile && <GuideLink className="wf-lens-q" section="lens" label="How the drive and rating bar works" />}
    </div>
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
  /** The phone's open popover, {@code 'drive'}, {@code 'rating'} or null (the shell's state, cleared by {@code closeShellLayers}). */
  popover: POPOVER_NAME,
  /** Sets it ({@code 'drive'}, {@code 'rating'} or null). */
  onPopoverChange: PropTypes.func,
};
