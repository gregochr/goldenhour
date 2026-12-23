import React, { useCallback, useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { watchDeparture } from '../utils/watchDeparture.js';
import { SET_POSTCODE_DESKTOP, SET_POSTCODE_SHORT } from '../utils/postcodeNudge.js';

/** The sun-up glyph (the drawing's `i-rise`): decoration, so hidden from assistive technology. */
function SunUp({ className = '' }) {
  return (
    <svg className={`wf-today-glyph ${className}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M4 18h16M7 18a5 5 0 0 1 10 0M12 2.5v7M8.5 6L12 2.5L15.5 6"
        fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      />
    </svg>
  );
}

/** The sun-down glyph (the drawing's `i-set`). */
function SunDown({ className = '' }) {
  return (
    <svg className={`wf-today-glyph ${className}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M4 18h16M7 18a5 5 0 0 1 10 0M12 2.5v7M8.5 6L12 9.5L15.5 6"
        fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      />
    </svg>
  );
}

/** The pin in the nudge. */
function Pin() {
  return (
    <svg className="wf-today-glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Zm0 9.6A2.6 2.6 0 1 1 12 6.4a2.6 2.6 0 0 1 0 5.2Z"
      />
    </svg>
  );
}

SunUp.propTypes = { className: PropTypes.string };
SunDown.propTypes = { className: PropTypes.string };

/**
 * The desktop and tablet "Today" strip (Fell F5c; the drawing's `.tdyd`): a NON-interactive statement after the wordmark.
 * `Today` (or `Today at Keswick`), then `Sunrise 08:22` and `Sunset 15:39`. The blue-hour times are the phone popover's
 * and the map header's: at the real desktop row they cannot sit beside Find and a full Ask field. The away origin is named here and undone from the ☰ menu, as on the phone; Find sets it.
 */
function TodayStrip({ light, label }) {
  return (
    <div
      className="wf-today"
      data-testid="masthead-today"
      role="group"
      aria-label={label === 'Today' ? 'Today at Home' : label}
    >
      <b
        className={`wf-today-label${label === 'Today' ? '' : ' wf-today-place'}`}
        data-testid="masthead-today-label"
        title={label === 'Today' ? undefined : label}
      >
        {label}
      </b>
      {light && (
        <>
          <span className="wf-today-ev" data-testid="masthead-sunrise">
            <SunUp />
            <span className="wf-today-word">Sunrise</span>
            <strong>{light.sunrise}</strong>
          </span>
          <span className="wf-today-ev" data-testid="masthead-sunset">
            <SunDown />
            <span className="wf-today-word">Sunset</span>
            <strong>{light.sunset}</strong>
          </span>
        </>
      )}
    </div>
  );
}

const lightShape = PropTypes.shape({
  civilDawn: PropTypes.string,
  sunrise: PropTypes.string.isRequired,
  sunset: PropTypes.string.isRequired,
  civilDusk: PropTypes.string,
});

TodayStrip.propTypes = { light: lightShape, label: PropTypes.string.isRequired };

/** The popover: the place, all four times and the way to another place. A non-modal group under a catcher. */
function LightPopover({ heading, light, onClose, onAnotherPlace }) {
  const rows = [
    ['Blue hour from', light.civilDawn, SunUp],
    ['Sunrise', light.sunrise, SunUp],
    ['Sunset', light.sunset, SunDown],
    ['Blue hour until', light.civilDusk, SunDown],
    // A kept answer on a later day has no civil times to show (useTodaysLight).
  ].filter(([, time]) => Boolean(time));
  return (
    <>
      <div
        className="wf-today-catcher"
        data-testid="masthead-light-catcher"
        aria-hidden="true"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClose(); }}
      />
      <div
        id="wf-today-pop"
        role="group"
        aria-label={heading}
        className="wf-today-pop"
        data-testid="masthead-light-popover"
      >
        <h2 className="wf-today-pop-h">{heading}</h2>
        {rows.map(([word, time, Glyph]) => (
          <div className="wf-today-pop-row" key={word}>
            <Glyph />
            <span>{word}</span>
            <b>{time}</b>
          </div>
        ))}
        <button
          type="button"
          className="wf-today-pop-link"
          data-testid="masthead-light-another"
          onClick={() => { onClose(); onAnotherPlace?.(); }}
        >
          Times for another place ›
        </button>
      </div>
    </>
  );
}

