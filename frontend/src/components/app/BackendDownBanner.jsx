import React from 'react';

/**
 * The notice shown while the backend's health stream reports DOWN, drawn as the aurora strip in red (the
 * {@code wf-aurora-strip--down} rules in {@code index.css}). It is a statement, not a control: no dismiss, door or
 * animation. Its root is the banner {@code <div>} itself; the 8px gap below it ({@code mb-2}) exists only when it does.
 *
 * <p>The glyph is stroked with {@code var(--acc-ink)}, never {@code currentColor}: the strip is a night island in the
 * light theme, which redefines the tokens but not the inherited text colour.
 *
 * @returns {React.ReactElement} the banner
 */
export default function BackendDownBanner() {
  return (
    <div
      role="alert"
      data-testid="backend-down-banner"
      data-actionable="false"
      className="wf-aurora-strip wf-aurora-strip--down mb-2"
    >
      <span className="wf-aurora-glyph" aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--acc-ink)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3.5 2.5 20h19z" />
          <path d="M12 10v4" />
          <path d="M12 17h.01" />
        </svg>
      </span>
      <div className="wf-aurora-strip-text">
        <p className="wf-aurora-strip-l1">Service unavailable</p>
        <p className="wf-aurora-strip-l2">
          What you see may be out of date. This clears by itself when the service is back.
        </p>
      </div>
    </div>
  );
}
