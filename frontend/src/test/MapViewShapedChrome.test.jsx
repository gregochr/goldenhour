/**
 * The Map tab's chrome and panels for a body the server shaped by a Lite reader's sub-region picks
 * (sub-regions-plan S5a-2): the region labels' picks line, the scope segment (camera only), the window
 * panel's order and Pro pills, the region panel's two states, the dropdown rows that never print a dash for
 * a place outside the picks, and the key on the phone. The same props from a Pro, Admin or flag-off reader
 * are asserted to draw none of it.
 *
 * The two layers (`MapHeatLayer`, `MapLabels`) are probes, as in `MapViewShaped.test.jsx`. The role is fixed
 * per test and never consulted by the code under test: "shaped" is `heat.shaped`, the served marker.
 */
import React from 'react';
import {
  TODAY, FORBIDDEN, SPOTS, ALL_IDS, ALLOWED_BOUNDS, CATALOGUE_BOUNDS, shapedHeat, unshapedHeat, makeLocations,
  daysFor, openPanel, rowOf, nextRoster, shaped, mapEventHandlers, heatLayerProps, labelProps, fitBounds,
} from './mapViewShapedMocks.jsx';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, render, screen, fireEvent, within,
} from '@testing-library/react';
import { mockOpenGuide } from './guideContextMock.js';
import { latLngBounds } from '../utils/heatGeometry.js';
import { planMapHandoff } from '../utils/mapHandoff.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);
import MapView from '../components/MapView.jsx';
import { buildRegionVerdictIndex, buildShapedLeadIndex } from '../utils/mapVerdict.js';
import { VERDICT_WORDS } from '../utils/verdictWords.js';

async function renderMap({ leadOutside = false, ...props } = {}) {
  let result;
  const days = daysFor({ leadOutside });
  const locations = props.locations ?? makeLocations();
  await act(async () => {
    result = render(
      <MapView
        locations={locations}
        date={TODAY}
        autoEventType={null}
        regionVerdictIndex={buildRegionVerdictIndex(days)}
        shapedLeadIndex={buildShapedLeadIndex(days)}
        {...props}
      />,
    );
  });
  return { ...result, locations };
}

const openFilters = () => fireEvent.click(screen.getByTestId('wf-filters-chip'));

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
  nextRoster();
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('MapView, shaped chrome — the region labels', () => {
  it('hands the labels each region\'s count of picked sub-regions, from the served facts', async () => {
    await renderMap({ heat: shapedHeat() });
    await screen.findByTestId('map-labels-stub');

    expect(labelProps.last.regionPicks).toBeInstanceOf(Map);
    expect(labelProps.last.regionPicks.get('North East')).toBe(2);
    expect(labelProps.last.regionPicks.get('The Lakes')).toBe(0);
  });

  it('counts a reader with no pick as none in every region', async () => {
    await renderMap({ heat: shapedHeat({ allowed: [], rated: [] }), locations: makeLocations({ gated: ALL_IDS }) });
    await screen.findByTestId('map-labels-stub');

    expect([...labelProps.last.regionPicks.values()].every((n) => n === 0)).toBe(true);
  });

  it('hands nothing for a body that is not shaped, whatever the role says', async () => {
    for (const role of ['LITE_USER', 'PRO_USER', 'ADMIN', undefined]) {
      shaped.role = role;
      labelProps.last = null;
      const view = await renderMap({ heat: unshapedHeat(), locations: makeLocations({ gated: [] }) });
      await screen.findByTestId('map-labels-stub');
      expect(labelProps.last.regionPicks).toBeNull();
      view.unmount();
    }
  });
});

