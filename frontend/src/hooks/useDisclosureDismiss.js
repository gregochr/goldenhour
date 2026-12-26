import { useRef } from 'react';

/**
 * The keyboard and focus contract of a non-modal popover behind a disclosure button (the masthead's menu and light, the
 * phone lens's choices): closed by Escape, with focus back on the button, and by focus leaving the wrapper for another
 * control. A null {@code relatedTarget} is ignored: Safari gives one for a tap on dead space, which the caller's catcher
 * handles.
 *
 * <p>Put {@code wrapRef}, {@code onKeyDown} and {@code onBlur} on the element that holds both button and popover.
 *
 * @param {{current: ?HTMLElement}} buttonRef the disclosure button
 * @param {boolean} open whether the popover is open
 * @param {(open: boolean) => void} onOpenChange called to close it
 */
export default function useDisclosureDismiss(buttonRef, open, onOpenChange) {
  const wrapRef = useRef(null);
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
  return { wrapRef, close, onKeyDown, onBlur };
}
