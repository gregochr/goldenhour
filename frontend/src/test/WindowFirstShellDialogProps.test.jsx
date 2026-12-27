/**
 * What `WindowFirstShell` hands each of its three dialogs and their loading stand-ins: the spot list, Find and the area
 * sheet. Every child and every derivation hook behind a prop is a stub that records or
 * returns a distinct value, so a prop that is dropped, swapped or frozen shows. Pinned before the dialogs' JSX moves
 * (shell-app-split-plan.md W12).
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  render, screen, fireEvent, act, cleanup,
} from '@testing-library/react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { useMapList } from '../context/MapListContext.jsx';
import { openMapView, registerMapDoor } from './shellMapDoor.js';
import { lensShellCtx } from './shellLensHarness.jsx';

const seen = vi.hoisted(() => ({
  list: null, strip: null, find: null, area: null, standIn: null,
}));
const guide = vi.hoisted(() => ({ modal: false }));
const held = vi.hoisted(() => ({ find: false, area: false }));
const made = vi.hoisted(() => ({
  indexes: {
    typesByName: new Map([['Bamburgh', ['SEASCAPE']]]),
    detailScoreIndex: { score: 1 },
  },
  areaFind: { directory: [{ id: 8, name: 'North', locationIds: [42] }], outlook: new Map([[8, { x: 1 }]]) },
  derived: {
    picksFacts: null, outlierKeys: new Set(), planScopeNames: ['North East'], planWindowKeys: new Set(), safety: null,
  },
}));

function stub(slot) {
  return async () => {
    return {
      default: (props) => {
        if (held[slot]) throw new Promise(() => {});
        seen[slot] = props;
        return <div role="dialog" data-testid={`${slot}-stub`} />;
      },
    };
  };
}
vi.mock('../components/WindowFirstHeatStrip.jsx', () => ({ default: (props) => { seen.strip = props; return null; } }));
vi.mock('../components/WindowSpotSheet.jsx', stub('list'));
vi.mock('../components/PlanSearch.jsx', stub('find'));
vi.mock('../components/AreaSheet.jsx', stub('area'));
vi.mock('../components/shared/DialogFallback.jsx', () => ({
  default: (props) => { seen.standIn = props; return <div data-testid={props['data-testid']} />; },
}));
vi.mock('../hooks/useLocationSheetIndexes.js', () => ({ default: () => made.indexes }));
vi.mock('../hooks/useAreaFind.js', async (importOriginal) => ({ ...await importOriginal(), default: () => made.areaFind }));
vi.mock('../hooks/useShellDerivations.js', () => ({ default: () => made.derived }));
vi.mock('../context/GuideContext.jsx', async (importOriginal) => {
  const actual = await importOriginal();
  const Real = actual.useGuide;
  return { ...actual, useGuide: () => ({ ...Real(), guideModal: guide.modal }) };
});

const TODAY = '2026-08-08';
const BAMBURGH = { locationId: 1, locationName: 'Bamburgh' };
/** Outside the Map's in-scope set ({@code REQUEST.spotKeys}). */
const SEAHOUSES = { locationId: 2, locationName: 'Seahouses' };
const card = () => ({
  key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', when: 'Sunset', time: '20:41', verdict: 'WORTH_IT',
  badges: [], rows: [], spots: [], allSpots: [BAMBURGH, SEAHOUSES], reachTotal: 2,
});
const HOME_REACH = new Map([[1, { driveMinutes: 30 }]]);
const AWAY_REACH = new Map([[1, { driveMinutes: 90 }]]);
const ORIGIN = { id: 9, name: 'Lakes', baseName: 'Keswick' };
const STRIP = [
  { key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET' },
  { key: '2026-08-09:SUNSET', date: '2026-08-09', targetType: 'SUNSET' },
];
const ALLOWED = [7];
const REGIONS = [{ id: 3, name: 'North East' }];
const SPOTS = [{ id: 1, name: 'Bamburgh' }];

const ctx = (overrides = {}) => ({
  ...lensShellCtx(TODAY),
  briefing: { generatedAt: `${TODAY}T12:00:00`, hotTopics: [], days: [] },
  heatStripCards: STRIP,
  heatSpots: SPOTS,
  windowCards: [card()],
  paneItems: [{ kind: 'card', key: card().key, card: card() }],
  scoreRows: [],
  regions: REGIONS,
  origin: ORIGIN,
  setOrigin: vi.fn(),
  reachById: HOME_REACH,
  effectiveReachById: AWAY_REACH,
  scoresLocked: false,
  scoresLoaded: true,
  allowedLocationIds: ALLOWED,
  tideLocked: false,
  ...overrides,
});

function Probe({ request }) {
  const door = useMapList();
  return <button type="button" data-testid="probe-open" onClick={() => door.openList(request)}>open</button>;
}

const REQUEST = {
  key: card().key, spotKeys: new Set(['#1']), floorId: '3', tierId: '90', warnIds: new Set([5]), onPick: vi.fn(),
};
let context;

function draw(overrides = {}, extra = {}) {
  context = ctx(overrides);
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(context);
  const props = {
    onOpenSettings: vi.fn(), onSignOut: vi.fn(), onOpenMapTab: vi.fn(), locations: [], registerOpenMap: registerMapDoor,
    mapPane: <Probe request={REQUEST} />, ...extra,
  };
  const view = render(<WindowFirstShell {...props} />);
  /** Stands the guide over what is already open, as `useGuide` would report it. */
  return { coverWithGuide: () => act(async () => { guide.modal = true; view.rerender(<WindowFirstShell {...props} />); }) };
}

const settle = (run) => act(async () => { run(); });
const openList = async () => {
  openMapView();
  await settle(() => fireEvent.click(screen.getByTestId('probe-open')));
};
const openFind = () => settle(() => fireEvent.click(screen.getByTestId('window-first-search')));
/** A pick in Find as the box makes it: the pick, then its own close. */
const pick = async (run) => { await openFind(); await settle(() => { run(seen.find); seen.find.onClose(); }); };
const openArea = () => pick((find) => find.onPickArea(made.areaFind.directory[0]));

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.assign(guide, { modal: false });
  Object.assign(held, { find: false, area: false });
  Object.assign(seen, { list: null, find: null, area: null, standIn: null });
});