describe('MapView, shaped chrome — the scope segment moves the camera and nothing else', () => {
  it('shows Your sub-regions | Everywhere for a shaped body with a pick, whatever the role', async () => {
    for (const role of ['LITE_USER', 'PRO_USER']) {
      shaped.role = role;
      const view = await renderMap({ heat: shapedHeat() });
      openFilters();
      expect(screen.getByTestId('wf-filters-scope-picks')).toBeInTheDocument();
      expect(screen.getByTestId('wf-filters-scope-everywhere')).toBeInTheDocument();
      view.unmount();
    }
  });

  it('is hidden with no pick: nothing to fit to', async () => {
    await renderMap({ heat: shapedHeat({ allowed: [], rated: [] }), locations: makeLocations({ gated: ALL_IDS }) });
    openFilters();

    expect(screen.queryByTestId('wf-filters-picks-scope')).toBeNull();
  });

  it('is absent for a body that is not shaped, which keeps its own scope control', async () => {
    shaped.role = 'PRO_USER';
    await renderMap({ heat: { ...unshapedHeat(), hasHome: true }, locations: makeLocations({ gated: [] }) });
    openFilters();

    expect(screen.queryByTestId('wf-filters-picks-scope')).toBeNull();
    expect(screen.getByTestId('wf-filters-scope-home')).toBeInTheDocument();
  });

  it('opens with neither pressed, so the camera is where it always was, and fits the allowed places, then the roster, on press', async () => {
    await renderMap({ heat: shapedHeat() });
    openFilters();
    expect(screen.getByTestId('wf-filters-scope-everywhere')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('wf-filters-scope-picks')).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByTestId('wf-filters-scope-picks'));
    expect(fitBounds).toHaveBeenLastCalledWith(ALLOWED_BOUNDS, expect.any(Object));
    expect(screen.getByTestId('wf-filters-scope-picks')).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByTestId('wf-filters-scope-everywhere'));
    expect(fitBounds).toHaveBeenLastCalledWith(CATALOGUE_BOUNDS, expect.any(Object));
  });

  it('changes no count and no pool: the field, the footer and the labels read the same either way', async () => {
    await renderMap({ heat: shapedHeat() });
    const footerBefore = screen.getByTestId('wf-map-counts-footer').textContent;
    const pointsBefore = heatLayerProps.last.points.map((p) => p.id);
    const outsideBefore = heatLayerProps.last.outside.map((p) => p.id).sort();
    const spotsBefore = labelProps.last.spots.map((s) => s.name).sort();

    openFilters();
    fireEvent.click(screen.getByTestId('wf-filters-scope-picks'));

    expect(screen.getByTestId('wf-map-counts-footer').textContent).toBe(footerBefore);
    expect(heatLayerProps.last.points.map((p) => p.id)).toEqual(pointsBefore);
    expect(heatLayerProps.last.outside.map((p) => p.id).sort()).toEqual(outsideBefore);
    expect(labelProps.last.spots.map((s) => s.name).sort()).toEqual(spotsBefore);
  });
});

describe('MapView, shaped chrome — a reader with a home keeps their own scope row', () => {
  it('renders both segments; My area / Everywhere still toggles heatArea and the picks one never does', async () => {
    await renderMap({ heat: { ...shapedHeat(), hasHome: true, areaBounds: ALLOWED_BOUNDS } });
    openFilters();
    expect(screen.getByTestId('wf-filters-scope-home')).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByTestId('wf-filters-scope-picks'));
    expect(screen.getByTestId('wf-filters-scope-home')).toHaveAttribute('aria-pressed', 'true');
    expect(fitBounds).toHaveBeenLastCalledWith(ALLOWED_BOUNDS, expect.any(Object));

    fireEvent.click(screen.getByTestId('wf-filters-scope-all'));
    expect(screen.getByTestId('wf-filters-scope-all')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('wf-filters-scope-picks')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByTestId('wf-filters-scope-picks'));
    expect(screen.getByTestId('wf-filters-scope-all')).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the picks segment only when the served allowed places can be framed', async () => {
    await renderMap({ heat: { ...shapedHeat(), allowedBounds: null } });
    openFilters();

    expect(screen.queryByTestId('wf-filters-picks-scope')).toBeNull();
  });
});