LightPopover.propTypes = {
  heading: PropTypes.string.isRequired,
  light: lightShape.isRequired,
  onClose: PropTypes.func.isRequired,
  onAnotherPlace: PropTypes.func,
};

/**
 * The phone's light: sunrise over sunset, stacked, a disclosure button whose popover holds all four times and the way
 * to another place. A NON-MODAL popover exactly like `MastheadMenu`: `aria-expanded`, closed by Escape, by an outside
 * press (a transparent catcher under it, which swallows the press) and by Tab leaving it, with focus returning to the
 * button. It has no history entry and no `useBackLayer`; its state is the shell's, so `closeShellLayers` clears it.
 */
function TodayPhone({
  light, away, awayName, open, onOpenChange, onAnotherPlace, buttonRef, searchOpen,
}) {
  const wrapRef = useRef(null);
  const heading = away ? `At ${awayName}` : 'Today at Home';
  const close = () => {
    buttonRef.current?.focus({ preventScroll: true });
    onOpenChange(false);
  };
  const onKeyDown = (e) => {
    if (e.key !== 'Escape' || !open) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  const onBlur = (e) => {
    const next = e.relatedTarget;
    if (open && next && !wrapRef.current?.contains(next)) onOpenChange(false);
  };
  // Without times there is nothing to disclose: the place is named, as plain text.
  if (!light) {
    return (
      <span className="wf-today-phone-name" data-testid="masthead-today-phone-name">{heading}</span>
    );
  }
  return (
    // The wrapper's handlers are the popover's keyboard and focus contract; it is not itself a control.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={wrapRef} className="wf-today-wrap" onKeyDown={onKeyDown} onBlur={onBlur}>
      <button
        ref={buttonRef}
        type="button"
        className="wf-today-btn"
        data-testid="masthead-light-button"
        data-open={open ? 'true' : undefined}
        aria-expanded={open}
        aria-controls={open ? 'wf-today-pop' : undefined}
        tabIndex={searchOpen ? -1 : undefined}
        onClick={() => onOpenChange(!open)}
      >
        {away && <small data-testid="masthead-today-away">{heading}</small>}
        <span className={away ? 'wf-today-one' : 'wf-today-two'}>
          <span><SunUp />{light.sunrise}</span>
          {' '}
          <span><SunDown />{light.sunset}</span>
        </span>
        {/* WCAG 2.5.3: the name STARTS with the visible words (the place, then the two times); the context follows. */}
        <span className="sr-only">
          {`, sunrise then sunset, ${away ? heading : 'today at Home'}. Show blue hour times`}
        </span>
      </button>
      {open && (
        <LightPopover heading={heading} light={light} onClose={close} onAnotherPlace={onAnotherPlace} />
      )}
    </div>
  );
}

TodayPhone.propTypes = {
  light: lightShape,
  away: PropTypes.bool.isRequired,
  awayName: PropTypes.string,
  open: PropTypes.bool.isRequired,
  onOpenChange: PropTypes.func.isRequired,
  onAnotherPlace: PropTypes.func,
  buttonRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  searchOpen: PropTypes.bool,
};

/**
 * Where focus goes when the nudge leaves the row while it holds it (a postcode saved under the open settings dialog):
 * the phone's light button, else the ☰ button. Returns the button ref the phone's light shares, the nudge's ref callback
 * and the resolver {@code onSetPostcode} hands the dialog for its own restore (the nudge while it stands).
 */
function useNudgeFocus(fallbackFocus) {
  const buttonRef = useRef(null);
  // The nudge that left the row while holding focus, set by a ref cleanup (`watchDeparture`), spent below.
  const departed = useRef(null);
  const nudgeRef = useRef(null);
  const trackNudge = useCallback((node) => {
    if (!node) return undefined;
    nudgeRef.current = node;
    const leave = watchDeparture(departed, node);
    return () => {
      leave();
      if (nudgeRef.current === node) nudgeRef.current = null;
    };
  }, []);
  // Every commit, acting only in the one that took a focused nudge out, and only while focus is still nowhere. A LAYOUT
  // effect, so it lands before a closing dialog's own passive restore (which then finds focus somewhere real).
  useLayoutEffect(() => {
    if (!departed.current) return;
    departed.current = null;
    const focused = document.activeElement;
    const nowhere = !focused || focused === document.body || focused === document.documentElement;
    if (nowhere) (buttonRef.current ?? fallbackFocus?.())?.focus();
  });
  const slotNow = () => nudgeRef.current ?? buttonRef.current ?? fallbackFocus?.() ?? null;
  return { buttonRef, trackNudge, slotNow };
}

/** The no-postcode nudge: the calmed `nudge` token, still a button into settings. */
function NudgeButton({ phone, trackRef, onPress, searchOpen }) {
  const words = phone ? SET_POSTCODE_SHORT : SET_POSTCODE_DESKTOP;
  return (
    <div className={phone ? 'wf-today-nudge-wrap' : 'wf-today'} data-testid={phone ? undefined : 'masthead-today'}>
      <button
        type="button"
        ref={trackRef}
        onClick={onPress}
        data-testid="masthead-set-postcode"
        tabIndex={searchOpen ? -1 : undefined}
        // The name is the visible words (WCAG 2.5.3).
        aria-label={words}
        className="wf-today-nudge"
        data-unset="true"
      >
        <Pin />
        {/* The wide row sheds the tail under 760px of room (`.wf-today-nudge-more`, Fell F5i §K): at 768 the whole sentence
            left Find "Fin…". The name stays the full words, which start with what is left visible (WCAG 2.5.3). */}
        <span aria-hidden="true">
          {phone ? words : (
            <>
              {SET_POSTCODE_SHORT}
              <span className="wf-today-nudge-more">{words.slice(SET_POSTCODE_SHORT.length)}</span>
            </>
          )}
        </span>
      </button>
    </div>
  );
}

NudgeButton.propTypes = {
  phone: PropTypes.bool.isRequired,
  trackRef: PropTypes.func.isRequired,
  onPress: PropTypes.func.isRequired,
  searchOpen: PropTypes.bool.isRequired,
};

/** True when the reader has no home: the place says so, or (place unknown) the light says so. */
function hasNoHome(homePlace, light) {
  return homePlace === null || (homePlace === undefined && light === null);
}

/** The light this strip draws: the away origin's while away, otherwise home's; null and undefined both mean none. */
function pickLight(away, awayLight, light) {
  return (away ? awayLight : light) ?? undefined;
}

/**
 * Today's light in the masthead (Fell F5c; screen-spec.md section 4: brand, today's sunrise and sunset, ⌕ Find, ☰).
 * It replaced the gradient rule and the tick line's time row.
 *
 * <h2>Which light, and the four states</h2>
 *
 * <p>{@code light} is HOME's (the one the heat strip's "Sunrise · gone" note also reads, and that note stays home-only);
 * {@code awayLight} is the away origin's, fetched inside the shell where the origin is in scope. The header shows the
 * away light while away and home's otherwise. An away origin whose light is 404 or unresolved shows the label alone
 * ("At Keswick", "Today at Keswick"), NEVER home's times under another name.
 *
 * <p>At home the three-way distinction is the light's: {@code undefined} is "no answer yet, or the fetch failed" and
 * draws nothing; {@code null} is "answered, no home saved" and nudges; an object is the day. ⚠️ A failed fetch is
 * {@code undefined}, not {@code null}: "you have not set a postcode" is a claim about the reader's account that a 502
 * is no evidence for. {@code homePlace} is the authority on a home and {@code light} is only consulted while it is
 * unknown, so the nudge never replaces a home the reader has just saved.
 *
 * <h2>The origin is named here and undone from the ☰ menu</h2>
 *
 * <p>The desktop strip is a non-interactive label, following the phone's precedent: the away origin is named by this
 * caption and undone from the ☰ menu's "Plan from home again" row, and Find sets it. The desktop "Today" is never a
 * control.
 *
 * <h2>The nudge, and where focus goes when it leaves</h2>
 *
 * <p>With no postcode the strip is replaced by a button into settings ("Set a postcode to see sunrise and sunset", the
 * phone's "Set a postcode"). Saving a postcode replaces it while the settings dialog may still be open, and a focused
 * node that is destroyed drops focus on {@code <body>}. So the nudge is watched for leaving WITH focus
 * ({@code utils/watchDeparture.js}) and the reader is handed to this component's own successor (the phone's light
 * button) or, failing that, {@code fallbackFocus} (the ☰ button), in a layout effect. {@code onSetPostcode} receives a
 * function that resolves that same target for the dialog's restore.
 *
 * @param {object} props
 * @param {object|null|undefined} [props.light] HOME's light (undefined while unknown, null when no home is saved)
 * @param {object|null|undefined} [props.awayLight] the away origin's light, or undefined/null when unavailable
 * @param {?object} props.origin the away origin ({@code {name, baseName}}) or null for home
 * @param {?string} [props.homePlace] the reader's home place; undefined while unknown
 * @param {boolean} [props.phone] the phone arm
 * @param {boolean} props.popoverOpen whether the phone's popover is open (the shell's state)
 * @param {Function} props.onPopoverOpenChange sets it
 * @param {Function} [props.onOpenSearch] opens Find ("Times for another place")
 * @param {Function} props.onSetPostcode opens settings on the postcode field, handed the focus resolver
 * @param {boolean} [props.searchOpen] the search panel covers this control
 * @param {Function} [props.fallbackFocus] the element to hand focus to when nothing better exists (the ☰ button)
 */
export default function MastheadToday({
  light, awayLight = undefined, origin, homePlace = undefined, phone = false, popoverOpen, onPopoverOpenChange,
  onOpenSearch = undefined, onSetPostcode, searchOpen = false, fallbackFocus = undefined,
}) {
  const { buttonRef, trackNudge, slotNow } = useNudgeFocus(fallbackFocus);
  const away = Boolean(origin);
  const shown = pickLight(away, awayLight, light);

  if (!away && hasNoHome(homePlace, light)) {
    return (
      <NudgeButton
        phone={phone}
        trackRef={trackNudge}
        onPress={() => onSetPostcode(slotNow)}
        searchOpen={searchOpen}
      />
    );
  }
  // Home with no answer (or a failed fetch) draws nothing: no claim.
  if (!away && !shown) return null;
  if (!phone) return <TodayStrip light={shown} label={away ? `Today at ${origin.baseName}` : 'Today'} />;
  return (
    <TodayPhone
      light={shown}
      away={away}
      awayName={origin?.baseName}
      open={popoverOpen}
      onOpenChange={onPopoverOpenChange}
      onAnotherPlace={onOpenSearch}
      buttonRef={buttonRef}
      searchOpen={searchOpen}
    />
  );
}

MastheadToday.propTypes = {
  light: PropTypes.shape({}),
  awayLight: PropTypes.shape({}),
  origin: PropTypes.shape({
    name: PropTypes.string.isRequired,
    baseName: PropTypes.string.isRequired,
  }),
  homePlace: PropTypes.string,
  phone: PropTypes.bool,
  popoverOpen: PropTypes.bool.isRequired,
  onPopoverOpenChange: PropTypes.func.isRequired,
  onOpenSearch: PropTypes.func,
  onSetPostcode: PropTypes.func.isRequired,
  searchOpen: PropTypes.bool,
  fallbackFocus: PropTypes.func,
};
