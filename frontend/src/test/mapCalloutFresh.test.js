import { describe, it, expect, beforeEach, vi } from 'vitest';

/** A journey with no walk recorded unless one is named. */
const trip = (driveMinutes, walkMinutes = null) => ({ driveMinutes, walkMinutes });

// Loaded afresh in each test so the module-level dock-width and event-word tables are evaluated during a test.
let ASK_DOCK_WIDTHS;
let PLACE_PANEL_MAX_WIDTH;
let PLACE_BESIDE_MIN_MAP;
let placePanelBesideAsk;
let placePanelPan;
let calloutFacts;
let SETUP_MINUTES;

beforeEach(async () => {
  vi.resetModules();
  ({
    ASK_DOCK_WIDTHS, PLACE_PANEL_MAX_WIDTH, PLACE_BESIDE_MIN_MAP, placePanelBesideAsk, placePanelPan, calloutFacts,
  } = await import('../utils/mapCallout.js'));
  ({ SETUP_MINUTES } = await import('../utils/leaveBy.js'));
});

describe('placePanelBesideAsk — which dock the place panel sits beside', () => {
  it('holds the Ask dock width of each docked band', () => {
    expect(ASK_DOCK_WIDTHS).toEqual({ desktop: 360, wide: 380 });
  });

  it('leaves the map 900px less the dock and the panel, so the wide dock needs 20px more viewport', () => {
    const desktopEdge = PLACE_BESIDE_MIN_MAP + PLACE_PANEL_MAX_WIDTH + 360;
    expect(placePanelBesideAsk({ viewportWidth: desktopEdge, band: 'desktop' })).toBe(true);
    expect(placePanelBesideAsk({ viewportWidth: desktopEdge - 1, band: 'desktop' })).toBe(false);
    expect(placePanelBesideAsk({ viewportWidth: desktopEdge, band: 'wide' })).toBe(false);
    expect(placePanelBesideAsk({ viewportWidth: desktopEdge + 20, band: 'wide' })).toBe(true);
  });

  it('is never beside with no dock, however wide the map is known to be', () => {
    expect(placePanelBesideAsk({ viewportWidth: 4000, band: null, mapWidth: 3000 })).toBe(false);
    expect(placePanelBesideAsk({ viewportWidth: 4000, band: 'tablet', mapWidth: 3000 })).toBe(false);
  });
});

describe('placePanelPan — a place under a control, inside the clear area', () => {
  const size = { x: 1000, y: 800 };
  const obstacle = {
    left: 100, top: 100, right: 200, bottom: 200,
  };
  // The clear area is 10..690 across (the 300px panel on the right) and 10..790 down; the control is inflated by 5px.
  const pan = (x, y) => placePanelPan({
    point: { x, y }, size, panelWidth: 300, obstacles: [obstacle], edge: 10, obstacleMargin: 5,
  });

  it('pans for a place on any edge of the control\'s inflated box', () => {
    expect(pan(95, 150)).not.toBeNull();
    expect(pan(205, 150)).not.toBeNull();
    expect(pan(150, 95)).not.toBeNull();
    expect(pan(150, 205)).not.toBeNull();
    expect(pan(150, 150)).toEqual([150 - 350, 150 - 400]);
  });

  it('leaves the map where it is for a place just clear of the control on each side', () => {
    expect(pan(94.9, 150)).toBeNull();
    expect(pan(205.1, 150)).toBeNull();
    expect(pan(150, 94.9)).toBeNull();
    expect(pan(150, 205.1)).toBeNull();
  });

  it('leaves the map where it is for a place level with the control but far to its right, or far above it', () => {
    expect(pan(400, 150)).toBeNull();
    expect(pan(150, 50)).toBeNull();
  });

  it('takes no obstacle list at all', () => {
    expect(placePanelPan({ point: { x: 150, y: 150 }, size, panelWidth: 300, obstacles: null })).toBeNull();
  });
});

describe('calloutFacts — the event the leave-by fact names', () => {
  const leave = (eventType) => calloutFacts({
    journey: trip(47), distanceMiles: 25, eventTimeIso: '2026-06-15T03:52:00Z', eventType,
  }).find((fact) => fact.key === 'leave');

  it('names a sunrise and a sunset by their own word', () => {
    expect(leave('SUNRISE')).toMatchObject({ arrive: '04:32', setupMinutes: SETUP_MINUTES, eventWord: 'sunrise' });
    expect(leave('SUNSET')).toMatchObject({ arrive: '04:32', setupMinutes: SETUP_MINUTES, eventWord: 'sunset' });
  });

  it('adds no arrival for any other kind of window', () => {
    expect(leave('ASTRO')).not.toHaveProperty('arrive');
  });
});
