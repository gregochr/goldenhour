import { useLayoutEffect, useRef, useState } from 'react';
import { isFocusOrphaned } from '../utils/settingsLanding.js';

/**
 * Where focus goes when a step of the Settings dialog removes the control the reader pressed.
 *
 * <p>Five of the dialog's steps take the focused control away: a save that lands removes its own
 * Save button with the lookup result it sat in; the drive-time refresh swaps the whole body for a
 * spinner, then the spinner for a result — or, when it fails, back for the body; and "Back to
 * settings" swaps the result for the body. Each left focus on `<body>` INSIDE an open dialog — the
 * next Tab walked the page behind the backdrop, and a screen reader lost its place. So each such
 * step names where the reader lands instead, and the effect moves them there once the new content is
 * in the DOM.
 *
 * <p>⚠️ Only when focus has actually been orphaned — `<body>`, the document, or the dialog's own
 * root — never when the reader has moved on: a Tab to the radius slider while a save is still in
 * flight is a choice, and the save landing must not take it back. That is `Modal`'s rule for a
 * dialog that stays open — "a reader who Tabbed out into the page while the top layer was up has
 * chosen where they are" — widened to the document, where `Modal` records a lost focus measured
 * landing, and to the dialog's root, where its opening frame or a press on blank space leaves a
 * reader: a container, not a place to work from. It is deliberately NOT `useDialogFocus`'s close
 * rule, which also pulls a reader back from outside a layer still claiming modality. That rule is
 * for a dialog being destroyed; here the layer claiming modality is this dialog, still open.
 *
 * <p>A request is a list, not one target, because a target can be absent from the content it expects
 * (no "last calculated" line without a timestamp) or refuse the focus; the dialog's own root is the
 * last resort, which is where an open would have put them.
 *
 * @returns {{viewRef: {current: Element|null}, setFocusRequest: Function}} `viewRef` goes on the
 *   first element of whichever view is showing — the settings body, the spinner, the result — so the
 *   effect can find the dialog root without `Modal` handing out its ref; `setFocusRequest` takes the
 *   list of refs to try, in order
 */
export default function useFocusLanding() {
  const [focusRequest, setFocusRequest] = useState(null);
  const viewRef = useRef(null);
  // Layout, not passive: the removal and the landing then happen in one task, so there is no frame
  // in which a keypress reaches `<body>`. Pinned by "lands the reader in the same commit that
  // removes the Save button": the page's own layout effect in that commit runs after this one and
  // already sees the landing, which a passive effect here would not yet have made.
  useLayoutEffect(() => {
    if (!focusRequest) return;
    const dialog = viewRef.current?.closest('[role="dialog"]') ?? null;
    if (!isFocusOrphaned(dialog)) return;
    for (const ref of focusRequest) {
      const el = ref.current;
      if (!el) continue;
      el.focus();
      // Confirmed, not assumed: `focus()` is a silent no-op on a disabled control.
      if (document.activeElement === el) return;
    }
    dialog?.focus();
  }, [focusRequest]);
  return { viewRef, setFocusRequest };
}
