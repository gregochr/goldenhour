import React from 'react';
import { vi } from 'vitest';

/**
 * The module stand-ins for `AppMapHandoffs.test.jsx` (shell-app-split-plan.md, step A8), behind factory functions the
 * suite calls from its `vi.mock` lines, so the suite names what it replaces and nothing else. Nothing here imports a
 * module the suite mocks: `appMapHandoffsHarness.jsx` holds the fixtures and the priming that do.
 */

/** What the shell and the Map pane were last handed, and what `doorFromTrigger` was last asked to resolve. */
export const seen = { shell: null, pane: null, doorCtx: [] };

/** `utils/mapChunk.js`: the pane is a stand-in that records its props. */
export const mapChunkMock = () => ({
  loadMapChunk: () => Promise.resolve({
    default: function PaneStub(props) {
      seen.pane = props;
      return <div data-testid="pane-stub" />;
    },
  }),
  preloadMapChunk: vi.fn(),
});

/** `utils/mapDoor.js`: the real module, with `doorFromTrigger` recording the context it was resolved against. */
export const mapDoorMock = (actual) => ({
  ...actual,
  doorFromTrigger: (trigger, ctx) => {
    seen.doorCtx.push(ctx);
    return actual.doorFromTrigger(trigger, ctx);
  },
});

/** `components/WindowFirstShell.jsx`: records its props and draws the pane it was handed. */
export const shellMock = () => ({
  default: function ShellStub(props) {
    seen.shell = props;
    return <div data-testid="shell-stub">{props.mapPane}</div>;
  },
});

/** A module of API functions that return nothing until a test says so. */
export const apiMock = (...names) => Object.fromEntries(names.map((name) => [name, vi.fn()]));

/** The aurora module: the three the banner's status needs, and the two its card asks for, which return no rows. */
export const auroraApiMock = () => ({
  ...apiMock('getAuroraNights', 'getAuroraStatus', 'getAuroraAlert'),
  getAuroraLocations: vi.fn(() => Promise.resolve([])),
  getAuroraForecastResults: vi.fn(() => Promise.resolve([])),
});
