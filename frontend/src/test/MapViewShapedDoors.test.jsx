/**
 * The Map tab's S4 status buttons and sub-regions doors for a body the server shaped by a Lite reader's picks
 * (sub-regions-plan §11 S5a-3, decisions 9 and 11; handoff tasks 4 and 7): the region panel's status line, change
 * button and door (no picks) or every-sub-region door (picks), the legend's zero-picks button on desktop and on the
 * phone, and the callout's word for a place outside the picks. Pro, Admin and flag-off bodies are asserted to draw
 * and request none of it.
 *
 * Harness as `MapViewShapedChrome.test.jsx`: the two layers are probes, the role is fixed per test and never
 * consulted by the code under test.
 */
import React from 'react';
import {
  TODAY, FORBIDDEN, SPOTS, ALL_IDS, shapedHeat, unshapedHeat, makeLocations, daysFor, openPanel, rowOf,
  nextRoster, shaped, mapEventHandlers, heatLayerProps, labelProps, fitBounds,
} from './mapViewShapedMocks.jsx';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, render, screen, fireEvent, within,
} from '@testing-library/react';

// The callout is a prop probe: its own drawing is `MapCalloutOutsidePicks.test.jsx`, this file pins the wiring.
vi.mock('../components/map/MapCallout.jsx', () => ({
  default: (props) => <div data-testid="callout-probe" data-outside={String(props.outsidePicks)} />,
}));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));

import MapView from '../components/MapView.jsx';
import { buildRegionVerdictIndex, buildShapedLeadIndex } from '../utils/mapVerdict.js';
import { SubRegionStatusProvider } from '../context/SubRegionStatusContext.jsx';
import { FIRST_CHOICE, LOCKED_FULL, OPEN } from './subRegionFixtures.js';

vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn(), saveSubRegions: vi.fn() }));
import { getSubRegions } from '../api/subRegionApi.js';

