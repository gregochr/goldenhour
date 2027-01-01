/**
 * `MapView`'s menus, panels, Escape ladder and releases: what two layers open together do, what closes what, and where
 * focus goes. Pinned before mapview-split-plan.md M23 moves this code, with the glance harness's fixtures.
 */
import {
  describe, it, expect,
} from 'vitest';
import {
  act, screen, fireEvent, within,
} from '@testing-library/react';
import { mapViewState } from './mapViewMocks.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import {
  TODAY, TOMORROW, REGION_CARD, cardsByKey, heatProp, locations,
} from './mapViewGlanceFixtures.js';

const { renderMap } = installGlanceHooks();

const click = (node) => act(async () => { fireEvent.click(node); });
const escape = () => act(async () => { fireEvent.keyDown(screen.getByTestId('wf-map-pane'), { key: 'Escape' }); });
const q = (id) => screen.queryByTestId(id);
const get = (id) => screen.getByTestId(id);
const names = () => locations().map((l) => l.name);
const select = (name) => act(async () => { mapViewState.labelProps.onSelect(name); });
/** The view drawn again with the width changed under it: the hook reads `mapViewState.isMobile` at render. */
const atWidth = async (view, isMobile, extra = {}) => {
  mapViewState.isMobile = isMobile;
  await view.again(extra);
};
const regionOnly = { windowCardsByKey: cardsByKey(REGION_CARD) };
const openDrilldown = async () => {
  await click(get('wf-win-pill'));
  await click(get('wf-win-more'));
};
/** The coastal fixtures the Tide button needs. */
const tidal = () => locations().map((l) => ({ ...l, tideType: ['HIGH'] }));
const dust = () => [{
  type: 'DUST', label: 'Dust', date: TODAY, eventType: 'SUNSET', regions: ['North East', 'The Lakes'],
  locationNames: names(), detail: 'Dust detail', priority: 1,
}];

/** The Map after a door that names a topic it has not been sent yet. */
const renderWithWaitingDoor = async () => {
  const view = await renderMap();
  const planHandoff = {
    source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, nonce: 3, topicType: 'DUST',
  };
  await view.again({ planHandoff });
  return { view, planHandoff };
};

describe('Escape, two layers at once', () => {
  it('takes the selected topic first and the warning lens on the next press', async () => {
    await renderMap({ hotTopics: dust() });
    await click(get('map-warning-chip'));
    await click(get('window-warning-places-door'));
    await click(get('wf-topic-chip-DUST'));
    expect(get('wf-topic-chip-DUST')).toHaveAttribute('aria-pressed', 'true');
    expect(q('map-warn-lens')).not.toBeNull();

    await escape();
    expect(get('wf-topic-chip-DUST')).toHaveAttribute('aria-pressed', 'false');
    expect(q('map-warn-lens')).not.toBeNull();

    await escape();
    expect(q('map-warn-lens')).toBeNull();
  });

  it('spends a topic door still waiting for its topics', async () => {
    const { view, planHandoff } = await renderWithWaitingDoor();
    await escape();
    await view.again({ planHandoff, hotTopics: dust() });

    expect(get('wf-topic-chip-DUST')).toHaveAttribute('aria-pressed', 'false');
  });

  it('leaves focus where it is when it was not lost: the reader has moved to another control', async () => {
    await renderMap(regionOnly);
    await click(get('map-best-bet-why'));
    get('wf-filters-chip').focus();

    await escape();

    expect(q('map-best-bet-body')).toBeNull();
    expect(document.activeElement).toBe(get('wf-filters-chip'));
  });
});

