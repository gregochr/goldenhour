/**
 * Whether this pane is not on screen — detached, or inside a hidden tab panel.
 *
 * <p>⚠️ <b>The Map pane is never unmounted, only hidden.</b> `WindowFirstShell` renders every
 * opened tab's panel and sets `hidden={effectiveTab !== tab.id}` on it, so a pane the reader
 * navigated away from is still mounted, still holding state, and still running any `document`
 * listener it registered. `WindowControl`'s own class doc states this hazard as its reason for
 * refusing a document listener. The one reader left is the drilldown-close focus restore, which must
 * not pull focus onto a pane the reader cannot see.
 *
 * <p>The `hidden` ATTRIBUTE rather than a computed style or a Tailwind class name: it is what the
 * shell actually sets, it is what `role="tabpanel"` semantics require, and an attribute selector is
 * one of the few visibility questions jsdom can answer — so the rule is testable rather than a
 * browser-only claim.
 *
 * @param {?Element} paneRoot this pane's root node
 * @returns {boolean}
 */
export function paneIsOffScreen(paneRoot) {
  return !paneRoot || !paneRoot.isConnected || Boolean(paneRoot.closest('[hidden]'));
}
