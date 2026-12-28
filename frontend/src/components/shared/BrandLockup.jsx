import React from 'react';
import PropTypes from 'prop-types';

/**
 * Kicker copy for the `auth` variant, the one line above the wordmark.
 *
 * <p>`auth` names the audience because a stranger on the sign-in screen has no landing-page
 * context; it is verbatim the landing page's own eyebrow. Everywhere else the reader has already
 * signed in and knows who the app is for, so there is no kicker at all (the masthead's "Field
 * guide to light" went with the Fell type pass).
 */
const KICKER = {
  auth: 'For landscape photographers',
};

/**
 * The PhotoCast lockup: the wordmark alone in the signed-in bands, with the sign-in screens' kicker and tagline around
 * it. The film-perforation spine that once ran down its left edge is gone (Fell F5c): the brand is the word.
 *
 * <p>The wordmark is the page {@code <h1>} and carries the entire accessible name; the kicker and tagline are plain
 * paragraphs. The wordmark text must stay exactly {@code PhotoCast} and must stay inside a heading, because
 * {@code src/test/e2e/forecast.spec.js} locates the signed-in app by it.
 *
 * <p>`compact` (20px, no kicker or tagline) is for a lockup with no room for prose ({@code PlanErrorBoundary} and the
 * phone's brand row); `masthead` (21/25/28px, wordmark only) is the window-first band's; `auth` (34px) keeps the
 * kicker above the wordmark and the tagline beneath it.
 *
 * @param {object} props
 * @param {'auth'|'compact'|'masthead'} [props.variant] the lockup's size and prose
 */
export default function BrandLockup({ variant = 'masthead' }) {
  const isCompact = variant === 'compact';
  const isMasthead = variant === 'masthead';
  return (
    <div
      data-testid="brand-lockup"
      data-variant={variant}
      className={isMasthead ? 'flex flex-col items-start' : undefined}
    >
      {/* Above the wordmark, auth only: the signed-in bands carry the wordmark alone. */}
      {!isCompact && !isMasthead && (
        <p className="text-kicker text-ink-2 font-semibold">
          {KICKER.auth}
        </p>
      )}
      <h1
        className={`font-extrabold text-ink leading-none ${
          isMasthead
            ? 'tracking-[-0.015em] text-[25px] phone:text-[21px] lg:text-[28px]'
            : 'tracking-[-0.015em]'
        } ${isCompact ? 'text-[20px]' : ''} ${!isCompact && !isMasthead ? 'mt-[7px]' : ''} ${
          variant === 'auth' ? 'text-[34px]' : ''
        }`}
      >
        PhotoCast
      </h1>
      {!isCompact && !isMasthead && (
        <p className="text-base text-ink-2 mt-[7px]">
          Golden hour, forecast and ranked by AI
        </p>
      )}
    </div>
  );
}

BrandLockup.propTypes = {
  variant: PropTypes.oneOf(['auth', 'compact', 'masthead']),
};
