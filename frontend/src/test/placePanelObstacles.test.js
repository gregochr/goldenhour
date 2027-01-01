import { describe, it, expect, afterEach } from 'vitest';
import { controlObstacles } from '../utils/placePanelObstacles.js';

/** An element whose box is fixed: jsdom lays nothing out. */
function boxed(tag, left, top, width, height) {
  const el = document.createElement(tag);
  el.getBoundingClientRect = () => ({
    left, top, width, height, right: left + width, bottom: top + height,
  });
  return el;
}

/** A map container at (10, 20) inside a chrome root. */
function chrome() {
  const root = document.createElement('div');
  const container = boxed('div', 10, 20, 800, 500);
  root.append(container);
  // In the document: a detached element has no computed style, and the toast's offset is read from it.
  document.body.append(root);
  return { root, container };
}

/** A box of the given size inside the parent, marked as one of the chrome's controls. */
function put(parent, testid, [left, top, width, height]) {
  const el = boxed('div', left, top, width, height);
  el.dataset.testid = testid;
  parent.append(el);
  return el;
}

/** The scored toast as it declares itself, with the stylesheet's resting offset (jsdom loads no `map.css`). */
function toast(parent, box, value = 'toast') {
  const el = put(parent, 'photocast-scored-legend', box);
  el.dataset.mapObstacle = value;
  el.style.setProperty('--wf-toast-rest-right', '54px');
  return el;
}

const SIZE = { x: 800, y: 500 };
const PANEL = 384;

describe('controlObstacles', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('finds nothing around a map container that is in no chrome root', () => {
    const container = document.createElement('div');

    expect(controlObstacles(container, { x: 800, y: 500 }, 384)).toEqual([]);
  });

  it('keeps the top-left controls where they are, measured from the container', () => {
    const { root, container } = chrome();
    const topLeft = put(root, 'wf-map-chrome-tl', [0, 0, 0, 0]);
    put(topLeft, 'search', [22, 32, 100, 40]);
    put(root, 'wf-win-control', [30, 80, 200, 30]);
    const bottomLeft = put(root, 'wf-map-chrome-bl', [0, 0, 0, 0]);
    put(bottomLeft, 'key', [14, 420, 60, 50]);

    expect(controlObstacles(container, SIZE, PANEL)).toEqual([
      { left: 12, right: 112, top: 12, bottom: 52 },
      { left: 20, right: 220, top: 60, bottom: 90 },
      { left: 4, right: 64, top: 400, bottom: 450 },
    ]);
  });

  it('puts the right-hand controls where they will rest once the panel is open', () => {
    const { root, container } = chrome();
    toast(root, [700, 40, 50, 100]);
    const corner = boxed('div', 600, 460, 120, 30);
    corner.className = 'leaflet-bottom leaflet-right';
    container.append(corner);

    // The legend rests 54px in from the panel; Leaflet's corner rests against it.
    expect(controlObstacles(container, SIZE, PANEL)).toEqual([
      { left: 312, right: 362, top: 20, bottom: 120 },
      { left: 296, right: 416, top: 440, bottom: 470 },
    ]);
  });

  it.each([
    ['is a hairline across', 1, 40],
    ['is a hairline down', 40, 1],
  ])('ignores a control that %s, on either side', (_name, width, height) => {
    const { root, container } = chrome();
    toast(root, [700, 40, width, height]);
    put(root, 'wf-win-control', [30, 80, width, height]);

    expect(controlObstacles(container, SIZE, PANEL)).toEqual([]);
  });

  it('counts the toast once it has faded too: the pan is made while it can come back', () => {
    const { root, container } = chrome();
    toast(root, [700, 40, 50, 100], 'toast-faded');

    expect(controlObstacles(container, SIZE, PANEL)).toEqual([{ left: 312, right: 362, top: 20, bottom: 120 }]);
  });
});
