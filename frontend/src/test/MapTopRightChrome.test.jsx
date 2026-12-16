/**
 * `MapTopRightChrome` in isolation (code-quality-plan.md §4.1, Phase 2f-3): child order, the List button's
 * absent / enabled / greyed states, and the toolbar cluster's gates. The MapView suites pin the real mounts.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('../components/map/RegionsJump.jsx', () => ({
  default: (p) => <div data-testid="stub-regions" data-x={p.x} />,
}));
vi.mock('../components/map/FiltersPopover.jsx', () => ({
  default: (p) => <div data-testid="stub-filters" data-y={p.y} />,
}));

import MapTopRightChrome from '../components/map/MapTopRightChrome.jsx';

const COLOUR_KEY = {
  label: 'Colour key: the field runs from Poor to Worth it',
  low: 'Poor',
  high: 'Worth it',
  gradient: 'linear-gradient(90deg, rgb(1, 2, 3), rgb(4, 5, 6))',
};

function renderChrome({ list = {}, toolbar = {} } = {}) {
  return render(
    <MapTopRightChrome
      regionsJumpProps={{ x: 'rj' }}
      filtersPopoverProps={{ y: 'fp' }}
      list={{ offered: true, reason: null, onPress: vi.fn(), ...list }}
      toolbar={{
        heatOffered: true,
        unscoredLineShown: false,
        unscoredLineText: 'This event is not scored yet',
        windowUnscored: false,
        colourKey: COLOUR_KEY,
        ...toolbar,
      }}
    />,
  );
}

describe('MapTopRightChrome', () => {
  it('mounts the children in order and passes the prop bundles through', () => {
    renderChrome();
    const kids = Array.from(screen.getByTestId('wf-map-chrome-tr').children).map((c) => c.dataset.testid);
    expect(kids).toEqual(['stub-regions', 'map-list-button', 'wf-map-toolbar', 'stub-filters']);
    expect(screen.getByTestId('stub-regions').dataset.x).toBe('rj');
    expect(screen.getByTestId('stub-filters').dataset.y).toBe('fp');
  });

  it('draws no List button without a shell to open it', () => {
    renderChrome({ list: { offered: false } });
    expect(screen.queryByTestId('map-list-button')).toBeNull();
    expect(screen.queryByTestId('map-list-why')).toBeNull();
  });

  it('presses the handler when the list can open', () => {
    const onPress = vi.fn();
    renderChrome({ list: { onPress } });
    const btn = screen.getByTestId('map-list-button');
    expect(btn.getAttribute('aria-haspopup')).toBe('dialog');
    expect(btn.hasAttribute('aria-disabled')).toBe(false);
    expect(btn.hasAttribute('aria-describedby')).toBe(false);
    expect(btn.hasAttribute('title')).toBe(false);
    fireEvent.click(btn);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('greys the button with the reason said, and does not press', () => {
    const onPress = vi.fn();
    renderChrome({ list: { reason: 'A past window has no spot list', onPress } });
    const btn = screen.getByTestId('map-list-button');
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    expect(btn.getAttribute('aria-describedby')).toBe('wf-map-list-why');
    expect(btn.getAttribute('title')).toBe('A past window has no spot list');
    const why = screen.getByTestId('map-list-why');
    expect(why.id).toBe('wf-map-list-why');
    expect(why.className).toContain('sr-only');
    expect(why.textContent).toBe('A past window has no spot list');
    fireEvent.click(btn);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('draws no toolbar when the heat field is not offered', () => {
    renderChrome({ toolbar: { heatOffered: false } });
    expect(screen.queryByTestId('wf-map-toolbar')).toBeNull();
  });

  it('draws no empty cluster for an unscored window with no line (High water)', () => {
    renderChrome({ toolbar: { windowUnscored: true, unscoredLineShown: false } });
    expect(screen.queryByTestId('wf-map-toolbar')).toBeNull();
    expect(screen.queryByTestId('wf-map-heat-legend')).toBeNull();
  });

  it('replaces the key with the unscored line', () => {
    renderChrome({ toolbar: { windowUnscored: true, unscoredLineShown: true } });
    expect(screen.getByTestId('wf-map-toolbar')).toBeTruthy();
    expect(screen.getByTestId('wf-map-heat-unscored').textContent).toBe('This event is not scored yet');
    expect(screen.queryByTestId('wf-map-heat-legend')).toBeNull();
  });

  it('draws the key with its ramp and label for a scored window', () => {
    renderChrome();
    expect(screen.queryByTestId('wf-map-heat-unscored')).toBeNull();
    const key = screen.getByTestId('wf-map-heat-legend');
    expect(key.getAttribute('role')).toBe('img');
    expect(key.getAttribute('aria-label')).toBe(COLOUR_KEY.label);
    expect(key.textContent).toBe('PoorWorth it');
    expect(screen.getByTestId('wf-map-heat-legend-ramp').style.background).toContain('linear-gradient');
    expect(screen.getByTestId('wf-map-heat-legend-ramp')).not.toHaveClass('wf-map-key-ramp-aurora');
  });

  it('gives an AURORA key\'s ramp the legend bar\'s edge class (its pale 5-star end is 1.12:1 on a light page)', () => {
    renderChrome({ toolbar: { colourKey: { ...COLOUR_KEY, aurora: true } } });
    expect(screen.getByTestId('wf-map-heat-legend-ramp')).toHaveClass('wf-map-key-ramp', 'wf-map-key-ramp-aurora');
  });
});
