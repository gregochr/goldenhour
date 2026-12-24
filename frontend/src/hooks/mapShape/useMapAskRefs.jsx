import { useId, useMemo, useRef, useState } from 'react';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapAskRefs({ scopeOut }) {
  const { ownCameraMoveRef } = scopeOut;
  /**
   * The end of the Ask camera's own latest move (a `Date.now()` stamp), shared between the camera
   * (writes it) and the peek sheet's map-touch listener (reads it) — see `SheetDismissOnMapTouch`.
   */
  const askMoveClockRef = useRef(0);
  const tideUpsellMoveClocks = useMemo(() => [askMoveClockRef, ownCameraMoveRef], [ownCameraMoveRef]);
  /** The tide upsell popover's root (the outside-press root), and the element focus returns to when it closes. */
  const tideUpsellRootRef = useRef(null);
  const tideUpsellOpenerRef = useRef(null);
  const tideUpsellId = useId();
  /** The Ask peek button — the sheet's other focus-return routes fall back to it (S1: never while minimised). */
  const askButtonRef = useRef(null);
  /** Which refusal the open Ask section last showed — read by the Ask button, written by the Ask body (`unseenRefusal`). */
  const [askSeenError, setAskSeenError] = useState(null);
  /**
   * The minimised line's Layers door (`phone-pick-callout-plan.md` §3 P2). While an answer is minimised
   * the four peek buttons are not drawn, so it is where focus returns when Layers, Regions or Filters
   * close back onto the line, and the sheet's rescue target when the buttons unmount holding focus.
   */
  const askDoorRef = useRef(null);

  return {
    askButtonRef, askDoorRef, askMoveClockRef, askSeenError, setAskSeenError, tideUpsellId, tideUpsellMoveClocks,
    tideUpsellOpenerRef, tideUpsellRootRef,
  };
}