const openSettings = vi.fn();
async function renderMap({ leadOutside = false, ...props } = {}) {
  let result;
  const days = daysFor({ leadOutside });
  const locations = props.locations ?? makeLocations();
  await act(async () => {
    result = render(
      <SubRegionStatusProvider enabled={Boolean(props.heat?.shaped)} onOpen={openSettings}>
        <MapView
          locations={locations}
          date={TODAY}
          autoEventType={null}
          regionVerdictIndex={buildRegionVerdictIndex(days)}
          shapedLeadIndex={buildShapedLeadIndex(days)}
          {...props}
        />
      </SubRegionStatusProvider>,
    );
  });
  return { ...result, locations };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
  localStorage.clear();
  heatLayerProps.last = null;
  labelProps.last = null;
  mapEventHandlers.length = 0;
  shaped.isMobile = false;
  shaped.role = 'LITE_USER';
  fitBounds.mockClear();
  openSettings.mockClear();
  getSubRegions.mockReset();
  getSubRegions.mockResolvedValue(OPEN);
  nextRoster();
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

/** The S4 body with options naming the harness's own two regions, so the region door has examples to quote. */
const LAKES_STATE = {
  ...OPEN,
  options: [
    {
      regionId: 7,
      regionName: 'The Lakes',
      subRegions: [
        { areaId: 70, name: 'Wasdale', locationCount: 1, exampleLocations: ['Wastwater', 'Nether Wasdale'] },
        { areaId: 71, name: 'Langdales', locationCount: 9, exampleLocations: ['Blea Tarn'] },
      ],
    },
  ],
};

/** Every door the pane currently draws, by the shared door root's own test id. */
const doors = () => screen.queryAllByTestId(/-upsell-door$/);
const openLakesPanel = () => {
  openPanel();
  fireEvent.click(rowOf('The Lakes'));
};

describe('MapView, S5a-3: the region panel with no pick in the region', () => {
  it('prints S4\'s status line, the S4 button in the actions, and one region door', async () => {
    getSubRegions.mockResolvedValue(LAKES_STATE);
    await renderMap({ heat: shapedHeat() });
    openLakesPanel();

    const block = screen.getByTestId('wf-reg-panel-outside-block');
    expect(await within(block).findByTestId('wf-reg-panel-status-line'))
      .toHaveTextContent('You can change your sub-regions now. Removing one starts a 30-day lock.');
    expect(within(block).getByTestId('wf-subregions-region-upsell-trigger')).toHaveTextContent('Ratings across the Lakes');
    const button = screen.getByTestId('wf-reg-panel-subregion-action');
    expect(button).toHaveTextContent('Change your sub-regions');
    expect(button.closest('.wf-reg-actions')).not.toBeNull();
    expect(doors()).toHaveLength(1);
    expect(screen.getByTestId('wf-reg-panel').textContent).not.toMatch(FORBIDDEN);
  });

  it('the door counts come from the served roster and the example places from the S4 options', async () => {
    getSubRegions.mockResolvedValue(LAKES_STATE);
    await renderMap({ heat: shapedHeat() });
    openLakesPanel();
    await screen.findByTestId('wf-reg-panel-status-line');

    fireEvent.click(screen.getByTestId('wf-subregions-region-upsell-trigger'));

    expect(screen.getByTestId('wf-subregions-region-upsell-body')).toHaveTextContent(
      'Pro rates all 1 place in the Lakes\' one sub-region, Wastwater and Blea Tarn among them, for every sunrise and sunset.',
    );
  });

  it('presses through to Settings', async () => {
    getSubRegions.mockResolvedValue(LAKES_STATE);
    await renderMap({ heat: shapedHeat() });
    openLakesPanel();

    fireEvent.click(await screen.findByTestId('wf-reg-panel-subregion-action'));

    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('a reader locked at the limit gets the date and no button', async () => {
    getSubRegions.mockResolvedValue(LOCKED_FULL);
    await renderMap({ heat: shapedHeat() });
    openLakesPanel();

    expect(await screen.findByTestId('wf-reg-panel-status-line'))
      .toHaveTextContent('You can next change your sub-regions on 25 November.');
    expect(screen.queryByTestId('wf-reg-panel-subregion-action')).toBeNull();
  });

  it('draws the door while the status is still loading, and no button yet', async () => {
    getSubRegions.mockReturnValue(new Promise(() => {}));
    await renderMap({ heat: shapedHeat() });
    openLakesPanel();

    expect(screen.getByTestId('wf-subregions-region-upsell-trigger')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-reg-panel-subregion-action')).toBeNull();
    expect(screen.queryByTestId('wf-reg-panel-status-line')).toBeNull();
  });

  it('one Escape closes the door and leaves the panel; the next goes back a level', async () => {
    getSubRegions.mockResolvedValue(LAKES_STATE);
    await renderMap({ heat: shapedHeat() });
    openLakesPanel();
    fireEvent.click(screen.getByTestId('wf-subregions-region-upsell-trigger'));
    expect(screen.getByTestId('wf-subregions-region-upsell-popover')).toBeInTheDocument();

    fireEvent.keyDown(screen.getByTestId('wf-subregions-region-upsell-heading'), { key: 'Escape' });

    expect(screen.queryByTestId('wf-subregions-region-upsell-popover')).toBeNull();
    expect(screen.getByTestId('wf-reg-panel')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByTestId('wf-reg-panel'), { key: 'Escape' });
    expect(screen.queryByTestId('wf-reg-panel')).toBeNull();
    expect(screen.getByTestId('wf-win-panel')).toBeInTheDocument();
  });

  it('has no link and no "upgrade" word anywhere in the open panel', async () => {
    getSubRegions.mockResolvedValue(LAKES_STATE);
    await renderMap({ heat: shapedHeat() });
    openLakesPanel();
    fireEvent.click(screen.getByTestId('wf-subregions-region-upsell-trigger'));

    const panel = screen.getByTestId('wf-reg-panel');
    expect(panel.querySelector('a')).toBeNull();
    expect(panel.textContent).not.toMatch(/upgrade/i);
    expect(within(screen.getByTestId('wf-subregions-region-upsell-trigger')).getByText('Pro')).toBeInTheDocument();
  });
});

describe('MapView, S5a-3: the region panel where the reader holds picks', () => {
  it('has the every-sub-region door under the actions, with served counts and the applied pick count', async () => {
    await renderMap({ heat: shapedHeat() });
    openPanel();
    fireEvent.click(rowOf('North East'));

    const foot = screen.getByTestId('wf-reg-panel-foot');
    expect(foot.previousElementSibling).toHaveClass('wf-reg-actions');
    expect(within(foot).getByTestId('wf-subregions-all-upsell-trigger')).toHaveTextContent('Every sub-region');
    fireEvent.click(within(foot).getByTestId('wf-subregions-all-upsell-trigger'));
    expect(screen.getByTestId('wf-subregions-all-upsell-body')).toHaveTextContent(
      `Pro rates all ${SPOTS.length} places across the 4 sub-regions. You see ratings for 2 places in your two sub-regions.`,
    );
    expect(doors()).toHaveLength(1);
    expect(screen.queryByTestId('wf-reg-panel-subregion-action')).toBeNull();
  });

  it('says "your one sub-region" for a reader with one pick', async () => {
    await renderMap({ heat: shapedHeat({ allowed: [1], rated: [1] }), locations: makeLocations({ gated: [2, 3, 5, 6] }) });
    openPanel();
    fireEvent.click(rowOf('North East'));
    fireEvent.click(screen.getByTestId('wf-subregions-all-upsell-trigger'));

    expect(screen.getByTestId('wf-subregions-all-upsell-body'))
      .toHaveTextContent('You see ratings for 1 place in your one sub-region.');
  });
});

describe('MapView, S5a-3: the zero-picks legend line', () => {
  const zero = () => ({
    heat: shapedHeat({ allowed: [], rated: [] }), locations: makeLocations({ gated: ALL_IDS }),
  });

  it('puts the Choose button under the note in the desktop legend, and no door', async () => {
    getSubRegions.mockResolvedValue(FIRST_CHOICE);
    await renderMap(zero());
    fireEvent.click(screen.getByTestId('wf-legend-chip'));

    expect(screen.getByTestId('wf-legend-picks-note')).toHaveTextContent('Choose your sub-regions in Settings to see ratings.');
    const button = await screen.findByTestId('wf-legend-picks-action');
    expect(button).toHaveTextContent('Choose your sub-regions');
    expect(doors()).toHaveLength(0);
    fireEvent.click(button);
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('puts the same button in the phone peek sheet\'s key', async () => {
    shaped.isMobile = true;
    getSubRegions.mockResolvedValue(FIRST_CHOICE);
    await renderMap(zero());
    fireEvent.click(screen.getByTestId('wf-map-peek-btn-lay'));

    const button = await screen.findByTestId('wf-map-peek-picks-action');
    expect(button).toHaveTextContent('Choose your sub-regions');
    expect(doors()).toHaveLength(0);
    fireEvent.click(button);
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('draws no button for a reader who holds picks', async () => {
    await renderMap({ heat: shapedHeat() });
    fireEvent.click(screen.getByTestId('wf-legend-chip'));

    expect(screen.queryByTestId('wf-legend-picks-action')).toBeNull();
  });
});

describe('MapView, S5a-3: a place outside the picks in the callout', () => {
  it('hands the callout outsidePicks for a place the reader does not hold, and not for one they do', async () => {
    const { locations } = await renderMap({ heat: shapedHeat(), scoresKnown: true, ratingKnown: true });

    await act(async () => { labelProps.last.onSelect(locations.find((l) => l.id === 3).name); });
    expect(screen.getByTestId('callout-probe')).toHaveAttribute('data-outside', 'true');

    await act(async () => { labelProps.last.onSelect(locations.find((l) => l.id === 2).name); });
    expect(screen.getByTestId('callout-probe')).toHaveAttribute('data-outside', 'false');
  });

  it('never hands it to a Pro or Admin reader, whatever the place', async () => {
    shaped.role = 'PRO_USER';
    const { locations } = await renderMap({ heat: unshapedHeat(), locations: makeLocations({ gated: [] }) });

    await act(async () => { labelProps.last.onSelect(locations.find((l) => l.id === 3).name); });

    expect(screen.getByTestId('callout-probe')).toHaveAttribute('data-outside', 'false');
  });
});

describe('MapView, S5a-3: Pro, Admin and flag-off bodies are byte-identical', () => {
  it.each(['PRO_USER', 'ADMIN'])('%s: no status read, no door, no button, anywhere', async (role) => {
    shaped.role = role;
    await renderMap({ heat: unshapedHeat(), locations: makeLocations({ gated: [] }) });
    openPanel();
    fireEvent.click(rowOf('North East'));
    expect(screen.getByTestId('wf-reg-panel').textContent).not.toMatch(/sub-region/i);
    fireEvent.click(screen.getByTestId('wf-legend-chip'));

    expect(getSubRegions).not.toHaveBeenCalled();
    expect(doors()).toHaveLength(0);
    expect(screen.queryByTestId('wf-reg-panel-foot')).toBeNull();
    expect(screen.queryByTestId('wf-reg-panel-subregion-action')).toBeNull();
    expect(screen.queryByTestId('wf-legend-picks-action')).toBeNull();
  });
});
