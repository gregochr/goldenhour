import { vi } from 'vitest';

/**
 * Puts a chrome obstacle over a whole 800 x 500 frame, so the label layer's next placement pass can place nothing.
 *
 * @param {HTMLElement} wrap the node the map's container and chrome sit in
 * @param {HTMLElement} container the map's container
 */
export function coverTheFrame(wrap, container) {
  const group = wrap.appendChild(document.createElement('div'));
  group.setAttribute('data-testid', 'wf-map-chrome-tl');
  const chrome = group.appendChild(document.createElement('div'));
  vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 800, height: 500 });
  vi.spyOn(chrome, 'getBoundingClientRect').mockReturnValue({ left: -1000, top: -1000, width: 5000, height: 5000 });
}
