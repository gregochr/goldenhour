/**
 * `MapPhonePeek` in isolation (code-quality-plan.md §4.1, Phase 2f-6): the two chip-hidden hosts and their
 * restore chain, the peek sheet's pass-through of every group, the focus-return switch on the Ask mode, the Ask
 * section's open/toggle refusals, and the Windows and Tide bodies' gates. The MapView suites pin the real mounts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const seen = {};

vi.mock('../components/map/RegionsJump.jsx', () => ({
  default: (p) => {
    seen.regions = p;
    return <div data-testid="stub-regions" data-k={p.k} data-chip-hidden={String(p.chipHidden)} />;
  },
}));
vi.mock('../components/map/FiltersPopover.jsx', () => ({
  default: (p) => {
    seen.filters = p;
    return <div data-testid="stub-filters" data-k={p.k} data-chip-hidden={String(p.chipHidden)} />;
  },
}));
vi.mock('../components/map/MapPeekSheet.jsx', () => ({
  default: (p) => {
    seen.sheet = p;
    return (
      <div data-testid="stub-sheet" data-section={p.section} data-ask-mode={p.askMode} data-tide-visible={String(p.tideVisible)} data-pulse={String(p.tidePulse)}>
        <button type="button" onClick={p.onPressWindows}>press windows</button>
        <button type="button" onClick={p.onPressLayers}>press layers</button>
        <button type="button" onClick={p.onPressTide}>press tide</button>
        <button type="button" onClick={p.onTidePulseEnd}>pulse end</button>
        <button type="button" onFocus={p.onTideButtonFocus} onBlur={p.onTideButtonBlur}>tide button</button>
        <div data-testid="slot-ask-button">{p.askButton}</div>
        <div data-testid="slot-ask">{p.ask}</div>
        <div data-testid="slot-tide-button">{p.tideButtonContent}</div>
        <div data-testid="slot-tide">{p.tideBody}</div>
        <div data-testid="slot-other">{p.otherWindowContent}</div>
        <div data-testid="slot-windows">{p.windowsBody}</div>
        <div data-testid="slot-layers">{p.layersBody}</div>
      </div>
    );
  },
  OtherWindowValue: (p) => <span data-testid="stub-other" data-row={p.row?.id} data-verdict={p.verdict} />,
  MapPeekWindowsSection: (p) => {
    seen.windowsSection = p;
    return <div data-testid="stub-windows-section" data-heading={p.heading}>{p.topics}</div>;
  },
}));
vi.mock('../components/map/MapPeekTideSection.jsx', () => ({
  default: (p) => {
    seen.tideSection = p;
    return <div data-testid="stub-tide-section" data-locked={String(p.locked)} data-sunrise={p.sunriseTime} />;
  },
}));
vi.mock('../components/map/MapPeekAsk.jsx', () => ({
  default: (p) => {
    seen.ask = p;
    return <div data-testid="stub-ask" data-mode={p.mode} data-seen={p.seenError} />;
  },
  MapPeekAskButton: (p) => {
    seen.askButton = p;
    return <button type="button" data-testid="stub-ask-button" onClick={p.onPress}>ask</button>;
  },
}));
vi.mock('../components/map/MapTopicStrip.jsx', () => ({
  default: (p) => {
    seen.topicStrip = p;
    return <div data-testid="stub-topic-strip" data-variant={p.variant} data-open-default={String(p.openByDefault)} />;
  },
}));
vi.mock('../components/map/MapPhonePeekLayers.jsx', () => ({
  default: (p) => {
    seen.layers = p;
    return <div data-testid="stub-layers" data-count={p.layers.filterActiveCount} />;
  },
}));

import MapPhonePeek from '../components/map/MapPhonePeek.jsx';

const ref = (current = null) => ({ current });

function props(over = {}) {
  return {
    hosts: { regionsJumpProps: { k: 'regions' }, filtersPopoverProps: { k: 'filters' } },
    refs: {
      layersPeekBtnRef: ref(), askDoorRef: ref(), askButtonRef: ref(), windowsPeekBtnRef: ref(),
      tidePeekBtnRef: ref(), mapPaneRef: ref(),
    },
    section: null,
    askMode: 'idle',
    openMapMenu: null,
    setOpenMapMenu: vi.fn(),
    onPeekPress: vi.fn(),
    activeEvent: { id: 'ev-1', tide: { state: 'HIGH' }, served: true },
    ask: {
      rowOn: true,
      seenError: 'seen-err',
      onSeenError: vi.fn(),
      onOpenLocationSheet: null,
      onOpenSettings: null,
      setSelectedLocationName: vi.fn(),
    },
    tide: {
      shown: true,
      pulse: false,
      onPulseEnd: vi.fn(),
      onButtonFocus: vi.fn(),
      onButtonBlur: vi.fn(),
      model: { dimmed: [1, 2, 3] },
      sunriseTime: '06:01',
      sunsetTime: '19:45',
      locked: false,
      onSelectEv: vi.fn(),
      mode: 'auto',
      onModePress: vi.fn(),
    },
    windows: {
      otherRow: { id: 'other-1' },
      otherVerdict: 'Maybe',
      shaped: null,
      auroraAlertNight: null,
      auroraAlertLevel: null,
      nextTwo: [],
      noSolarEvent: false,
      rows: [{ id: 'ev-1', label: 'Tonight' }],
      verdicts: new Map(),
      onSelect: vi.fn(),
      onOpenDrilldown: vi.fn(),
      onOpenList: null,
      selectedCard: null,
      listSpotCount: vi.fn(() => 7),
      onPressList: vi.fn(),
      canLoadOlder: true,
      olderDayLabel: 'Mon 2',
      emptyOlderDayLabel: 'Sun 1',
      olderDayLoadingLabel: 'Sat 31',
      onLoadOlder: vi.fn(),
      ratedCounts: { x: 1 },
      auroraDoor: { door: true },
    },
    topics: {
      mounted: false,
      grid: { g: 1 },
      activeChip: { type: 'KING_TIDE' },
      chipTypes: ['KING_TIDE'],
      suppressed: true,
      lockedTypes: ['X'],
      onToggleType: vi.fn(),
      onPick: vi.fn(),
      onSelectHw: vi.fn(),
    },
    layers: {
      filterActiveCount: 4,
      heatOffered: true,
      unscoredLineShown: false,
      unscoredLineText: null,
      windowUnscored: false,
      colourKey: { label: 'k', low: 'a', high: 'b', gradient: 'g' },
      bigSeasShown: false,
      legendPicks: null,
      isAuroraMode: false,
      isAstroMode: false,
      stoodPoints: [],
    },
    ...over,
  };
}

beforeEach(() => {
  Object.keys(seen).forEach((k) => delete seen[k]);
});

describe('MapPhonePeek hosts', () => {
  it('mounts the Regions host chip-withheld with its own props', () => {
    render(<MapPhonePeek {...props()} />);
    const host = screen.getByTestId('stub-regions');
    expect(host.dataset.k).toBe('regions');
    expect(host.dataset.chipHidden).toBe('true');
  });

  it('mounts the Filters host chip-withheld with its own props', () => {
    render(<MapPhonePeek {...props()} />);
    const host = screen.getByTestId('stub-filters');
    expect(host.dataset.k).toBe('filters');
    expect(host.dataset.chipHidden).toBe('true');
  });

  it('mounts both hosts outside the peek sheet', () => {
    render(<MapPhonePeek {...props()} />);
    const sheet = screen.getByTestId('stub-sheet');
    expect(sheet.contains(screen.getByTestId('stub-regions'))).toBe(false);
    expect(sheet.contains(screen.getByTestId('stub-filters'))).toBe(false);
  });

  it('returns focus to the Layers peek button first', () => {
    const p = props();
    const layers = document.createElement('button');
    p.refs.layersPeekBtnRef.current = layers;
    p.refs.askDoorRef.current = document.createElement('button');
    p.refs.askButtonRef.current = document.createElement('button');
    render(<MapPhonePeek {...p} />);
    expect(seen.regions.restoreFallback()).toBe(layers);
    expect(seen.filters.restoreFallback()).toBe(layers);
  });

  it('falls back to the minimised line door when the Layers button is not drawn', () => {
    const p = props();
    const door = document.createElement('button');
    p.refs.askDoorRef.current = door;
    p.refs.askButtonRef.current = document.createElement('button');
    render(<MapPhonePeek {...p} />);
    expect(seen.filters.restoreFallback()).toBe(door);
  });

  it('falls back to the Ask button when neither the Layers button nor the door is drawn', () => {
    const p = props();
    const askButton = document.createElement('button');
    p.refs.askButtonRef.current = askButton;
    render(<MapPhonePeek {...p} />);
    expect(seen.regions.restoreFallback()).toBe(askButton);
  });
});

describe('MapPhonePeek sheet', () => {
  it('passes the section and the Ask mode to the sheet', () => {
    render(<MapPhonePeek {...props({ section: 'lay', askMode: 'expanded' })} />);
    const sheet = screen.getByTestId('stub-sheet');
    expect(sheet.dataset.section).toBe('lay');
    expect(sheet.dataset.askMode).toBe('expanded');
  });

  it('passes the tide gate and pulse to the sheet', () => {
    const p = props();
    p.tide.pulse = true;
    p.tide.shown = false;
    render(<MapPhonePeek {...p} />);
    const sheet = screen.getByTestId('stub-sheet');
    expect(sheet.dataset.tideVisible).toBe('false');
    expect(sheet.dataset.pulse).toBe('true');
  });

  it('routes the three peek presses through onPeekPress', () => {
    const p = props();
    render(<MapPhonePeek {...p} />);
    fireEvent.click(screen.getByRole('button', { name: 'press windows' }));
    fireEvent.click(screen.getByRole('button', { name: 'press layers' }));
    fireEvent.click(screen.getByRole('button', { name: 'press tide' }));
    expect(p.onPeekPress.mock.calls).toEqual([['win'], ['lay'], ['tide']]);
  });

  it('hands the pulse-end and focus handlers to the sheet unchanged', () => {
    const p = props();
    render(<MapPhonePeek {...p} />);
    fireEvent.click(screen.getByRole('button', { name: 'pulse end' }));
    const tideButton = screen.getByRole('button', { name: 'tide button' });
    fireEvent.focus(tideButton);
    fireEvent.blur(tideButton);
    expect(p.tide.onPulseEnd).toHaveBeenCalledTimes(1);
    expect(p.tide.onButtonFocus).toHaveBeenCalledTimes(1);
    expect(p.tide.onButtonBlur).toHaveBeenCalledTimes(1);
  });

  it('passes the same ref objects to the sheet buttons', () => {
    const p = props();
    render(<MapPhonePeek {...p} />);
    expect(seen.sheet.layersButtonRef).toBe(p.refs.layersPeekBtnRef);
    expect(seen.sheet.windowsButtonRef).toBe(p.refs.windowsPeekBtnRef);
    expect(seen.sheet.tideButtonRef).toBe(p.refs.tidePeekBtnRef);
  });

  it('shows the tide summary with the dimmed count on the Tide button', () => {
    render(<MapPhonePeek {...props()} />);
    expect(screen.getByTestId('slot-tide-button').textContent).toContain('High');
    expect(screen.getByTestId('slot-tide-button').textContent).toContain('· 3 dim');
  });

  it('drops the dimmed count on the Tide button when the reader is locked out', () => {
    const p = props();
    p.tide.locked = true;
    render(<MapPhonePeek {...p} />);
    expect(screen.getByTestId('slot-tide-button').textContent).not.toContain('dim');
  });

  it('shows the state word alone when the tide has no dimmed spots', () => {
    const p = props();
    p.tide.model = { dimmed: [] };
    render(<MapPhonePeek {...p} />);
    expect(screen.getByTestId('slot-tide-button').textContent).toBe('High');
  });

  it('passes the other window row and verdict to its button value', () => {
    render(<MapPhonePeek {...props()} />);
    const other = screen.getByTestId('stub-other');
    expect(other.dataset.row).toBe('other-1');
    expect(other.dataset.verdict).toBe('Maybe');
  });
});

describe('MapPhonePeek focus return', () => {
  it('returns to the minimised line door while an answer is minimised', () => {
    const p = props({ askMode: 'minimised' });
    render(<MapPhonePeek {...p} />);
    expect(seen.sheet.fallbackFocusRef).toBe(p.refs.askDoorRef);
  });

  it('returns to the Ask button when no answer is minimised', () => {
    const p = props();
    const askButton = document.createElement('button');
    p.refs.askButtonRef.current = askButton;
    render(<MapPhonePeek {...p} />);
    expect(seen.sheet.fallbackFocusRef.current).toBe(askButton);
  });

  it('returns to the Other windows button when the Ask button is disabled', () => {
    const p = props();
    const askButton = document.createElement('button');
    askButton.disabled = true;
    const windows = document.createElement('button');
    p.refs.askButtonRef.current = askButton;
    p.refs.windowsPeekBtnRef.current = windows;
    render(<MapPhonePeek {...p} />);
    expect(seen.sheet.fallbackFocusRef.current).toBe(windows);
  });

  it('returns to the Other windows button when the Ask button is not drawn', () => {
    const p = props();
    const windows = document.createElement('button');
    p.refs.windowsPeekBtnRef.current = windows;
    render(<MapPhonePeek {...p} />);
    expect(seen.sheet.fallbackFocusRef.current).toBe(windows);
  });
});

describe('MapPhonePeek Ask slots', () => {
  it('draws neither Ask slot when the Ask row is off', () => {
    const p = props();
    p.ask.rowOn = false;
    render(<MapPhonePeek {...p} />);
    expect(screen.queryByTestId('stub-ask-button')).toBeNull();
    expect(screen.queryByTestId('stub-ask')).toBeNull();
  });

  it('passes the mode, the seen error and the refs to the Ask button', () => {
    const p = props({ askMode: 'idle' });
    render(<MapPhonePeek {...p} />);
    expect(seen.askButton.mode).toBe('idle');
    expect(seen.askButton.seenError).toBe('seen-err');
    expect(seen.askButton.buttonRef).toBe(p.refs.askButtonRef);
  });

  it('passes the mode, the seen error and the refs to the Ask section', () => {
    const p = props({ askMode: 'minimised' });
    render(<MapPhonePeek {...p} />);
    expect(screen.getByTestId('stub-ask').dataset.mode).toBe('minimised');
    expect(seen.ask.seenError).toBe('seen-err');
    expect(seen.ask.onSeenError).toBe(p.ask.onSeenError);
    expect(seen.ask.buttonRef).toBe(p.refs.askButtonRef);
    expect(seen.ask.windowsRef).toBe(p.refs.windowsPeekBtnRef);
    expect(seen.ask.doorRef).toBe(p.refs.askDoorRef);
    expect(seen.ask.layersRef).toBe(p.refs.layersPeekBtnRef);
  });

  it('closes the Ask section by clearing the open menu', () => {
    const p = props();
    render(<MapPhonePeek {...p} />);
    seen.ask.onClose();
    expect(p.setOpenMapMenu).toHaveBeenCalledWith(null);
  });

  it('opens the Layers section from the Ask section', () => {
    const p = props();
    render(<MapPhonePeek {...p} />);
    seen.ask.onOpenLayers();
    expect(p.onPeekPress).toHaveBeenCalledWith('lay');
  });

  it('opens the Ask section and clears the selection when pressed on the line', () => {
    const p = props();
    render(<MapPhonePeek {...p} />);
    seen.ask.onOpen();
    expect(p.ask.setSelectedLocationName).toHaveBeenCalledWith(null);
    expect(p.setOpenMapMenu).toHaveBeenCalledWith('peek:ask');
  });

  it('refuses to open the Ask section over a dialog outside the pane', () => {
    const p = props();
    render(
      <>
        <div role="dialog" aria-modal="true">foreign</div>
        <MapPhonePeek {...p} />
      </>,
    );
    seen.ask.onOpen();
    expect(p.setOpenMapMenu).not.toHaveBeenCalled();
    expect(p.ask.setSelectedLocationName).not.toHaveBeenCalled();
  });

  it('opens the Ask section over a dialog that sits inside the pane', () => {
    const p = props();
    const pane = document.createElement('div');
    const inside = document.createElement('div');
    inside.setAttribute('role', 'dialog');
    inside.setAttribute('aria-modal', 'true');
    pane.appendChild(inside);
    document.body.appendChild(pane);
    p.refs.mapPaneRef.current = pane;
    render(<MapPhonePeek {...p} />);
    seen.ask.onOpen();
    expect(p.setOpenMapMenu).toHaveBeenCalledWith('peek:ask');
    pane.remove();
  });

  it('never closes the Ask section when asked to open it while it is open', () => {
    const p = props({ openMapMenu: 'peek:ask' });
    render(<MapPhonePeek {...p} />);
    seen.ask.onOpen();
    expect(p.setOpenMapMenu).toHaveBeenCalledWith('peek:ask');
    expect(p.setOpenMapMenu).not.toHaveBeenCalledWith(null);
  });

  it('opens the Ask section from its peek button when it is closed', () => {
    const p = props();
    render(<MapPhonePeek {...p} />);
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    expect(p.ask.setSelectedLocationName).toHaveBeenCalledWith(null);
    expect(p.setOpenMapMenu).toHaveBeenCalledWith('peek:ask');
  });

  it('refuses to open the Ask section from its peek button over a foreign dialog', () => {
    const p = props();
    render(
      <>
        <div role="dialog" aria-modal="true">foreign</div>
        <MapPhonePeek {...p} />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    expect(p.setOpenMapMenu).not.toHaveBeenCalled();
  });

  it('closes the Ask section from its peek button when it is open', () => {
    const p = props({ openMapMenu: 'peek:ask' });
    render(<MapPhonePeek {...p} />);
    fireEvent.click(screen.getByRole('button', { name: 'ask' }));
    expect(p.setOpenMapMenu).toHaveBeenCalledWith(null);
    expect(p.ask.setSelectedLocationName).not.toHaveBeenCalled();
  });

  it('gives the answer no plan actions when neither handler is wired', () => {
    render(<MapPhonePeek {...props()} />);
    expect(seen.ask.planActions).toEqual({ openInPlan: undefined, setPostcode: undefined });
  });

  it('opens a card in Plan through the location sheet', () => {
    const p = props();
    p.ask.onOpenLocationSheet = vi.fn();
    render(<MapPhonePeek {...p} />);
    seen.ask.planActions.openInPlan({
      locationId: 4, name: 'Bamburgh', regionName: 'Coast', date: '2026-12-05', targetType: 'SUNRISE',
    });
    expect(p.ask.onOpenLocationSheet).toHaveBeenCalledWith({
      id: 4, name: 'Bamburgh', regionName: 'Coast', inPlan: true, date: '2026-12-05', targetType: 'SUNRISE',
    });
  });

  it('defaults a card without a location id or region to null', () => {
    const p = props();
    p.ask.onOpenLocationSheet = vi.fn();
    render(<MapPhonePeek {...p} />);
    seen.ask.planActions.openInPlan({ name: 'Bamburgh', date: 'd', targetType: 'SUNSET' });
    expect(p.ask.onOpenLocationSheet).toHaveBeenCalledWith({
      id: null, name: 'Bamburgh', regionName: null, inPlan: true, date: 'd', targetType: 'SUNSET',
    });
  });

  it('opens Settings for the postcode without passing the press event on', () => {
    const p = props();
    p.ask.onOpenSettings = vi.fn();
    render(<MapPhonePeek {...p} />);
    seen.ask.planActions.setPostcode('event');
    expect(p.ask.onOpenSettings).toHaveBeenCalledWith();
  });
});

describe('MapPhonePeek Tide body', () => {
  it('passes the active row, times, model and handler to the Tide section', () => {
    const p = props();
    render(<MapPhonePeek {...p} />);
    expect(seen.tideSection.tide).toEqual({ state: 'HIGH' });
    expect(seen.tideSection.activeRow).toBe(p.activeEvent);
    expect(seen.tideSection.sunriseTime).toBe('06:01');
    expect(seen.tideSection.sunsetTime).toBe('19:45');
    expect(seen.tideSection.model).toBe(p.tide.model);
    expect(seen.tideSection.onSelectEv).toBe(p.tide.onSelectEv);
    expect(seen.tideSection.focusTargetRef).toBe(p.refs.tidePeekBtnRef);
  });

  it('marks the Tide section locked for a LITE reader', () => {
    const p = props();
    p.tide.locked = true;
    render(<MapPhonePeek {...p} />);
    expect(screen.getByTestId('stub-tide-section').dataset.locked).toBe('true');
  });

  it('passes a null tide when there is no active row', () => {
    render(<MapPhonePeek {...props({ activeEvent: null })} />);
    expect(seen.tideSection.tide).toBeNull();
  });
});

describe('MapPhonePeek Windows body', () => {
  it('passes the rows, verdicts and active id to the Windows section', () => {
    const p = props();
    render(<MapPhonePeek {...p} />);
    expect(seen.windowsSection.rows).toBe(p.windows.rows);
    expect(seen.windowsSection.verdicts).toBe(p.windows.verdicts);
    expect(seen.windowsSection.activeId).toBe('ev-1');
    expect(seen.windowsSection.onSelect).toBe(p.windows.onSelect);
  });

  it('passes the older-day values through', () => {
    const p = props();
    render(<MapPhonePeek {...p} />);
    expect(seen.windowsSection.canLoadOlder).toBe(true);
    expect(seen.windowsSection.olderDayLabel).toBe('Mon 2');
    expect(seen.windowsSection.emptyOlderDayLabel).toBe('Sun 1');
    expect(seen.windowsSection.olderDayLoadingLabel).toBe('Sat 31');
    expect(seen.windowsSection.onLoadOlderDay).toBe(p.windows.onLoadOlder);
  });

  it('passes the rated counts, aurora door and aurora alert through', () => {
    const p = props();
    p.windows.auroraAlertNight = 'night';
    p.windows.auroraAlertLevel = 'RED';
    render(<MapPhonePeek {...p} />);
    expect(seen.windowsSection.ratedCounts).toBe(p.windows.ratedCounts);
    expect(seen.windowsSection.auroraDoor).toBe(p.windows.auroraDoor);
    expect(seen.windowsSection.auroraAlertNight).toBe('night');
    expect(seen.windowsSection.auroraAlertLevel).toBe('RED');
  });

  it('has no active id without an active row', () => {
    render(<MapPhonePeek {...props({ activeEvent: null })} />);
    expect(seen.windowsSection.activeId).toBeNull();
  });

  it('offers the drilldown for a served row', () => {
    const p = props();
    render(<MapPhonePeek {...p} />);
    expect(seen.windowsSection.onOpenDrilldown).toBe(p.windows.onOpenDrilldown);
  });

  it('withholds the drilldown for an unserved row', () => {
    render(<MapPhonePeek {...props({ activeEvent: { id: 'ev-1', served: false } })} />);
    expect(seen.windowsSection.onOpenDrilldown).toBeNull();
  });

  it('withholds the drilldown without an active row', () => {
    render(<MapPhonePeek {...props({ activeEvent: null })} />);
    expect(seen.windowsSection.onOpenDrilldown).toBeNull();
  });

  it('leaves the heading empty when there is no landing header and solar rows exist', () => {
    render(<MapPhonePeek {...props()} />);
    expect(screen.getByTestId('stub-windows-section').dataset.heading).toBe('');
  });

  it('names a night-only list by its first row', () => {
    const p = props();
    p.windows.noSolarEvent = true;
    render(<MapPhonePeek {...p} />);
    expect(screen.getByTestId('stub-windows-section').dataset.heading).toBe('Tonight');
  });

  it('leaves a night-only heading empty when its first row has no label', () => {
    const p = props();
    p.windows.noSolarEvent = true;
    p.windows.rows = [{ id: 'ev-1' }];
    render(<MapPhonePeek {...p} />);
    expect(screen.getByTestId('stub-windows-section').dataset.heading).toBe('');
  });

  it('leaves a night-only heading empty when there are no rows', () => {
    const p = props();
    p.windows.noSolarEvent = true;
    p.windows.rows = [];
    render(<MapPhonePeek {...p} />);
    expect(screen.getByTestId('stub-windows-section').dataset.heading).toBe('');
  });

  it('names the landing header when two windows follow', () => {
    const p = props();
    p.windows.nextTwo = [{ row: { date: '2026-12-05', eventType: 'SUNRISE' } }];
    render(<MapPhonePeek {...p} />);
    expect(screen.getByTestId('stub-windows-section').dataset.heading).toBe('Your next window');
  });

  it('offers no list door without a list handler', () => {
    const p = props({ section: 'win' });
    p.windows.selectedCard = { id: 1 };
    render(<MapPhonePeek {...p} />);
    expect(seen.windowsSection.listDoor).toBeNull();
  });

  it('offers no list door without a selected card', () => {
    const p = props({ section: 'win' });
    p.windows.onOpenList = vi.fn();
    render(<MapPhonePeek {...p} />);
    expect(seen.windowsSection.listDoor).toBeNull();
  });

  it('offers no list door while another section is open', () => {
    const p = props({ section: 'lay' });
    p.windows.onOpenList = vi.fn();
    p.windows.selectedCard = { id: 1 };
    render(<MapPhonePeek {...p} />);
    expect(seen.windowsSection.listDoor).toBeNull();
  });

  it('offers the list door with the spot count in the Windows section', () => {
    const p = props({ section: 'win' });
    p.windows.onOpenList = vi.fn();
    p.windows.selectedCard = { id: 1 };
    render(<MapPhonePeek {...p} />);
    expect(seen.windowsSection.listDoor).toEqual({ count: 7, onOpen: p.windows.onPressList });
  });

  it('mounts no topic strip while the phone shows no topics', () => {
    render(<MapPhonePeek {...props()} />);
    expect(screen.queryByTestId('stub-topic-strip')).toBeNull();
  });

  it('mounts the sheet-variant topic strip with its inputs', () => {
    const p = props();
    p.topics.mounted = true;
    render(<MapPhonePeek {...p} />);
    expect(screen.getByTestId('stub-topic-strip').dataset.variant).toBe('sheet');
    expect(seen.topicStrip.grid).toBe(p.topics.grid);
    expect(seen.topicStrip.selectedType).toBe('KING_TIDE');
    expect(seen.topicStrip.currentTypes).toBe(p.topics.chipTypes);
    expect(seen.topicStrip.openByDefault).toBe(true);
    expect(seen.topicStrip.onToggleType).toBe(p.topics.onToggleType);
    expect(seen.topicStrip.lockedTopicTypes).toBe(p.topics.lockedTypes);
    expect(seen.topicStrip.onPick).toBe(p.topics.onPick);
    expect(seen.topicStrip.onSelectHw).toBe(p.topics.onSelectHw);
    expect(seen.topicStrip.doorPopup).toBe(false);
  });

  it('has no selected topic type without an active chip', () => {
    const p = props();
    p.topics.mounted = true;
    p.topics.activeChip = null;
    render(<MapPhonePeek {...p} />);
    expect(seen.topicStrip.selectedType).toBeNull();
  });

  it('disables the strip door when the Tide button is not shown', () => {
    const p = props();
    p.topics.mounted = true;
    p.tide.shown = false;
    render(<MapPhonePeek {...p} />);
    expect(seen.topicStrip.doorDisabled).toBe(true);
  });

  it('keeps the strip door enabled while the Tide button is shown', () => {
    const p = props();
    p.topics.mounted = true;
    render(<MapPhonePeek {...p} />);
    expect(seen.topicStrip.doorDisabled).toBe(false);
  });

  it('marks the strip upsell open while the Tide section is open', () => {
    const p = props({ openMapMenu: 'peek:tide' });
    p.topics.mounted = true;
    render(<MapPhonePeek {...p} />);
    expect(seen.topicStrip.upsellOpen).toBe(true);
  });

  it('marks the strip upsell closed otherwise', () => {
    const p = props({ openMapMenu: 'peek:win' });
    p.topics.mounted = true;
    render(<MapPhonePeek {...p} />);
    expect(seen.topicStrip.upsellOpen).toBe(false);
  });

  it('focuses the Other windows button when the strip hands focus back', () => {
    const p = props();
    p.topics.mounted = true;
    const windows = document.createElement('button');
    document.body.appendChild(windows);
    const focus = vi.spyOn(windows, 'focus');
    p.refs.windowsPeekBtnRef.current = windows;
    render(<MapPhonePeek {...p} />);
    seen.topicStrip.fallbackFocus();
    expect(document.activeElement).toBe(windows);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    windows.remove();
  });

  it('focuses the map pane when the Other windows button is gone', () => {
    const p = props();
    p.topics.mounted = true;
    const pane = document.createElement('div');
    pane.tabIndex = -1;
    document.body.appendChild(pane);
    const focus = vi.spyOn(pane, 'focus');
    p.refs.mapPaneRef.current = pane;
    render(<MapPhonePeek {...p} />);
    seen.topicStrip.fallbackFocus();
    expect(document.activeElement).toBe(pane);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    pane.remove();
  });

  it('hands focus nowhere when neither target exists', () => {
    const p = props();
    p.topics.mounted = true;
    render(<MapPhonePeek {...p} />);
    expect(() => seen.topicStrip.fallbackFocus()).not.toThrow();
  });
});

describe('MapPhonePeek Layers body', () => {
  it('passes the Layers inputs through', () => {
    const p = props();
    render(<MapPhonePeek {...p} />);
    expect(seen.layers.layers).toBe(p.layers);
    expect(screen.getByTestId('stub-layers').dataset.count).toBe('4');
  });

  it('passes the Tide mode row its locked flag, saved mode and press handler', () => {
    const p = props();
    p.tide.locked = true;
    p.tide.mode = 'off';
    render(<MapPhonePeek {...p} />);
    expect(seen.layers.tide).toEqual({ locked: true, mode: 'off', onModePress: p.tide.onModePress });
  });

  it('hands the open-menu writer to the Layers rows', () => {
    const p = props();
    render(<MapPhonePeek {...p} />);
    expect(seen.layers.setOpenMapMenu).toBe(p.setOpenMapMenu);
  });
});
