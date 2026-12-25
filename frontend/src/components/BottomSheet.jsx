import React, { useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import useDialogFocus from '../hooks/useDialogFocus.js';
import useBackLayer from '../hooks/useBackLayer.js';
import useVisualViewportHeight from '../hooks/useVisualViewportHeight.js';
import CloseButton from './shared/CloseButton.jsx';

/** What a tall sheet leaves above itself, so the page behind it still reads as a page (design: 24px). */
const TALL_TOP_MARGIN = 24;

/** How many sheets currently hold the body scroll lock, and what `overflow` was before the first. */
let scrollLocks = 0;
let overflowBeforeLock = '';

/**
 * Locks body scroll, reference-counted: with two sheets closing in one commit the second cleanup
 * used to restore the FIRST sheet's `hidden`, leaving the page unscrollable.
 *
 * @returns {Function} releases this lock
 */
function lockBodyScroll() {
  if (scrollLocks === 0) {
    overflowBeforeLock = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  scrollLocks += 1;
  return () => {
    scrollLocks -= 1;
    if (scrollLocks === 0) document.body.style.overflow = overflowBeforeLock;
  };
}

/**
 * Escape, only as the topmost dialog. DOM order is paint order here (see `closeOnEscape`), so a sheet that is
 * not last in the document is under another one and must not answer the press. A layout effect so the listener
 * is live before paint: see the same effect in shared/Modal.jsx.
 *
 * @param {boolean} open - whether the sheet is on screen
 * @param {boolean} closeOnEscape - whether the caller opted in
 * @param {Function} onClose - what Escape calls
 * @param {{current: ?Element}} dialogRef - the sheet's own dialog node
 */
function useTopmostEscape(open, closeOnEscape, onClose, dialogRef) {
  useLayoutEffect(() => {
    if (!open || !closeOnEscape) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      const dialogs = document.querySelectorAll('[role="dialog"]');
      if (dialogs[dialogs.length - 1] !== dialogRef.current) return;
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, closeOnEscape, onClose, dialogRef]);
}

/**
 * The sheet's size: the dialog's own style, and the height the scroller takes its chrome from.
 *
 * <p>The tall sheet lifts by `bottomInset` and gives that much of its own home-indicator padding back: the
 * keyboard covers the indicator zone once the lift reaches `--safe-b`, and padding kept on top of a lifted
 * sheet would float the input row that far above the keyboard. Continuous (a clamp, not a switch at 0),
 * because iOS's toolbar animation can report an inset of a pixel or two with no keyboard up, and a switch
 * would strip the whole padding then.
 *
 * @param {boolean} tall - whether this is the tall sheet
 * @param {{height: number, bottomInset: number}} viewport - the visual viewport (read by the tall sheet only)
 * @returns {{sheetStyle: object, scrollerMax: string}}
 */
function sheetGeometry(tall, viewport) {
  if (!tall) return { sheetStyle: { zIndex: 10000, maxHeight: '60vh' }, scrollerMax: '60vh' };
  const tallHeight = Math.max(0, viewport.height - TALL_TOP_MARGIN);
  return {
    sheetStyle: {
      zIndex: 10000,
      height: tallHeight,
      maxHeight: tallHeight,
      bottom: viewport.bottomInset,
      paddingBottom: `max(0px, calc(var(--safe-b) - ${viewport.bottomInset}px))`,
    },
    scrollerMax: `${tallHeight}px`,
  };
}

/**
 * Everything between the ✕ and the footer: the close button's strip, the fixed header and the scroller. A
 * fragment, so each stays a direct child of the dialog.
 *
 * @param {object} props
 * @param {boolean} props.reserveCloseStrip - see the sheet's own prop
 * @param {React.ReactNode} props.header - see the sheet's own prop
 * @param {boolean} props.flush - see the sheet's own prop
 * @param {string} props.scrollerMax - the sheet's height, as a CSS length
 * @param {React.ReactNode} props.children - the scrolling content
 */
function SheetScroller({
  reserveCloseStrip, header, flush, scrollerMax, children,
}) {
  const chrome = reserveCloseStrip ? 64 : 40;
  return (
    <>
      {/* The close button's own band, held OUTSIDE the scroll container — see `reserveCloseStrip`.
          `aria-hidden` because it is geometry: the button it clears is a real sibling above. */}
      {/* `shrink-0`: in the tall sheet (a flex column) an empty item has no minimum size, and a long
          answer would squeeze this strip and slide the scroller up under the button. */}
      {reserveCloseStrip && <div aria-hidden="true" data-testid="bottom-sheet-strip" className="h-6 shrink-0" />}

      {header && (
        <div data-testid="bottom-sheet-header" className="shrink-0 px-4 pb-2 pr-12">{header}</div>
      )}

      {/* Scrollable content */}
      {/* `- var(--safe-b)`: the outer sheet is `60vh` INCLUDING its new safe padding, so this
          budget has to give the same ground back or the scroll viewport overruns the padding box
          and ends inside the home-indicator zone. Resting text cleared it either way via `pb-6`,
          which is luck rather than design — this makes it the padding's job. The strip above is
          subtracted for the same reason — it is 24px the scroller no longer has. */}
      <div data-testid="bottom-sheet-scroller"
           className="overflow-y-auto px-4 pb-6"
           data-flush={flush ? '' : undefined}
           style={{ maxHeight: `calc(${scrollerMax} - ${chrome}px - var(--safe-b))` }}>
        {children}
      </div>
    </>
  );
}

SheetScroller.propTypes = {
  reserveCloseStrip: PropTypes.bool.isRequired,
  header: PropTypes.node,
  flush: PropTypes.bool.isRequired,
  scrollerMax: PropTypes.string.isRequired,
  children: PropTypes.node,
};

/**
 * Mobile bottom sheet overlay. Slides up from the bottom of the viewport
 * with a semi-transparent backdrop. Tap the backdrop or close button to dismiss.
 *
 * <p>Full-bleed (`left-0 right-0`), not the design bundle's own `left/right: 10px` inset —
 * map-tab-v2-plan.md §3 P12's Filters/Regions phone sheets keep this component exactly as every
 * other caller already has it, trading the bundle's literal pixel spec for one shared layout every
 * `BottomSheet` in the app already agrees on, rather than growing a second, inset-only variant.
 *
 * @param {object} props
 * @param {boolean} props.open - Whether the sheet is visible.
 * @param {function} props.onClose - Called when the user dismisses the sheet.
 * @param {string} [props.label] - The sheet's accessible name.
 * @param {boolean} [props.modal] - ARIA SEMANTICS ONLY — whether this sheet claims modality
 *        (`aria-modal="true"`). Defaults to `true`, unchanged for every existing caller. Pass
 *        `false` for a sheet that is standing in for a DISCLOSURE widget rather than a dialog —
 *        map-tab-v2-plan.md §3 P12's phone Filters/Regions menus, which are `FiltersPopover`/
 *        `RegionsJump`'s own popovers on desktop (no `aria-modal` there either). Focus is never
 *        trapped either way — `useDialogFocus` below is focus-in-and-restore, not containment, the
 *        app-wide rule `useDialogFocus`'s own class doc records. ⚠️ Every OTHER behaviour of this
 *        component is unaffected by `modal` and stays sheet-standard regardless: the full-viewport
 *        backdrop still catches every pointer event behind it and still dismisses on tap, and body
 *        scroll still locks while the sheet is open. That is a deliberate choice for a phone sheet
 *        standing over a pannable map — a `false` disclosure widget that let the map underneath pan
 *        or scroll through its own backdrop would be new behaviour, not a straight `aria-modal`
 *        swap, and is out of this prop's scope entirely.
 * @param {boolean} [props.reserveCloseStrip] - Keep the close button's own band clear of scrolling
 *        content. ⚠️ The button is `absolute` on the SHEET (y 8→40px) while the content below is a
 *        SCROLL CONTAINER starting at y 16px, so its top 24px sits under the button permanently —
 *        and padding inside the scroller does NOT fix it, because a scroll container's own padding
 *        scrolls away with its content. Any content the row at the top of the scrollport puts under
 *        the button is obscured and its taps taken, at every scroll position but one. Opt in and a
 *        spacer is rendered BETWEEN the handle and the scroller, with the scroll budget shortened to
 *        match, so the scrollport begins below the button and nothing can ever reach it. Off by
 *        default: every existing caller keeps its exact geometry, and whether a caller needs this
 *        turns on its ROW SHAPE, not on its width — measured at 390×844, the controls in both map
 *        sheets overlap the button horizontally by 16px, yet only the Regions list collides, because
 *        its rows are a grid with a flush-right last track while the Filters rows are columns led by
 *        a left-aligned label. See `index.css`'s `.wf-jump-sheet` note for the figures.
 * @param {'default'|'tall'} [props.size] - `'default'` is the 60vh sheet every existing caller has,
 *        untouched. `'tall'` is Ask PhotoCast's (plan §1 #13): the sheet is the visual viewport's height
 *        minus 24px, always (not a maximum — an input at its foot has to BE at the foot), and follows
 *        {@link useVisualViewportHeight} so an on-screen keyboard shortens it and lifts it clear.
 *        ⚠️ Both 60vh sites change together: the sheet's own `maxHeight` AND the budget the scroller
 *        subtracts its chrome from — changing only the first leaves a 60vh scroller inside a tall
 *        sheet. (That budget is also what `safeAreas.test.jsx` scans for a missing safe-area term,
 *        and why this note does not spell it as a literal.)
 * @param {boolean} [props.closeOnEscape] - Close on Escape, only while this is the TOPMOST dialog in
 *        the document (the last `role="dialog"` in DOM order — sheets portal to the end of `<body>`
 *        and every one paints at the same z-index, so DOM order is paint order). Off by default: no
 *        existing caller has ever closed on Escape, and the Map's phone sheets stand in for popovers
 *        whose own Escape rules would then answer a press twice.
 * @param {React.ReactNode} [props.footer] - A node held BELOW the scroller and outside it, for a
 *        control that must stay put while the content scrolls (Ask's input row). Rendered only when
 *        given: without it nothing is added to the sheet.
 * @param {React.ReactNode} [props.header] - A node held ABOVE the scroller and outside it, so a title and
 *        status stay put while the body scrolls, and clear of the close button (padded on the right).
 *        Rendered only when given: without it nothing is added. Meant for the `'tall'` sheet, whose flex
 *        column gives the scroller whatever height the header and footer leave.
 * @param {boolean} [props.flush] - For content that scrolls itself (the guide's iframe): the scroller keeps
 *        its box but loses its padding and its own overflow, and becomes a flex column so one child can
 *        fill it (`index.css`, off the `data-flush` attribute). Meant for the `'tall'` sheet. Off by
 *        default: every existing caller keeps its exact geometry.
 * @param {React.ReactNode} props.children - Content rendered inside the sheet.
 * @param {?Function} [props.restoreFallback] - forwarded to `useDialogFocus`'s own option of the
 *        same name (map-mobile-sheet-plan.md §3 M2 task 6): where to send focus on close when the
 *        element that opened this sheet can no longer take it back — the phone Layers section's
 *        Regions/Filters rows unmount themselves the instant `RegionsJump`/`FiltersPopover` open,
 *        since the peek body tears down whenever `openMapMenu` leaves `'peek:lay'` (a Codex finding
 *        on the plan's M0). Omit for every other caller, unchanged.
 * @param {string} [props.describedBy] - The id of an element inside the sheet that describes it (`aria-describedby`).
 * @param {'close'|'cancel'|'block'} [props.back] - Opt in to the Back button (see
 *        `utils/dialogHistory.js`) while the sheet is open: `close` and `cancel` run `onClose` on Back,
 *        `block` absorbs it. Omitted: no history call and no registration, byte-identical to before.
 */
export default function BottomSheet({
  open, onClose, label = 'Details', modal = true, reserveCloseStrip = false, restoreFallback = null,
  size = 'default', closeOnEscape = false, back, footer = null, header = null, flush = false, describedBy,
  children,
}) {
  const tall = size === 'tall';
  // Prevent body scroll while open
  useEffect(() => {
    if (!open) return;
    return lockBodyScroll();
  }, [open]);

  useBackLayer({ open: open && back !== undefined, onBack: onClose, mode: back });

  // Gated on `open`, unlike Modal's — this component returns null rather than unmounting, so the
  // hook has to be told when the sheet is actually on screen.
  const dialogRef = useDialogFocus(open, { restoreFallback });

  // Followed only by a tall sheet that is on screen: every other sheet subscribes to nothing.
  const viewport = useVisualViewportHeight(tall && open);

  useTopmostEscape(open, closeOnEscape, onClose, dialogRef);

  if (!open) return null;

  const { sheetStyle, scrollerMax } = sheetGeometry(tall, viewport);

  return createPortal(
    <div data-testid="bottom-sheet-root">
      {/* Backdrop: a pointer-only dismissal surface (hidden from assistive tech, not focusable). The keyboard's
          route is the ✕ below, and Escape when `closeOnEscape` is set, as `MapScreen`'s scrim has it. */}
      <div
        data-testid="bottom-sheet-overlay"
        className="app-scrim fixed inset-0"
        style={{ zIndex: 9999 }}
        aria-hidden="true"
        onClick={onClose}
      />

      {/* Sheet */}
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal={modal ? 'true' : undefined}
        // Named at last. A role="dialog" with no accessible name announces as "dialog" and nothing
        // else, so a screen-reader user was told something had opened but not what.
        aria-label={label}
        aria-describedby={describedBy}
        data-testid="bottom-sheet"
        // `left-0 right-0` is gone in favour of `app-safe-sheet`, which owns `left`/`right`/
        // `padding-bottom` together — see index.css for why the sides are inset while the foot is
        // padded. Identical to the old `left-0 right-0 bottom-0` on any device reporting no insets.
        //
        // ⚠️ Removed as HYGIENE, not because it would have won. Measured in Chromium against the
        // built stylesheet with the insets substituted for real values (47px sides): the sheet's
        // `left`/`right` resolve to 47px WITH `left-0 right-0` still on the element. Tailwind v4
        // emits its utilities into a cascade layer and these rules are unlayered, so they beat
        // every utility regardless of specificity or source order. What a left-behind `left-0`
        // would be is a declaration that never applies — markup telling a reader the sheet is
        // pinned to the viewport edges when it is not.
        className="app-safe-sheet fixed bottom-0 rounded-t-2xl bg-surface border-t border-line animate-slide-up focus:outline-none"
        // The tall sheet's flex column is index.css's, off this attribute: the class string above is
        // the one `formFieldFocusRules.test.js` reads for this exempt dialog root, and a template
        // literal here would stop it being a plain literal.
        data-size={tall ? 'tall' : undefined}
        style={sheetStyle}
      >
        {/* Drag handle */}
        <div className="flex justify-center pt-2 pb-1">
          <div className="w-10 h-1 rounded-full bg-line" />
        </div>

        {/* Close button */}
        <CloseButton
          label={`Close ${label}`}
          escape={closeOnEscape}
          testId="bottom-sheet-close"
          className="wf-sheet-close"
          onClick={onClose}
        />

        <SheetScroller
          reserveCloseStrip={reserveCloseStrip}
          header={header}
          flush={flush}
          scrollerMax={scrollerMax}
        >
          {children}
        </SheetScroller>
        {footer}
      </div>
    </div>,
    document.body,
  );
}

BottomSheet.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  label: PropTypes.string,
  modal: PropTypes.bool,
  reserveCloseStrip: PropTypes.bool,
  restoreFallback: PropTypes.func,
  size: PropTypes.oneOf(['default', 'tall']),
  closeOnEscape: PropTypes.bool,
  back: PropTypes.oneOf(['close', 'cancel', 'block']),
  footer: PropTypes.node,
  header: PropTypes.node,
  flush: PropTypes.bool,
  describedBy: PropTypes.string,
  children: PropTypes.node,
};
