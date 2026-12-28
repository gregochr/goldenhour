import React from 'react';
import PropTypes from 'prop-types';
import GuideLink from './guide/GuideLink.jsx';
import CloseButton from './shared/CloseButton.jsx';
import {
  AuroraCurtain, AuroraGlyph, AuroraToggle, BestRating, MODEL_SHAPE,
} from './AuroraBannerParts.jsx';
import {
  activationProps, ctaText, rootClassName, rootVars, stripDetail, stripHeadline,
} from '../utils/auroraBannerModel.js';

/**
 * The strip's second line: Kp, then the best site (name that ellipsises, rating that never does; where the line is
 * too narrow for both, its word is spoken but not drawn, unless it is Poor) or the one text run, or nothing when there
 * is none of them. A plain function returning an element, never a component.
 *
 * @param {object} m the presentation model
 * @returns {?React.ReactElement|false|null}
 */
function stripSecondLine(m) {
  // The best site gets its own markup (a name that ellipsises and a rating that never does); every
  // other form is one text run.
  const { showBest, detail } = stripDetail(m);
  return (m.kp != null || detail || showBest) && (
    <p
      className={showBest ? 'wf-aurora-strip-l2 wf-aurora-strip-l2-best' : 'wf-aurora-strip-l2'}
      data-testid="aurora-banner-strip-detail"
    >
      {m.kp != null && <b>Kp {m.kp}</b>}
      {showBest ? (
        <>
          {m.kp != null && (
            <>
              <span className="sr-only">,</span>
              {' '}
            </>
          )}
          <span className="wf-aurora-keep">best </span>
          <span className="wf-aurora-strip-name">{m.best.name}</span>
          <span className="sr-only">,</span>
          <span className="wf-aurora-keep"> </span>
          <BestRating rating={m.best.stars} />
        </>
      ) : (
        <>
          {m.kp != null && detail && (
            <>
              <span className="sr-only">,</span>
              {' '}
            </>
          )}
          {detail}
        </>
      )}
    </p>
  );
}

/**
 * The strip: one 56px row — glyph, two lines, a `Map →` door, dismiss. The whole banner below 640px;
 * at 640px and up the collapsed form, with an expand toggle beside the dismiss.
 *
 * @param {object} props
 * @param {object} props.m the presentation model from `deriveModel`
 * @param {function} props.onActivate the banner's door (the Map tab, or Operations for a simulated alert), or null when it has none
 * @param {function} props.onDismiss dismisses the banner at its current level
 * @param {function} [props.onToggle] expands to the card; null on a phone, which has no toggle
 * @param {object} [props.toggleRef] the expand toggle's ref, for focus
 * @param {object} [props.dismissRef] the dismiss button's ref, for focus
 * @param {function} [props.hold] the banner's focus tracker (see `AuroraToggle`)
 */
export default function AuroraStrip({
  m, onActivate = null, onDismiss, onToggle = null, toggleRef = null, dismissRef = null, hold = null,
}) {
  const cta = ctaText(m, onActivate, 'Operations ›', 'Map ›', 'Test');

  return (
    <>
      <div
        role="alert"
        data-testid="aurora-banner"
        data-layout="strip"
        style={rootVars(m)}
        className={rootClassName('wf-aurora-strip', m)}
        // Deliberate jsx-a11y exemption: the clickable role="alert" root (no-noninteractive-element-interactions,
        // no-noninteractive-tabindex were disabled here before); this spread hides the props from those rules.
        {...activationProps(onActivate)}
      >
        <AuroraCurtain />
        <span className="wf-aurora-glyph" aria-hidden="true">
          {m.simulated ? '🧪' : <AuroraGlyph />}
        </span>
        <div className="wf-aurora-strip-text">
          <p className="wf-aurora-strip-l1" data-testid="aurora-banner-strip-headline">
            <span className="wf-aurora-strip-lvl">{m.levelWord}</span>{' '}
            {stripHeadline(m)}
          </p>
          {stripSecondLine(m)}
        </div>
        {cta && <span className="wf-aurora-strip-cta" data-testid="aurora-banner-cta">{cta}</span>}
        {onToggle && (
          <AuroraToggle expanded={false} onToggle={onToggle} toggleRef={toggleRef} hold={hold} className="wf-aurora-tog-strip" />
        )}
        <GuideLink section="auroraAlerts" label="About aurora alerts" />
        <CloseButton
          size="s"
          target="44"
          label="Dismiss aurora alert"
          onClick={onDismiss}
          ref={dismissRef}
          onFocus={hold ? hold('dismiss').onFocus : undefined}
          onBlur={hold ? hold('dismiss').onBlur : undefined}
          testId="aurora-banner-dismiss"
          className="wf-aurora-dismiss wf-aurora-dismiss-strip"
        />
      </div>
    </>
  );
}

AuroraStrip.propTypes = {
  m: MODEL_SHAPE,
  onActivate: PropTypes.func,
  onDismiss: PropTypes.func.isRequired,
  onToggle: PropTypes.func,
  toggleRef: PropTypes.shape({ current: PropTypes.any }),
  dismissRef: PropTypes.shape({ current: PropTypes.any }),
  hold: PropTypes.func,
};
