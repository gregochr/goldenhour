/**
 * A Leaflet with a working `L.Control` and `L.DomEvent`, and the document-attached corner container the `⌂` control
 * portals into, for the `MapView` suites that query it. Import it before `MapView`.
 */
import { vi } from 'vitest';

/** `el` is what a suite's fake map carries as `_corner`. */
export const corner = { el: null };

/** Attaches the corner container; pair with {@link removeCorner}. */
export function mountCorner() {
  corner.el = document.createElement('div');
  corner.el.className = 'leaflet-bottom leaflet-right';
  document.body.appendChild(corner.el);
}
export const removeCorner = () => corner.el.remove();

vi.mock('leaflet', () => {
  const icon = () => ({});
  const divIcon = (options) => ({ options });
  const point = (x, y) => ({ x, y });

  class Control {
    constructor(options = {}) { this.options = options; }

    addTo(map) {
      this._container = this.onAdd(map);
      this._container.classList.add('leaflet-control');
      map._corner.appendChild(this._container);
      return this;
    }

    remove() {
      this._container?.remove();
      return this;
    }
  }

  const DomEvent = {
    disableClickPropagation: () => {},
    disableScrollPropagation: () => {},
  };
  const latLngBounds = (points) => ({ points });
  const svg = (options) => ({ options });
  const L = { icon, divIcon, point, Control, DomEvent, latLngBounds, svg };
  return { default: L, ...L };
});
vi.mock('leaflet/dist/leaflet.css', () => ({}));