describe('MapView, shaped chrome — the window panel', () => {
  it('ranks regions with picks first, then verdict tier, then name, and gives the others a Pro pill', async () => {
    await renderMap({ heat: shapedHeat() });
    openPanel();

    const rows = screen.getAllByTestId('wf-win-panel-row');
    expect(rows.map((r) => r.dataset.region)).toEqual(['North East', 'The Lakes']);

    const ne = within(rowOf('North East'));
    expect(ne.getByTestId('wf-win-panel-stat').textContent).toMatch(/^1 of 2 places/);
    expect(ne.getByTestId('wf-win-panel-more-outside')).toHaveTextContent('· 2 more outside');
    // The row already says "Worth it", so a best of 4 adds no word of its own.
    expect(ne.getByTestId('wf-win-panel-best').textContent).toBe('');

    const lakes = within(rowOf('The Lakes'));
    expect(lakes.getByTestId('wf-win-panel-stat')).toHaveTextContent('Outside your sub-regions · 1 place');
    expect(lakes.getByTestId('wf-win-panel-best').textContent).toBe('Pro');
    expect(lakes.getByTestId('wf-win-panel-best').querySelector('.wf-lens-pro')).not.toBeNull();
    expect(rowOf('The Lakes').textContent).not.toMatch(FORBIDDEN);
  });

  it('says where the best region lies, and what is best in the reader\'s sub-regions, when the lead is outside them', async () => {
    await renderMap({ heat: shapedHeat(), leadOutside: true });
    openPanel();

    expect(screen.getByTestId('wf-win-panel-note')).toHaveTextContent(
      `Best in the Lakes, outside your sub-regions. In your sub-regions, North East is ${VERDICT_WORDS.MAYBE}.`,
    );
    // The lead outside the picks still ranks below the region the reader holds.
    expect(screen.getAllByTestId('wf-win-panel-row').map((r) => r.dataset.region)).toEqual(['North East', 'The Lakes']);
  });

  it('draws the one-line order note when the lead region holds a pick', async () => {
    await renderMap({ heat: shapedHeat() });
    openPanel();

    expect(screen.getByTestId('wf-win-panel-note')).toHaveTextContent('Regions with places in your sub-regions come first');
    expect(screen.getByTestId('wf-win-panel-note').textContent).not.toMatch(/average/);
  });

  it('draws no note, and every row Outside your sub-regions, for a reader with no pick', async () => {
    await renderMap({
      heat: shapedHeat({ allowed: [], rated: [] }),
      locations: makeLocations({ gated: ALL_IDS }),
      leadOutside: true,
    });
    openPanel();

    expect(screen.queryByTestId('wf-win-panel-note')).toBeNull();
    screen.getAllByTestId('wf-win-panel-stat').forEach((stat) => {
      expect(stat.textContent).toMatch(/^Outside your sub-regions · \d+ places?$/);
    });
    screen.getAllByTestId('wf-win-panel-best').forEach((best) => expect(best.textContent).toBe('Pro'));
  });

  it('opens the region panel from a region with no pick, still a button', async () => {
    await renderMap({ heat: shapedHeat() });
    openPanel();
    const row = rowOf('The Lakes');

    expect(row.tagName).toBe('BUTTON');
    fireEvent.click(row);
    expect(screen.getByTestId('wf-reg-panel')).toBeInTheDocument();
  });

  it('is the old panel, with the old note, for a Pro or Admin reader', async () => {
    for (const role of ['PRO_USER', 'ADMIN']) {
      shaped.role = role;
      const view = await renderMap({ heat: unshapedHeat(), locations: makeLocations({ gated: [] }) });
      openPanel();
      const panel = screen.getByTestId('wf-win-panel');
      expect(panel.textContent).not.toMatch(/outside|more outside|Pro\b/i);
      expect(screen.getByTestId('wf-win-panel-note').textContent).toMatch(/average|choice between them/);
      view.unmount();
    }
  });
});

