/**
 * `MapPhonePeekLayers` in isolation (code-quality-plan.md §4.1, Phase 2f-6): the Layers section's door rows, the
 * Tide mode segment's locked and plain forks, and each key row's show/hide gate. The MapView suites pin the real mount.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

vi.mock('../components/guide/GuideLink.jsx', () => ({
  GuideWhy: (p) => <span data-testid={p.testId} data-section={p.section} />,
}));
vi.mock('../components/subregions/SubRegionActions.jsx', () => ({
  SubRegionActionButton: (p) => <button type="button" data-testid={p.testId} className={p.className}>choose</button>,
}));

import MapPhonePeekLayers from '../components/map/MapPhonePeekLayers.jsx';
import { VERDICT_WORDS } from '../utils/verdictWords.js';

function layers(over = {}) {
  return {
    filterActiveCount: 0,
    heatOffered: false,
    unscoredLineShown: false,
    unscoredLineText: 'Not rated yet',
    windowUnscored: false,
    colourKey: {
      label: 'Colour key: low to high', low: 'low', high: 'high', gradient: 'linear-gradient(red, blue)',
    },
    bigSeasShown: false,
    legendPicks: null,
    isAuroraMode: false,
    isAstroMode: false,
    stoodPoints: [],
    ...over,
  };
}

function renderLayers({ layersOver = {}, tideOver = {}, setOpenMapMenu = vi.fn() } = {}) {
  const tide = {
    locked: false, mode: 'auto', onModePress: vi.fn(), ...tideOver,
  };
  render(<MapPhonePeekLayers layers={layers(layersOver)} tide={tide} setOpenMapMenu={setOpenMapMenu} />);
  return { tide, setOpenMapMenu };
}

describe('MapPhonePeekLayers door rows', () => {
  it('opens the Regions sheet from its row', () => {
    const { setOpenMapMenu } = renderLayers();
    fireEvent.click(screen.getByRole('button', { name: /Regions/ }));
    expect(setOpenMapMenu).toHaveBeenCalledWith('jump');
  });

  it('opens the Filters sheet from its row', () => {
    const { setOpenMapMenu } = renderLayers();
    fireEvent.click(screen.getByRole('button', { name: /Filters/ }));
    expect(setOpenMapMenu).toHaveBeenCalledWith('filters');
  });

  it('shows no count on the Filters row when no filter is active', () => {
    renderLayers();
    expect(screen.getByTestId('wf-map-peek-lay-filters').textContent).toBe('Filters');
  });

  it('shows the active filter count on the Filters row', () => {
    renderLayers({ layersOver: { filterActiveCount: 3 } });
    expect(screen.getByTestId('wf-map-peek-lay-filters').textContent).toBe('Filters (3)');
  });
});

describe('MapPhonePeekLayers Tide mode', () => {
  it('draws the Auto, Always and Off buttons in a Tide group', () => {
    renderLayers();
    const group = screen.getByRole('group', { name: 'Tide' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['Auto', 'Always', 'Off']);
  });

  it('presses only the saved mode', () => {
    renderLayers({ tideOver: { mode: 'always' } });
    expect(screen.getByRole('button', { name: 'Always' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Auto' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Always' }).classList.contains('on')).toBe(true);
    expect(screen.getByRole('button', { name: 'Auto' }).classList.contains('on')).toBe(false);
  });

  it('reports the pressed mode', () => {
    const { tide } = renderLayers();
    fireEvent.click(screen.getByRole('button', { name: 'Off' }));
    expect(tide.onModePress).toHaveBeenCalledWith('off');
  });

  it('shows the Auto hint to a reader who can use the tide', () => {
    renderLayers();
    expect(screen.getByTestId('wf-map-peek-tide-hint').textContent).toContain(`Auto: shown when the light is ${VERDICT_WORDS.MAYBE}`);
  });

  it('draws the segment bare, with no Pro pill, for a reader who can use the tide', () => {
    renderLayers();
    expect(screen.queryByTestId('wf-map-peek-tide-mode-wrap')).toBeNull();
    expect(screen.queryByTestId('wf-map-peek-tide-mode-upsell')).toBeNull();
  });

  it('wraps a locked reader\'s segment with a Pro pill and no hint', () => {
    renderLayers({ tideOver: { locked: true } });
    expect(within(screen.getByTestId('wf-map-peek-tide-mode-wrap')).getByRole('group', { name: 'Tide' })).toBeTruthy();
    expect(screen.getByTestId('wf-map-peek-tide-mode-upsell').textContent).toBe('Pro');
    expect(screen.queryByTestId('wf-map-peek-tide-hint')).toBeNull();
  });

  it('disables every button and presses none for a locked reader', () => {
    renderLayers({ tideOver: { locked: true, mode: 'always' } });
    ['Auto', 'Always', 'Off'].forEach((name) => {
      const button = screen.getByRole('button', { name });
      expect(button.disabled).toBe(true);
      expect(button.getAttribute('aria-pressed')).toBe('false');
    });
  });
});

describe('MapPhonePeekLayers heat keys', () => {
  it('draws no heat rows when the heat field is not offered', () => {
    renderLayers({ layersOver: { unscoredLineShown: true } });
    expect(screen.queryByTestId('wf-map-peek-heat-unscored')).toBeNull();
    expect(screen.queryByTestId('wf-map-peek-legend')).toBeNull();
  });

  it('draws the unscored line with its words', () => {
    renderLayers({ layersOver: { heatOffered: true, unscoredLineShown: true } });
    expect(screen.getByTestId('wf-map-peek-heat-unscored').textContent).toBe('Not rated yet');
  });

  it('draws no unscored line when it is not shown', () => {
    renderLayers({ layersOver: { heatOffered: true } });
    expect(screen.queryByTestId('wf-map-peek-heat-unscored')).toBeNull();
  });

  it('draws the colour key as one labelled image with its ramp', () => {
    renderLayers({ layersOver: { heatOffered: true } });
    const legend = screen.getByRole('img', { name: 'Colour key: low to high' });
    expect(legend.textContent).toBe('Legendlowhigh');
    expect(screen.getByTestId('wf-map-peek-legend-ramp').style.background).toContain('linear-gradient');
    expect(screen.getByTestId('wf-map-peek-legend-ramp')).not.toHaveClass('wf-map-key-ramp-aurora');
  });

  it('gives an aurora key\'s ramp the edge class', () => {
    renderLayers({ layersOver: { heatOffered: true, colourKey: { label: 'Colour key: 1 to 5', low: '1★', high: '5★', gradient: 'linear-gradient(red, blue)', aurora: true } } });
    expect(screen.getByTestId('wf-map-peek-legend-ramp')).toHaveClass('wf-map-key-ramp', 'wf-map-key-ramp-aurora');
  });

  it('draws no colour key on an unscored window', () => {
    renderLayers({ layersOver: { heatOffered: true, windowUnscored: true } });
    expect(screen.queryByTestId('wf-map-peek-legend')).toBeNull();
  });
});

describe('MapPhonePeekLayers big seas', () => {
  it('draws the big-seas key while chips are drawn', () => {
    renderLayers({ layersOver: { bigSeasShown: true } });
    expect(screen.getByTestId('wf-map-peek-bigseas').textContent).toContain('waves onto a pier or lighthouse');
  });

  it('draws no big-seas key otherwise', () => {
    renderLayers();
    expect(screen.queryByTestId('wf-map-peek-bigseas')).toBeNull();
  });
});

describe('MapPhonePeekLayers sub-regions key', () => {
  it('draws nothing for an unshaped body', () => {
    renderLayers();
    expect(screen.queryByTestId('wf-map-peek-picks')).toBeNull();
    expect(screen.queryByTestId('wf-map-peek-picks-note')).toBeNull();
  });

  it('draws nothing in aurora mode', () => {
    renderLayers({ layersOver: { legendPicks: { allowed: 2, total: 5 }, isAuroraMode: true } });
    expect(screen.queryByTestId('wf-map-peek-picks')).toBeNull();
  });

  it('draws the outside swatch with its Pro pill and guide link', () => {
    renderLayers({ layersOver: { legendPicks: { allowed: 2, total: 5 } } });
    const outside = screen.getByTestId('wf-map-peek-picks-outside');
    expect(outside.textContent).toContain('outside your sub-regions');
    expect(within(outside).getByText('Pro')).toBeTruthy();
    expect(within(outside).getByTestId('guide-why-outside').dataset.section).toBe('subRegions');
  });

  it('draws the yours row and the note, but no action, when sub-regions are chosen', () => {
    renderLayers({ layersOver: { legendPicks: { allowed: 2, total: 5 } } });
    expect(screen.getByTestId('wf-map-peek-picks-yours').textContent).toContain('your sub-regions');
    expect(screen.getByTestId('wf-map-peek-picks-note').textContent).toContain('Pro rates all 5');
    expect(screen.queryByTestId('wf-map-peek-picks-action')).toBeNull();
  });

  it('draws the choose action, but no yours row, when no sub-region is chosen', () => {
    renderLayers({ layersOver: { legendPicks: { allowed: 0, total: 5 } } });
    expect(screen.queryByTestId('wf-map-peek-picks-yours')).toBeNull();
    expect(screen.getByTestId('wf-map-peek-picks-note').textContent).toContain('Choose your sub-regions');
    expect(screen.getByTestId('wf-map-peek-picks-action').className).toBe('wf-btn wf-btn--secondary');
  });
});

describe('MapPhonePeekLayers ground key', () => {
  it('draws no ground key without the heat field', () => {
    renderLayers({ layersOver: { stoodPoints: [1] } });
    expect(screen.queryByTestId('wf-map-peek-ground')).toBeNull();
  });

  it('draws no ground key on a night window', () => {
    renderLayers({ layersOver: { heatOffered: true, isAuroraMode: true } });
    expect(screen.queryByTestId('wf-map-peek-ground')).toBeNull();
  });

  it('draws no ground key on an astro window', () => {
    renderLayers({ layersOver: { heatOffered: true, isAstroMode: true } });
    expect(screen.queryByTestId('wf-map-peek-ground')).toBeNull();
  });

  it('draws the hatch and no-places items on a rated window', () => {
    renderLayers({ layersOver: { heatOffered: true } });
    const ground = screen.getByTestId('wf-map-peek-ground');
    expect(ground.textContent).toContain('not rated yet');
    expect(ground.textContent).toContain('no places');
    expect(screen.queryByTestId('wf-map-peek-standdown')).toBeNull();
  });

  it('adds the stood-down item when places are stood down', () => {
    renderLayers({ layersOver: { heatOffered: true, stoodPoints: [1, 2] } });
    expect(screen.getByTestId('wf-map-peek-standdown').textContent).toContain('stood down by the weather');
    expect(screen.getByTestId('wf-map-peek-ground').textContent).toContain('not rated yet');
  });

  it('keeps only the stood-down item on a whole-window stand-down', () => {
    renderLayers({ layersOver: { heatOffered: true, windowUnscored: true, stoodPoints: [1] } });
    const ground = screen.getByTestId('wf-map-peek-ground');
    expect(ground.textContent).toContain('stood down by the weather');
    expect(ground.textContent).not.toContain('not rated yet');
  });

  it('draws no ground key on an unscored window with nothing stood down', () => {
    renderLayers({ layersOver: { heatOffered: true, windowUnscored: true } });
    expect(screen.queryByTestId('wf-map-peek-ground')).toBeNull();
  });
});