describe('WindowFirstShell — what the spot list is handed', () => {
  it('carries the live card, the Map\'s lens, the reader\'s lock and the types', async () => {
    draw({ reachLens: { ...ctx().reachLens, locked: true } });
    await openList();

    // Narrowed to the Map's in-scope set: the card's other place is not handed on.
    expect(seen.list.card).toMatchObject({ key: card().key, allSpots: [BAMBURGH] });
    expect(seen.list).toMatchObject({
      presentation: 'modal', barTierId: '90', barFloorId: '3', warnIds: REQUEST.warnIds, reachLocked: true, escapeEnabled: true,
      typesByName: made.indexes.typesByName,
    });
  });

  it('is unlocked for a reader whose reach is', async () => {
    draw();
    await openList();
    expect(seen.list.reachLocked).toBe(false);
  });

  it('withholds Escape while the guide stands over it', async () => {
    const { coverWithGuide } = draw();
    await openList();
    await coverWithGuide();
    expect(seen.list.escapeEnabled).toBe(false);
  });
});

describe('WindowFirstShell — what Find is handed', () => {
  it('carries the screen\'s windows, the away origin\'s reach and names, and the served ratings', async () => {
    draw();
    await openFind();

    expect(seen.find).toMatchObject({
      stacked: false, initialQuery: '', context: 'screen', originId: 9,
    });
    expect(seen.find.windows).toBe(context.heatStripCards);
    expect(seen.find.regions).toBe(REGIONS);
    expect(seen.find.locations).toBe(SPOTS);
    expect(seen.find.reachById).toBe(AWAY_REACH);
    expect(seen.find.scoreIndex).toBe(made.indexes.detailScoreIndex);
    expect(seen.find.scopeRegionNames).toBe(made.derived.planScopeNames);
    expect(seen.find.origin).toBe(ORIGIN);
    expect(seen.find.areas).toBe(made.areaFind.directory);
    expect(seen.find.areaOutlook).toBe(made.areaFind.outlook);
  });

  it('opens typed with the region the screen\'s beyond line named', async () => {
    draw();
    await settle(() => {});
    await settle(() => seen.strip.onSearchRegion('Northumberland'));
    expect(seen.find.initialQuery).toBe('Northumberland');
  });

  it('keeps every window on the screen, whatever the Map\'s control reaches', async () => {
    draw({}, { forecastDates: [TODAY] });
    await openFind();
    expect(seen.find.windows).toBe(context.heatStripCards);
  });

  it('is handed home as no origin', async () => {
    draw({ origin: undefined });
    await openFind();
    expect(seen.find.originId).toBeNull();
    expect(seen.find.origin).toBeNull();
  });

  it('is covered by the guide', async () => {
    const { coverWithGuide } = draw();
    await openFind();
    await coverWithGuide();
    expect(seen.find.stacked).toBe(true);
  });

  it('is stood in for under its own name, covered by the guide alike', async () => {
    held.find = true;
    const { coverWithGuide } = draw();
    await openFind();
    expect(seen.standIn.stacked).toBe(false);
    await coverWithGuide();
    expect(seen.standIn).toMatchObject({ label: 'Search days, regions, areas and places', stacked: true });
  });
});

describe('WindowFirstShell — what the area sheet is handed', () => {
  it('carries the area, the ground it is read against and the reader\'s reach and picks', async () => {
    draw();
    await openArea();

    expect(seen.area).toMatchObject({ area: made.areaFind.directory[0], stacked: false });
    expect(seen.area.spots).toBe(SPOTS);
    expect(seen.area.windows).toBe(context.heatStripCards);
    expect(seen.area.scoreIndex).toBe(made.indexes.detailScoreIndex);
    expect(seen.area.reachById).toBe(AWAY_REACH);
    expect(seen.area.allowedLocationIds).toBe(ALLOWED);
    expect(typeof seen.area.onShowOnMap).toBe('function');
    expect(typeof seen.area.restoreFocusFallback).toBe('function');
  });

  it('offers no Map button where there is no map door', async () => {
    draw({}, { onOpenMapTab: null });
    await openArea();
    expect(seen.area.onShowOnMap).toBeNull();
  });

  it('is covered by the guide', async () => {
    const { coverWithGuide } = draw();
    await openArea();
    expect(seen.area.stacked).toBe(false);
    await coverWithGuide();
    expect(seen.area.stacked).toBe(true);
  });

  it('hands the spot rows no door where there is no map', async () => {
    draw({}, { onOpenMapTab: null });
    await openArea();
    expect(seen.area.onOpenSpot).toBeFalsy();
  });

  it('is stood in for under its own name, covered by the guide alike', async () => {
    held.area = true;
    const { coverWithGuide } = draw();
    await openArea();
    expect(seen.standIn).toMatchObject({ label: 'North', stacked: false, restoreFocus: expect.any(Function) });
    await coverWithGuide();
    expect(seen.standIn.stacked).toBe(true);
  });
});
