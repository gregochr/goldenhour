import React from 'react';
import PropTypes from 'prop-types';
import GuideLink from './guide/GuideLink.jsx';
import CloseButton from './shared/CloseButton.jsx';
import {
  AuroraToggle, FIELD_SHAPE, MODEL_SHAPE, Stars, ThumbSlot,
} from './AuroraBannerParts.jsx';
import {
  activationProps, buildMeterVars, cardWhenLabel, ctaText, rootClassName, rootVars, siteNoun,
  spokenViewline,
} from '../utils/auroraBannerModel.js';

const METER_VARS = buildMeterVars();

/**
 * The card's best/sites-clear parts, in reading order: tonight's best rated site and how many sites
 * are clear, the site count alone while no field exists, then Bz. A plain function returning
 * elements (not a component), so the parts stay children of the paragraph they were always in.
 *
 * @param {object} m the presentation model
 * @returns {Array<React.ReactElement>} keyed spans: `best`, `sites`, `bz`
 */
function cardParts(m) {
  const parts = [];
  if (m.best) {
    // Ready: the best rated site in the reader's area, then how many sites are clear. Without triage
    // the count is the dark-sky total, and then it is NOT "clear" (missing triage is not a clear sky).
    parts.push(
      <span key="best">
        Best: <b>{m.best.name}</b> <Stars n={m.best.stars} />
      </span>,
    );
    if (m.siteCount != null) {
      parts.push(
        <span key="sites">
          {m.siteCount} {m.sitesClear ? '' : 'dark-sky '}{siteNoun(m.siteCount)}{m.sitesClear ? ' clear' : ''}
        </span>,
      );
    }
  } else if (m.siteCount != null) {
    parts.push(
      <span key="sites">
        <b>{m.siteCount}</b> dark-sky {siteNoun(m.siteCount)}{m.sitesClear ? ' clear' : ''}
      </span>,
    );
  }
  if (m.bzText) {
    parts.push(<span key="bz">Bz <b>{m.bzText} nT</b></span>);
  }
  return parts;
}

/**
 * The card's best line: the overcast sentence, else the parts joined by " · ", else nothing. A plain
 * function returning an element, never a component.
 *
 * @param {object} m the presentation model
 * @returns {?React.ReactElement|false}
 */
function cardBestLine(m) {
  const parts = cardParts(m);
  if (m.allOvercast) {
    return (
      <p data-testid="aurora-banner-overcast" className="wf-aurora-best">
        All locations overcast — no clear skies forecast tonight
      </p>
    );
  }
  return parts.length > 0 && (
    <p className="wf-aurora-best" data-testid="aurora-banner-best">
      {parts.map((part, i) => (
        <React.Fragment key={part.key}>
          {i > 0 && ' · '}
          {part}
        </React.Fragment>
      ))}
    </p>
  );
}

/**
 * The expanded wide layout (≥ 640px): thumbnail slot at left, the alert in words at right.
 *
 * @param {object} props
 * @param {object} props.m the presentation model from `deriveModel`
 * @param {function} props.onActivate the banner's door (the Map tab, or Operations for a simulated alert), or null when it has none
 * @param {function} props.onDismiss dismisses the banner at its current level
 * @param {?object} props.field the planning area's rated field (`areaField`), or null while
 *   the slot is pending
 * @param {?object} [props.viewline] the southern viewline drawn on the field, or null
 * @param {?string} [props.viewlineSummary] the viewline response's sentence, spoken to assistive
 *   technology and drawn nowhere; null whenever the line is not on screen
 * @param {function(boolean): void} [props.onViewlineDrawn] handed to the thumbnail, which reports
 *   whether the line is on its canvas
 * @param {function} props.onToggle collapses the card to the strip
 * @param {object} props.toggleRef the collapse toggle's ref, for focus
 */
export default function AuroraCard({
  m, field = null, viewline = null, viewlineSummary = null, onViewlineDrawn = null, onActivate = null, onDismiss,
  onToggle, toggleRef, dismissRef, hold,
}) {
  const cta = ctaText(m, onActivate, 'Operations ›', 'View on map ›', 'Test alert');

  return (
    <>
      <div
        role="alert"
        data-testid="aurora-banner"
        data-layout="card"
        style={rootVars(m, METER_VARS)}
        className={rootClassName('wf-aurora-card', m)}
        // Deliberate jsx-a11y exemption: the clickable role="alert" root (no-noninteractive-element-interactions,
        // no-noninteractive-tabindex were disabled here before); this spread hides the props from those rules.
        {...activationProps(onActivate)}
      >
        <div className="wf-aurora-thumb" data-testid="aurora-banner-thumb">
          <ThumbSlot
            kp={m.kp}
            simulated={m.simulated}
            field={field}
            viewline={viewline}
            onViewlineDrawn={onViewlineDrawn}
          />
        </div>
        <div className="wf-aurora-body">
          <span className="wf-aurora-pill" data-testid="aurora-banner-pill">
            <span className="wf-aurora-dot" aria-hidden="true" />
            {m.pillText}
          </span>
          <span className="wf-aurora-when" data-testid="aurora-banner-when">
            {cardWhenLabel(m)}
            {m.detected && (
              <>
                {' · '}
                <span data-testid="aurora-banner-detected">detected {m.detected}</span>
              </>
            )}
          </span>
          <p className="wf-aurora-title">{m.description}</p>
          {cardBestLine(m)}
          {viewlineSummary && (
            // The line and its label on the thumbnail are aria-hidden decoration; this is the one
            // sentence of them a screen reader gets, inside the alert's own text (plan §6, closed B4).
            <span className="sr-only" data-testid="aurora-banner-viewline-sr">
              {spokenViewline(viewlineSummary)}
            </span>
          )}
          {cta && <span className="wf-aurora-cta" data-testid="aurora-banner-cta">{cta}</span>}
        </div>
        <div className="wf-aurora-actions">
          <AuroraToggle expanded onToggle={onToggle} toggleRef={toggleRef} hold={hold} />
          <GuideLink section="auroraAlerts" label="About aurora alerts" />
          <CloseButton
            size="s"
            target="44"
            label="Dismiss aurora alert"
            onClick={onDismiss}
            ref={dismissRef}
            onFocus={hold('dismiss').onFocus}
            onBlur={hold('dismiss').onBlur}
            testId="aurora-banner-dismiss"
            className="wf-aurora-dismiss"
          />
        </div>
      </div>
    </>
  );
}

AuroraCard.propTypes = {
  m: MODEL_SHAPE,
  field: FIELD_SHAPE,
  viewline: PropTypes.object,
  viewlineSummary: PropTypes.string,
  onViewlineDrawn: PropTypes.func,
  onActivate: PropTypes.func,
  onDismiss: PropTypes.func.isRequired,
  onToggle: PropTypes.func.isRequired,
  toggleRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  dismissRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  hold: PropTypes.func.isRequired,
};
