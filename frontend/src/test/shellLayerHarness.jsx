/**
 * What the suites that open the shell's layers share (`WindowFirstShellCloseList`, `WindowFirstShellCloseEdges`): the
 * stand-ins for its dialogs, and the way a reader opens each one. Each suite declares its own `vi.mock` calls (they are
 * hoisted per file) and takes its factories from here:
 *
 * <pre>vi.mock('../components/PlanSearch.jsx', async () => (await import('./shellLayerHarness.jsx')).planSearchMock());</pre>
 */
import React from 'react';
import { vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { openMapView } from './shellMapDoor.js';
import { useMapList } from '../context/MapListContext.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';

/** The one area Find offers. */
export const AREA = { id: 8, name: 'North', locationIds: [42] };
/** What the stubbed Find was last handed. */
export const seen = { find: null };

export const almanacMock = () => ({
  getAlmanac: vi.fn(() => Promise.resolve({
    builtFor: '2026-10-05', bands: null, counts: null, conditions: [], entries: [],
  })),
  ALMANAC_DAYS: 90,
});
export const askApiMock = async (importOriginal) => ({
  ...(await importOriginal()), getReady: vi.fn(), ask: vi.fn(), getAskSettings: vi.fn(),
});
export const spotSheetMock = () => ({ default: () => <div role="dialog" data-testid="list-stub" /> });
export const planSearchMock = () => ({
  default: (props) => { seen.find = props; return <div role="dialog" data-testid="find-stub" />; },
});
export const areaSheetMock = () => ({ default: () => <div role="dialog" data-testid="area-stub" /> });
export const areaFindMock = async (importOriginal) => ({
  ...await importOriginal(), default: () => ({ directory: [AREA], outlook: new Map() }),
});

/** A map pane whose one button opens the spot list for the first window. */
export function Probe() {
  const door = useMapList();
  const card = briefingContext.useWindowFirstBriefing().windowCards[0];
  const request = {
    key: card.key, spotKeys: new Set(['#1']), floorId: 'any', tierId: '45', warnIds: new Set(), onPick: vi.fn(),
  };
  return <button type="button" data-testid="probe-open" onClick={() => door.openList(request)}>open</button>;
}

export const press = (node) => act(async () => { fireEvent.click(node); });
export const openFind = () => press(screen.getByTestId('window-first-search'));
export const openArea = async () => {
  await openFind();
  await act(async () => { seen.find.onPickArea(AREA); seen.find.onClose(); });
};
export const openList = async () => {
  openMapView();
  await press(screen.getByTestId('probe-open'));
};