describe('Escape, one rung at a time', () => {
  const card = () => q('probe-callout-name');
  const bestBet = () => q('map-best-bet-body');
  const pickOut = async () => {
    await click(get('map-warning-chip'));
    await click(get('window-warning-places-door'));
  };
  const dustTopic = () => get('wf-topic-chip-DUST');

  it('closes the Best bet reason before the place it sits over', async () => {
    await renderMap(regionOnly);
    await select('Bamburgh');
    await click(get('map-best-bet-why'));

    await escape();
    expect(bestBet()).toBeNull();
    expect(card()).not.toBeNull();

    await escape();
    expect(card()).toBeNull();
  });

  it('steps the region panel back, then closes the drilldown, then the place', async () => {
    await renderMap();
    await select('Bamburgh');
    await openDrilldown();
    await click(screen.getAllByTestId('wf-win-panel-row')[0]);

    await escape();
    expect(q('wf-reg-panel-back')).toBeNull();
    expect(q('wf-win-panel')).not.toBeNull();
    expect(card()).not.toBeNull();

    await escape();
    expect(q('wf-win-panel')).toBeNull();
    expect(card()).not.toBeNull();

    await escape();
    expect(card()).toBeNull();
  });

  it('closes the warning, or the Best bet reason, before a selected topic', async () => {
    await renderMap({ ...regionOnly, hotTopics: dust() });
    await click(dustTopic());
    await click(get('map-warning-chip'));

    await escape();
    expect(q('map-warning-region')).toBeNull();
    expect(dustTopic()).toHaveAttribute('aria-pressed', 'true');

    await click(get('map-best-bet-why'));
    await escape();
    expect(bestBet()).toBeNull();
    expect(dustTopic()).toHaveAttribute('aria-pressed', 'true');
  });

  it('closes the place before the warning lens', async () => {
    await renderMap();
    await pickOut();
    await select('Bamburgh');

    await escape();
    expect(card()).toBeNull();
    expect(q('map-warn-lens')).not.toBeNull();

    await escape();
    expect(q('map-warn-lens')).toBeNull();
  });

  it('leaves a waiting topic door standing when the press closed an earlier layer', async () => {
    const { view, planHandoff } = await renderWithWaitingDoor();
    await click(get('wf-filters-chip'));
    await escape();
    await view.again({ planHandoff, hotTopics: dust() });

    expect(dustTopic()).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('opening one layer closes the other', () => {
  it('opens Best bet over an open Filters menu, which closes', async () => {
    await renderMap(regionOnly);
    await click(get('wf-filters-chip'));
    expect(q('wf-filters-panel')).not.toBeNull();

    await click(get('map-best-bet-why'));

    expect(q('map-best-bet-body')).not.toBeNull();
    expect(q('wf-filters-panel')).toBeNull();
  });

  it('opens a fresh drilldown with no row remembered from the last one', async () => {
    await renderMap();
    await openDrilldown();
    await click(screen.getAllByTestId('wf-win-panel-row')[0]);
    await click(get('wf-reg-panel-back'));
    await click(get('wf-win-panel-close'));

    await openDrilldown();

    expect(document.activeElement).not.toHaveAttribute('data-testid', 'wf-win-panel-row');
  });
});

describe('selecting a place', () => {
  it('leaves a drilldown and the Best bet reason open on the desktop', async () => {
    await renderMap(regionOnly);
    await openDrilldown();
    await select('Bamburgh');
    expect(q('wf-win-panel')).not.toBeNull();

    await click(get('wf-win-panel-close'));
    await click(get('map-best-bet-why'));
    await select('Tynemouth');
    expect(q('map-best-bet-body')).not.toBeNull();
  });

  it('closes the Best bet reason on the phone, where the place sheet would cover it', async () => {
    mapViewState.isMobile = true;
    await renderMap(regionOnly);
    await click(get('map-best-bet-why'));

    await select('Bamburgh');

    expect(q('map-best-bet-body')).toBeNull();
  });

  it('closes the drilldown when the window then narrows to a phone', async () => {
    const view = await renderMap();
    await select('Bamburgh');
    await openDrilldown();
    expect(q('wf-win-panel')).not.toBeNull();

    await atWidth(view, true);

    expect(q('wf-win-panel')).toBeNull();
  });
});

describe('the width and the pane change under an open menu', () => {
  it('drops the Filters sheet when the hidden pane then narrows to a phone', async () => {
    const view = await renderMap();
    await click(get('wf-filters-chip'));
    await view.again({ panelShown: false });
    expect(q('wf-filters-panel')).not.toBeNull();

    await atWidth(view, true, { panelShown: false });
    // Back to the desktop, where the panel is drawn only while its menu is open (the mocked phone sheet draws always).
    await atWidth(view, false, { panelShown: false });

    expect(q('wf-filters-panel')).toBeNull();
  });

  it('collapses Ask when the window widens past the phone, and it stays collapsed back on the phone', async () => {
    mapViewState.isMobile = true;
    const view = await renderMap({ askOffered: true });
    await click(get('wf-map-peek-btn-ask'));
    expect(get('wf-map-peek-btn-ask')).toHaveAttribute('aria-expanded', 'true');

    await atWidth(view, false, { askOffered: true });
    await atWidth(view, true, { askOffered: true });

    expect(get('wf-map-peek-btn-ask')).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes a Legend that loses its panel, keeps focus on the pane, and does not reopen it', async () => {
    const view = await renderMap();
    await click(get('wf-legend-chip'));
    get('wf-legend-chip').focus();

    await view.again({ heat: { ...heatProp(), enabled: false } });
    expect(document.activeElement).toBe(document.querySelector('.wf-map-tab'));

    await view.again();
    expect(q('wf-legend-panel')).toBeNull();
  });
});

describe('a drilldown that closes under the reader', () => {
  const withoutSunset = () => {
    const heat = heatProp();
    return { ...heat, windows: heat.windows.filter((w) => w.targetType !== 'SUNSET') };
  };

  it('takes no focus back while a dialog stands over the map', async () => {
    const view = await renderMap();
    await openDrilldown();
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    document.body.appendChild(dialog);
    document.activeElement.blur();

    await view.again({ heat: withoutSunset(), date: TODAY, forecastDates: [TODAY, TOMORROW] });

    expect(q('wf-win-panel')).toBeNull();
    expect(document.activeElement).toBe(document.body);
    dialog.remove();
  });
});

describe('the phone Tide section closing by itself', () => {
  const heat = () => {
    const base = heatProp();
    const tide = { state: 'HIGH', direction: null, locationName: 'Bamburgh' };
    return { ...base, windows: base.windows.map((w) => ({ ...w, tide })) };
  };
  const props = (mapTideMode) => ({ locations: tidal(), mapTideMode, heat: heat() });
  const tideButton = () => get('wf-map-peek-btn-tide');
  const layersButton = () => get('wf-map-peek-btn-lay');

  const openTide = async () => {
    await click(tideButton());
    expect(within(get('wf-map-peek')).getByTestId('wf-map-peek-body')).toBeInTheDocument();
  };

  it('leaves focus alone when the Tide button never held it', async () => {
    mapViewState.isMobile = true;
    const view = await renderMap(props('always'));
    await openTide();
    layersButton().focus();

    await view.again(props('off'));

    expect(q('wf-map-peek-body')).toBeNull();
    expect(document.activeElement).toBe(layersButton());
  });

  it('leaves focus alone when the Tide button held it and then let it go', async () => {
    mapViewState.isMobile = true;
    const view = await renderMap(props('always'));
    await openTide();
    act(() => tideButton().focus());
    act(() => layersButton().focus());

    await view.again(props('off'));

    expect(document.activeElement).toBe(layersButton());
  });

  it('after one rescue, a later close leaves focus where the reader has moved it', async () => {
    mapViewState.isMobile = true;
    const view = await renderMap(props('always'));
    await openTide();
    act(() => tideButton().focus());
    await view.again(props('off'));
    expect(document.activeElement).toBe(get('wf-map-peek-btn-win'));

    await view.again(props('always'));
    await openTide();
    layersButton().focus();
    await view.again(props('off'));

    expect(document.activeElement).toBe(layersButton());
  });
});
