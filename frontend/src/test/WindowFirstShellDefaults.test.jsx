/**
 * The shell's defaulted props as its children see them: a prop left out and a prop passed as `undefined` both take the
 * default, and an explicit value is passed through. `App` passes `undefined` for what it does not know yet.
 * Pinned before the defaults moved into a table (shell-app-split-plan.md F2).
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { render, cleanup } from '@testing-library/react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { lensShellCtx } from './shellLensHarness.jsx';

const seen = vi.hoisted(() => ({ strip: null }));
vi.mock('../components/WindowFirstHeatStrip.jsx', () => ({ default: (props) => { seen.strip = props; return null; } }));

const STRIP = [{ key: '2026-08-08:SUNSET', date: '2026-08-08', targetType: 'SUNSET' }];
const draw = (extra) => {
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue({ ...lensShellCtx(), heatStripCards: STRIP });
  return render(<WindowFirstShell onOpenSettings={vi.fn()} onSignOut={vi.fn()} locations={[]} {...extra} />);
};
const strip = () => vi.waitFor(() => { expect(seen.strip).not.toBeNull(); return seen.strip; });

/** Every prop the shell's signature defaults. */
const DEFAULTED = [
  'operationsOpen', 'onOpenOperations', 'onCloseOperations', 'healthDot', 'healthStatusLine', 'homeCoords',
  'onScreenChange', 'mapHandoff', 'onOpenMapTab', 'settingsOpen', 'forecastDates', 'registerCloseDialogs', 'onFindOnMap',
  'onFindOpenChange', 'registerOpenMap', 'loadMapRoute', 'onLoadMapRouteHandled', 'placesHintDue',
  'onDismissPlacesHint', 'onSettlePlacesHint',
];

beforeEach(() => { window.history.replaceState(null, '', '/'); });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  seen.strip = null;
});

describe('WindowFirstShell — defaulted props', () => {
  it.each([['left out', {}], ['passed as undefined', { homeCoords: undefined }], ['passed as null', { homeCoords: null }]])(
    'hands the heat strip a null home when homeCoords is %s',
    async (_how, extra) => {
      draw(extra);
      expect((await strip()).homeCoords).toBeNull();
    },
  );

  it('passes an explicit home through', async () => {
    const home = { lat: 54.9, lon: -1.6 };
    draw({ homeCoords: home });
    expect((await strip()).homeCoords).toBe(home);
  });

  it('draws the same screen with every defaulted prop left out or passed as undefined', async () => {
    const markup = async (extra) => {
      seen.strip = null;
      const view = draw(extra);
      await strip();
      // `useId` numbers each mount afresh, which is not part of what is drawn.
      const html = view.container.innerHTML.replace(/_r_[0-9a-z]+_/g, '_r_');
      view.unmount();
      return html;
    };
    const omitted = await markup({});

    expect(await markup(Object.fromEntries(DEFAULTED.map((name) => [name, undefined])))).toBe(omitted);
  });
});
