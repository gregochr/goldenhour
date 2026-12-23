/**
 * What `WindowFirstShell` hands each of its four dialogs and their loading stand-ins: the spot list, Find, the area
 * sheet and the four-day location sheet. Every child and every derivation hook behind a prop is a stub that records or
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

const seen = vi.hoisted(() => ({
  list: null, strip: null, find: null, area: null, place: null, standIn: null,
}));
const guide = vi.hoisted(() => ({ modal: false }));
const held = vi.hoisted(() => ({ find: false, area: false, place: false }));
const made = vi.hoisted(() => ({
  indexes: {
    typesByName: new Map([['Bamburgh', ['SEASCAPE']]]),
    sheetGlossIndex: new Map([['g', 1]]),
    sheetLocation: { id: 42, name: 'Bamburgh' },
    slotIndex: { slot: 1 },
    sheetTideAlignmentIndex: { tide: 1 },
    sheetEclipseIndex: { eclipse: 1 },
    detailScoreIndex: { score: 1 },
    sheetPlanFrom: { region: { id: 3, name: 'North East' } },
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
vi.mock('../components/LocationFourDaySheet.jsx', stub('place'));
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
const card = () => ({
  key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', lead: true, kicker: 'Tonight', when: 'Sunset',
  time: '20:41', verdict: 'WORTH_IT', verdictLabel: 'Worth it', bestRating: 5, confidence: 'high',
  badges: [], rows: [], pick: null, spots: [], allSpots: [{ locationId: 1, locationName: 'Bamburgh' }], reachTotal: 1,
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
  briefing: { generatedAt: `${TODAY}T12:00:00`, hotTopics: [], days: [] },
  loading: false,
  heatStripCards: STRIP,
  heatSpots: SPOTS,
  heatPointSets: new Map(),
  windowCards: [card()],
  paneItems: [{ kind: 'card', key: card().key, card: card() }],
  upcomingEvents: [],
  travelDayDates: new Set(),
  evaluationScores: new Map(),
  scoreIndex: new Map(),
  scoreRows: [],
  regions: REGIONS,
  origin: ORIGIN,
  setOrigin: vi.fn(),
  reachById: HOME_REACH,
  effectiveReachById: AWAY_REACH,
  todayStr: TODAY,
  tomorrowStr: '2026-08-09',
  homePlace: 'Newcastle',
  isPro: true,
  scoresLocked: false,
  scoresLoaded: true,
  allowedLocationIds: ALLOWED,
  tideLocked: false,
  isLiteUser: false,
  reachLens: {
    tier: { id: '45', label: '45 min', limitMinutes: 45 }, tierId: '45',
    defaultTier: { id: '45', label: '45 min', limitMinutes: 45 }, defaultTierId: '45',
    weekend: false, overridden: false, locked: false, selectTier: vi.fn(), resetToDefault: vi.fn(),
  },
  ratingLens: {
    floor: { id: 'any', min: null, label: 'Any rating' }, floorId: 'any', minRating: null, selectFloor: vi.fn(),
  },
  ...overrides,
});

function Probe({ request }) {
  const door = useMapList();
  return <button type="button" data-testid="probe-open" onClick={() => door.openList(request)}>open</button>;
}

const REQUEST = {
  key: card().key, spotKeys: new Set(['#1']), floorId: '3', tierId: '90', warnIds: new Set([5]), onPick: vi.fn(),
};
const openSettingsRow = vi.fn();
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
const openPlace = () => pick((find) => find.onPickLocation({ id: 42, name: 'Bamburgh' }));

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  window.matchMedia = (query) => ({
    matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.assign(guide, { modal: false });
  Object.assign(held, { find: false, area: false, place: false });
  Object.assign(seen, { list: null, find: null, area: null, place: null, standIn: null });
  openSettingsRow.mockClear();
});

describe('WindowFirstShell — what the spot list is handed', () => {
  it('carries the live card, the Map\'s lens, the reader\'s lock and the types', async () => {
    draw({ reachLens: { ...ctx().reachLens, locked: true } });
    await openList();

    expect(seen.list.card).toMatchObject({ key: card().key, allSpots: card().allSpots });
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

  it('is covered by a place sheet over it, and by the guide', async () => {
    const { coverWithGuide } = draw();
    await openArea();
    await settle(() => seen.area.onOpenSpot({ id: 42, name: 'Bamburgh' }));
    expect(seen.area.stacked).toBe(true);

    await settle(() => seen.place.onClose());
    expect(seen.area.stacked).toBe(false);
    await coverWithGuide();
    expect(seen.area.stacked).toBe(true);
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

describe('WindowFirstShell — what the location sheet is handed', () => {
  it('carries the place, its indexes, the reader\'s tier and the away origin', async () => {
    draw();
    await openPlace();

    expect(seen.place).toMatchObject({
      spot: { id: 42, name: 'Bamburgh' }, scoresKnown: true, originLabel: 'Keswick', todayStr: TODAY,
      focusWindowKey: null, isPro: true, scoresLocked: false, outsidePicks: true, escapeEnabled: true,
      onOpenSubRegions: null,
    });
    expect(seen.place.windows).toBe(context.heatStripCards);
    expect(seen.place.reachById).toBe(AWAY_REACH);
    expect(seen.place.origin).toBe(ORIGIN);
    expect(seen.place.scopeRegionNames).toBe(made.derived.planScopeNames);
    expect(seen.place.scoreIndex).toBe(made.indexes.detailScoreIndex);
    expect(seen.place.slotIndex).toBe(made.indexes.slotIndex);
    expect(seen.place.location).toBe(made.indexes.sheetLocation);
    expect(seen.place.regionGlossIndex).toBe(made.indexes.sheetGlossIndex);
    expect(seen.place.tideAlignmentIndex).toBe(made.indexes.sheetTideAlignmentIndex);
    expect(seen.place.eclipseIndex).toBe(made.indexes.sheetEclipseIndex);
    expect(seen.place.planFrom).toBe(made.indexes.sheetPlanFrom);
  });

  it('reads the served flags for a locked reader, at home', async () => {
    draw({
      origin: null, isPro: false, scoresLocked: true, scoresLoaded: false, allowedLocationIds: [42],
    });
    await openPlace();

    expect(seen.place).toMatchObject({
      scoresKnown: false, originLabel: 'Newcastle', isPro: false, scoresLocked: true, tideAlignmentIndex: null,
      outsidePicks: false,
    });
  });

  it('reads a place picked without an id by its roster record', async () => {
    // The roster record (id 42) is not among the picks, so only an id read from it can say so.
    draw({ allowedLocationIds: ALLOWED });
    await pick((find) => find.onPickLocation({ name: 'Bamburgh' }));
    expect(seen.place.outsidePicks).toBe(true);
  });

  it('says "home" when the settings have not named it', async () => {
    draw({ origin: null, homePlace: null });
    await openPlace();
    expect(seen.place.originLabel).toBe('home');
  });

  it('withholds Escape while the guide stands over it', async () => {
    const { coverWithGuide } = draw();
    await openPlace();
    await coverWithGuide();
    expect(seen.place.escapeEnabled).toBe(false);
  });

  it('is stood in for under its own name, covered by the guide alike', async () => {
    held.place = true;
    const { coverWithGuide } = draw();
    await openPlace();
    expect(seen.standIn).toMatchObject({ label: 'Bamburgh', stacked: false, restoreFocus: expect.any(Function) });
    await coverWithGuide();
    expect(seen.standIn.stacked).toBe(true);
  });
});
