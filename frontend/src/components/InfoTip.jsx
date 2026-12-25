import React, { useState, useRef, useEffect, useCallback } from 'react';
import PropTypes from 'prop-types';

/** Card-variant classes for the accent-bordered mechanism tooltip (sentence-case heading + body). */
const CARD_CLASS = 'w-[min(272px,calc(100vw-2rem))] rounded-ctl border border-l-[3px] border-line '
  + 'bg-chip px-[13px] py-[11px] shadow-[0_16px_40px_color-mix(in_srgb,var(--color-shade)_60%,transparent)]';
const CARD_HEADING_CLASS = 'mb-1.5 block text-kicker font-semibold';
const CARD_BODY_CLASS = 'block whitespace-normal text-row leading-[1.52] text-ink-2';

/**
 * Whether the popover is open, and where it stands: beside its trigger, re-measured on every scroll and resize
 * while open, and closed by a press outside both.
 *
 * @param {'above'|'below'} position - preferred placement
 * @returns {{open: boolean, toggle: Function, triggerRef: object, popoverRef: object, popoverStyle: object}}
 */
function useTipPopover(position) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0 });
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);

  const computePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const GAP = 6;
    const popoverWidth = 320; // max-w-xs equivalent estimate; clamped below

    // Horizontal: align left edge of trigger, then clamp to viewport
    const rawLeft = rect.left;
    const clampedLeft = Math.min(
      Math.max(rawLeft, 8),
      globalThis.innerWidth - popoverWidth - 8,
    );

    const top = position === 'below'
      ? rect.bottom + GAP
      : rect.top - GAP; // bottom edge; subtract popover height after paint

    setCoords({ top, left: clampedLeft, above: position !== 'below', triggerBottom: rect.bottom, triggerTop: rect.top });
  }, [position]);

  useEffect(() => {
    if (!open) return;
    computePosition();

    function handleClickOutside(e) {
      if (
        triggerRef.current && !triggerRef.current.contains(e.target)
        && popoverRef.current && !popoverRef.current.contains(e.target)
      ) {
        setOpen(false);
      }
    }
    function handleScroll() { computePosition(); }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    globalThis.addEventListener('scroll', handleScroll, true);
    globalThis.addEventListener('resize', computePosition);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      globalThis.removeEventListener('scroll', handleScroll, true);
      globalThis.removeEventListener('resize', computePosition);
    };
  }, [open, computePosition]);

  // After paint, shift 'above' popover up by its own height
  const popoverStyle = coords.above
    ? { position: 'fixed', top: 'auto', bottom: globalThis.innerHeight - coords.triggerTop + 6, left: coords.left, zIndex: 9999 }
    : { position: 'fixed', top: coords.triggerBottom + 6, left: coords.left, zIndex: 9999 };

  const toggle = () => setOpen((prev) => !prev);
  return { open, toggle, triggerRef, popoverRef, popoverStyle };
}

/**
 * Tap/click-to-reveal info popover. Replaces hover-only title attributes
 * so the help text is accessible on touch devices.
 *
 * The popover uses `position: fixed` so it escapes any `overflow: hidden`
 * ancestor (e.g. collapsible filter panels).
 *
 * @param {object} props
 * @param {string} props.text - The help text to display.
 * @param {string} [props.className] - Optional extra classes on the wrapper.
 * @param {'above'|'below'} [props.position='above'] - Preferred placement.
 * @param {string} [props.heading] - Optional card heading; when set, renders the accent-card variant
 *   (sentence-case heading + body) instead of the plain popover.
 * @param {string} [props.accentColor] - Accent colour for the card heading, left border, and trigger.
 */
export default function InfoTip({
  text, className = '', position = 'above', heading = null, accentColor = null,
}) {
  const {
    open, toggle, triggerRef, popoverRef, popoverStyle,
  } = useTipPopover(position);

  return (
    <span ref={triggerRef} className={`relative inline-flex items-center ${className}`}>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); toggle(); }}
        style={accentColor ? { color: accentColor } : undefined}
        className={`relative inline-flex items-center justify-center w-4 h-4 rounded-full text-kicker leading-none font-bold border border-current transition-opacity cursor-pointer before:content-[''] before:absolute before:-inset-1 max-[639px]:before:-inset-y-[15px] ${accentColor ? 'opacity-80 hover:opacity-100' : 'opacity-50 hover:opacity-80'}`}
        aria-label="More info"
        data-testid="infotip-trigger"
      >
        i
      </button>
      {open && heading && (
        <span
          ref={popoverRef}
          role="presentation"
          className={CARD_CLASS}
          style={{
            ...popoverStyle,
            borderLeftColor: accentColor || 'var(--color-line)',
          }}
          data-testid="infotip-popover"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <span className={CARD_HEADING_CLASS} style={{ color: accentColor || 'var(--color-ink)' }}>
            {heading}
          </span>
          <span className={CARD_BODY_CLASS}>{text}</span>
        </span>
      )}
      {open && !heading && (
        <span
          ref={popoverRef}
          role="presentation"
          style={popoverStyle}
          className="w-max max-w-[min(24rem,calc(100vw-2rem))] px-2.5 py-1.5 text-xs rounded shadow-lg whitespace-pre-line bg-surface text-ink border border-line"
          data-testid="infotip-popover"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {text}
        </span>
      )}
    </span>
  );
}

InfoTip.propTypes = {
  text: PropTypes.string.isRequired,
  className: PropTypes.string,
  position: PropTypes.oneOf(['above', 'below']),
  heading: PropTypes.string,
  accentColor: PropTypes.string,
};
