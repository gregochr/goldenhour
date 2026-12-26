/** Whether focus is nowhere: on the page itself. */
const nowhere = () => !document.activeElement || document.activeElement === document.body
  || document.activeElement === document.documentElement;

/**
 * A ref callback for something that can leave the screen while it holds focus: once it has gone, focus is handed to a
 * stated place instead of falling to the page. Edge-triggered: it acts only when the element (or a child of it) had
 * focus as it was removed, and only while focus is still nowhere afterwards.
 *
 * <p>React runs a ref's clean-up before it removes the node, which is what lets this see that focus was inside. A
 * clean-up that runs for another reason (a new callback on a re-render) does nothing, as the node is still attached.
 *
 * @param {(node: HTMLElement) => (() => (HTMLElement|null|undefined))} prepare called while the node is still in the
 *   page; returns the function that finds where focus goes, called after the change is on screen
 * @returns {(node: HTMLElement|null) => (void|(() => void))}
 */
export default function focusHandoff(prepare) {
  return (node) => {
    if (!node) return undefined;
    return () => {
      if (!node.contains(document.activeElement)) return;
      const find = prepare(node);
      queueMicrotask(() => {
        if (!node.isConnected && nowhere()) find()?.focus({ preventScroll: true });
      });
    };
  };
}