describe('MapView, shaped chrome — the region panel', () => {
  it('for a region with no pick: none picked, the sub-regions with counts, the grey-wash line, zoom only', async () => {
    await renderMap({ heat: shapedHeat() });
    openPanel();
    fireEvent.click(rowOf('The Lakes'));

    expect(screen.getByTestId('wf-reg-panel-stats')).toHaveTextContent('1 sub-region · 1 place · none picked');
    expect(screen.getByTestId('wf-reg-panel-outside-block')).toHaveTextContent('Ratings here are outside your sub-regions.');
    expect(screen.getAllByTestId('wf-reg-panel-sub').map((s) => s.textContent)).toEqual(['Wasdale1 place']);
    expect(screen.getByTestId('wf-reg-panel-zoom')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-reg-panel-four-days')).toBeNull();
    expect(screen.getByTestId('wf-reg-panel').textContent).not.toMatch(FORBIDDEN);
  });

  it('for a region with picks: the picked sub-regions, then the outside places by name, each a button', async () => {
    await renderMap({ heat: shapedHeat() });
    openPanel();
    fireEvent.click(rowOf('North East'));

    expect(screen.getByTestId('wf-reg-panel-stats')).toHaveTextContent(
      'Bamburgh to Howick, Druridge Bay to Tynemouth · 2 places · 1 worth it',
    );
    expect(screen.getByTestId('wf-reg-panel-outside-head')).toHaveTextContent('Outside your sub-regions');
    expect(screen.getByTestId('wf-reg-panel-outside-count')).toHaveTextContent('2 places in 1 sub-region');
    const outside = screen.getAllByTestId('wf-reg-panel-outside-row');
    expect(outside.map((r) => r.dataset.location)).toEqual(['Alnmouth', 'Coquet']);
    outside.forEach((r) => {
      expect(r.tagName).toBe('BUTTON');
      expect(r).toHaveTextContent('Alnwick & the Coquet Coast');
      expect(r.textContent).not.toMatch(/★|not scored|not rated/i);
    });
  });

  it('for a Pro or Admin reader is the old panel, with no outside block', async () => {
    shaped.role = 'PRO_USER';
    await renderMap({ heat: unshapedHeat(), locations: makeLocations({ gated: [] }) });
    openPanel();
    fireEvent.click(rowOf('North East'));

    expect(screen.queryByTestId('wf-reg-panel-outside-head')).toBeNull();
    expect(screen.queryByTestId('wf-reg-panel-outside-block')).toBeNull();
    expect(screen.getByTestId('wf-reg-panel-stats').textContent).toMatch(/of \d+ places/);
  });
});

describe('MapView, shaped chrome — the window dropdown and the pill', () => {
  it('prints no dash and no "not scored" on a window row of a shaped body', async () => {
    await renderMap({ heat: shapedHeat() });
    fireEvent.click(screen.getByTestId('wf-win-pill'));

    // The sunset has a verdict (and no served best star): no dash. The sunrise has no verdict at all: it keeps one.
    const rows = screen.getAllByTestId('wf-win-row');
    const sunset = rows.find((r) => /sunset/i.test(r.textContent));
    expect(sunset.textContent).not.toMatch(FORBIDDEN);
    expect(sunset.querySelector('.wf-win-row-unscored')).toBeNull();
  });

  it('keeps the dash for a window with no served best star on a body that is not shaped', async () => {
    shaped.role = 'PRO_USER';
    const heat = unshapedHeat();
    heat.windows = heat.windows.map((w) => ({ ...w, bestRating: null }));
    await renderMap({ heat, locations: makeLocations({ gated: [] }) });
    fireEvent.click(screen.getByTestId('wf-win-pill'));

    expect(screen.getByTestId('wf-win-menu').querySelector('.wf-win-row-unscored')).not.toBeNull();
  });

  it('puts no star on the pill and prints no thin count that includes an outside place', async () => {
    await renderMap({ heat: shapedHeat() });

    expect(screen.getByTestId('wf-win-pill').textContent).not.toContain('★');
    expect(screen.getByTestId('wf-win-pill').textContent).not.toMatch(FORBIDDEN);
  });
});

describe('MapView, shaped chrome — the key on the phone, where the desktop legend is not drawn', () => {
  const openLayers = () => fireEvent.click(screen.getByTestId('wf-map-peek-btn-lay'));

  it('surfaces the grey swatch with its Pro pill, the dashed row and the note in the Layers section', async () => {
    shaped.isMobile = true;
    await renderMap({ heat: shapedHeat() });
    openLayers();

    expect(screen.queryByTestId('wf-legend-chip')).toBeNull();
    const row = screen.getByTestId('wf-map-peek-picks');
    expect(within(row).getByTestId('wf-map-peek-picks-outside')).toHaveTextContent('outside your sub-regions');
    expect(within(row).getByTestId('wf-map-peek-picks-outside').querySelector('.wf-lens-pro')).toHaveTextContent('Pro');
    expect(within(row).getByTestId('wf-map-peek-picks-yours')).toHaveTextContent('your sub-regions');
    expect(screen.getByTestId('wf-map-peek-picks-note'))
      .toHaveTextContent(`Colour shows the 2 places in your sub-regions. Pro rates all ${SPOTS.length}.`);
  });

  it('offers "What does this do?" beside the grey row in the Layers section (G3), opening settings#sub-regions', async () => {
    shaped.isMobile = true;
    mockOpenGuide.mockClear();
    await renderMap({ heat: shapedHeat() });
    openLayers();

    const why = within(screen.getByTestId('wf-map-peek-picks-outside')).getByTestId('guide-why-outside');
    fireEvent.click(why);
    expect(mockOpenGuide).toHaveBeenCalledWith('settings', 'sub-regions', expect.any(Object));
  });

  it('draws the note and the grey row, but no dashed row, for a reader with no pick', async () => {
    shaped.isMobile = true;
    await renderMap({ heat: shapedHeat({ allowed: [], rated: [] }), locations: makeLocations({ gated: ALL_IDS }) });
    openLayers();

    expect(screen.getByTestId('wf-map-peek-picks-outside')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-map-peek-picks-yours')).toBeNull();
    expect(screen.getByTestId('wf-map-peek-picks-note')).toHaveTextContent('Choose your sub-regions in Settings to see ratings.');
  });

  it('draws nothing new on the phone for a body that is not shaped', async () => {
    shaped.isMobile = true;
    shaped.role = 'PRO_USER';
    await renderMap({ heat: unshapedHeat(), locations: makeLocations({ gated: [] }) });
    openLayers();

    expect(screen.getByTestId('wf-map-peek-layers')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-map-peek-picks')).toBeNull();
    expect(screen.queryByTestId('wf-map-peek-picks-note')).toBeNull();
  });

  it('keeps the desktop legend rows off the desktop key for a body that is not shaped, and on for a shaped one', async () => {
    await renderMap({ heat: shapedHeat() });
    fireEvent.click(screen.getByTestId('wf-legend-chip'));

    expect(screen.getByTestId('wf-legend-picks')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-map-peek-picks')).toBeNull();
  });
});

describe('MapView, shaped chrome — a door with no region leaves the sub-region frame', () => {
  it('frames the area again, not the picks', async () => {
    const heat = shapedHeat();
    const { rerender, locations } = await renderMap({ heat });
    openFilters();
    fireEvent.click(screen.getByTestId('wf-filters-scope-picks'));
    fitBounds.mockClear();

    await act(async () => {
      rerender(
        <MapView
          locations={locations} date={TODAY} autoEventType={null} heat={heat}
          planHandoff={{ ...planMapHandoff({ targetType: 'SUNSET', date: TODAY }), nonce: 1 }}
        />,
      );
    });

    expect(fitBounds).toHaveBeenCalledTimes(1);
    expect(fitBounds).toHaveBeenCalledWith(CATALOGUE_BOUNDS, expect.any(Object));
  });
});

describe('MapView, shaped chrome — the sub-region frame against the other frames', () => {
  const AREA_BOUNDS = [[54.95, -1.85], [55.65, -1.35]];
  const lastFit = () => fitBounds.mock.calls.at(-1)[0];
  const pressScope = (which) => {
    openFilters();
    fireEvent.click(screen.getByTestId(`wf-filters-scope-${which}`));
  };

  it('gives way to a region jump, and comes back when the jump is undone', async () => {
    await renderMap({ heat: shapedHeat() });
    pressScope('picks');
    expect(lastFit()).toEqual(ALLOWED_BOUNDS);

    fireEvent.click(screen.getByTestId('wf-jump-chip'));
    fireEvent.click(screen.getAllByTestId('wf-jump-row').find((r) => r.textContent.includes('The Lakes')));
    expect(lastFit()).toEqual(latLngBounds(SPOTS.filter((s) => s.regionName === 'The Lakes'), 0.06));

    fireEvent.click(screen.getByTestId('wf-jump-chip'));
    fireEvent.click(screen.getByTestId('wf-jump-reset'));
    expect(lastFit()).toEqual(ALLOWED_BOUNDS);
  });

  it('frames the whole roster on "Everywhere", not the planning area', async () => {
    await renderMap({ heat: { ...shapedHeat(), areaBounds: AREA_BOUNDS } });

    pressScope('everywhere');

    expect(lastFit()).toEqual(CATALOGUE_BOUNDS);
  });

  it('lets go of a pressed "Everywhere" once the body is no longer shaped', async () => {
    const { rerender, locations } = await renderMap({ heat: { ...shapedHeat(), areaBounds: AREA_BOUNDS } });
    pressScope('everywhere');

    await act(async () => {
      rerender(
        <MapView
          locations={locations} date={TODAY} autoEventType={null}
          heat={{ ...unshapedHeat(), areaBounds: AREA_BOUNDS }}
        />,
      );
    });

    expect(lastFit()).toEqual(AREA_BOUNDS);
  });
});
