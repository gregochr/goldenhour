/**
 * What the docked place panel's pan must not leave a place under (`MapPlacePanel`, map-place-panel-plan.md K1).
 */

/**
 * The right-hand controls a selected place must not be left under, by the selector that finds each (queried from the
 * map's chrome root) and the {@code right} offset the stylesheet gives it BEFORE the panel opens. Leaflet's own corner
 * is queried from its container and has none. While the panel is open each sits {@code panelWidth} further left.
 */
const OBSTACLES = [['[data-testid="photocast-scored-legend"]', 54]];
/** The top-left chrome (the window control and what hangs under it): left-anchored, so it never shifts with the panel. */
const LEFT_OBSTACLES = [
  '[data-testid="wf-map-chrome-tl"] *', '[data-testid="wf-win-control"]', '[data-testid="wf-map-chrome-bl"] *',
];
const LEAFLET_CORNER_SELECTOR = '.leaflet-bottom.leaflet-right';

/**
 * The obstacle rects for {@link placePanelPan}: the right-hand controls, container-relative, at the position they
 * REST in once the panel is open. That is computed, never measured: a control's live rect is mid-slide for 350ms after
 * the panel opens (and a second place picked inside that window would read it half-way), so each rect takes its width
 * and its vertical extent from the live box (neither transitions) and its horizontal place from the stylesheet's own
 * {@code right} offset plus the panel's width.
 *
 * @param {HTMLElement} container the Leaflet container
 * @param {{x: number, y: number}} size the container's size
 * @param {number} panelWidth the panel's width, px
 * @returns {Array<{left: number, top: number, right: number, bottom: number}>}
 */
export function controlObstacles(container, size, panelWidth) {
  const parent = container.parentElement;
  const origin = container.getBoundingClientRect();
  const found = [
    ...OBSTACLES.flatMap(([selector, base]) => [...(parent ? parent.querySelectorAll(selector) : [])]
      .map((el) => [el, base])),
    ...[...container.querySelectorAll(LEAFLET_CORNER_SELECTOR)].map((el) => [el, 0]),
  ];
  const leftRects = LEFT_OBSTACLES.flatMap((selector) => [...(parent ? parent.querySelectorAll(selector) : [])])
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 1 && r.height > 1)
    .map((r) => ({
      left: r.left - origin.left, right: r.right - origin.left, top: r.top - origin.top, bottom: r.bottom - origin.top,
    }));
  const rightRects = found
    .map(([el, base]) => [el.getBoundingClientRect(), base])
    .filter(([r]) => r.width > 1 && r.height > 1)
    .map(([r, base]) => {
      const right = size.x - base - panelWidth;
      return {
        left: right - r.width, right, top: r.top - origin.top, bottom: r.bottom - origin.top,
      };
    });
  return [...rightRects, ...leftRects];
}
