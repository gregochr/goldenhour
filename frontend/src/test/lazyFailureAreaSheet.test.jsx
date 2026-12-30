/** The area sheet's chunk fails to load: only that dialog fails, under the area's name, and it closes like any dialog. */
import React, { useRef, useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import ShellAreaSheet from '../components/shell/ShellAreaSheet.jsx';
import useShellBackLayers from '../hooks/useShellBackLayers.js';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import { CHUNK_GONE, expectFailedDialog, nextFrame, pressFocused } from './lazyFailureKit.js';

vi.mock('../components/AreaSheet.jsx', () => { throw new Error(CHUNK_GONE); });

const WALL = { id: 1, name: "Hadrian's Wall" };
const nothing = () => {};

/** The shell's wiring for the sheet: its state, its Back layer, and a chip (or Find button) that opens it. */
function Rig({ fromFind = false }) {
  const [areaSheet, setAreaSheet] = useState(null);
  const findRef = useRef(null);
  useShellBackLayers({ areaSheet, setAreaSheet, openSheetLayer: nothing, closeMap: nothing, setSearchSeed: nothing });
  return (
    <>
      <p data-testid="rest">The rest of the app</p>
      <button type="button" ref={findRef}>Find</button>
      {/* Opened from Find, the pressed row has gone with Find, so there is no opener left to return to. */}
      <button type="button" onClick={(e) => { if (fromFind) e.currentTarget.blur(); setAreaSheet(WALL); }}>Chip</button>
      {areaSheet && (
        <ShellAreaSheet
          areaSheet={areaSheet}
          setAreaSheet={setAreaSheet}
          areaSheetFallback={() => (fromFind ? findRef.current : null)}
          heatSpots={[]}
          heatStripCards={[]}
          hasMapDoor={false}
          canShowOnMap={false}
          areaFromFindRef={{ current: fromFind }}
          areaOpenerRef={{ current: null }}
          findButton={() => findRef.current}
          openPlaceOnMap={nothing}
          showAreaOnMap={nothing}
        />
      )}
    </>
  );
}

let browser;
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  browser = installBackBrowser();
});
afterEach(() => {
  cleanup();
  uninstallBackBrowser();
  vi.restoreAllMocks();
});

const chip = () => screen.getByRole('button', { name: 'Chip' });
const open = async () => {
  await pressFocused(chip());
  await expectFailedDialog("Hadrian's Wall");
};
const escape = () => act(async () => {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
});

describe('an area sheet chunk that fails to load', () => {
  it.each([
    ['its ✕', () => pressFocused(screen.getByRole('button', { name: "Close Hadrian's Wall" }))],
    ['Escape', escape],
    ['Back', async () => { await browser.settle(); await browser.back(); }],
  ])('leaves the rest of the app and closes on %s, returning focus to the chip', async (_label, close) => {
    render(<Rig />);
    await open();
    expect(screen.getByTestId('rest')).toBeInTheDocument();

    await close();

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(chip()).toHaveFocus());
    await nextFrame();
    await open();
  });

  it('returns focus to the Find button when the sheet came from Find and the pressed row has gone', async () => {
    render(<Rig fromFind />);
    await open();
    await escape();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Find' })).toHaveFocus());
  });
});
