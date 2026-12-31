import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import ShellThisWeek from '../components/shell/ShellThisWeek.jsx';
import { formatRelativeAge } from '../utils/relativeTime.js';

const seen = vi.hoisted(() => ({}));
vi.mock('../components/shell/ThisWeekBar.jsx', () => ({ default: (props) => { seen.bar = props; return null; } }));
vi.mock('../components/shell/PlanSafetyNote.jsx', () => ({ default: (props) => { seen.note = props; return null; } }));
vi.mock('../components/shell/PaneStatus.jsx', () => ({ default: (props) => { seen.status = props; return null; } }));
vi.mock('../components/WindowFirstHeatStrip.jsx', () => ({
  default: (props) => { seen.strip = props; return <div data-testid="strip" />; },
}));

const fn = () => vi.fn();

async function mount(over = {}) {
  const props = {
    setWeekNode: fn(), isMobile: false, generatedAt: '2026-10-05T12:00:00', weekBest: { date: '2026-10-05', eventType: 'SUNSET' },
    openWeekBest: fn(), furtherAheadJumpLabel: 'Further ahead', openFurtherAhead: fn(), watchingCount: 2,
    comingUpBadge: { band: 'announce', count: 2 }, safety: { note: 'High water' }, heatStripCards: [{ key: 'k' }],
    heatPointSets: new Map([['p', 1]]), heatUnratedSets: new Map([['u', 1]]), heatStoodSets: new Map([['s', 1]]),
    heatGroundSets: new Map([['g', 1]]), picksFacts: { allowed: 1, total: 2 }, heatSpots: [{ id: 1 }],
    reachById: new Map([[1, 1]]), effectiveReachById: new Map([[2, 2]]), hotTopics: [{ id: 'h' }],
    comingUpEntries: [{ id: 'e' }], comingUpEntryIds: ['e'], planWindowKeys: new Set(['k']), showOnMap: fn(),
    forecastDates: ['2026-10-05'], setGraduatedIds: fn(), openQuietDays: new Set(['d']), toggleQuietDay: fn(), laneBlocks: { open: new Set(), toggle: fn() },
    openWindowOnMap: fn(), openYourPlace: fn(), askHighlight: new Map([['k', 1]]), todayStr: '2026-10-05',
    light: { sunrise: '07:00' }, origin: { name: 'Lakes', baseName: 'Keswick' }, homeCoords: { lat: 1, lon: 2 },
    picksLocked: true, searchHeld: false, setSearchSeed: fn(), loading: false, empty: true, phase: 'drawn', onStripDrawn: fn(),
    ...over,
  };
  render(<ShellThisWeek {...props} />);
  await screen.findByTestId('strip');
  return props;
}

describe('ShellThisWeek', () => {
  it('hands the bar, the safety note and the status their own values', async () => {
    const props = await mount();

    expect(seen.bar).toStrictEqual({
      isMobile: false, age: formatRelativeAge('2026-10-05T12:00:00'), weekBest: props.weekBest, openWeekBest: props.openWeekBest,
      furtherAheadJumpLabel: 'Further ahead', openFurtherAhead: props.openFurtherAhead, watchingCount: 2,
      comingUpBadge: props.comingUpBadge,
    });
    expect(seen.note).toStrictEqual({ safety: props.safety });
    expect(seen.status).toStrictEqual({ loading: false, empty: true, pendingSlow: false });
    expect(props.setWeekNode).toHaveBeenCalledWith(screen.getByTestId('this-week'));
  });

  it('hands the strip what the shell holds, under the names the strip reads', async () => {
    const props = await mount();

    expect(seen.strip).toStrictEqual({
      bestWindow: { date: '2026-10-05', eventType: 'SUNSET' }, cards: props.heatStripCards,
      pointSets: props.heatPointSets, unratedSets: props.heatUnratedSets, stoodSets: props.heatStoodSets,
      groundSets: props.heatGroundSets, picks: props.picksFacts, spots: props.heatSpots, reachById: props.reachById,
      fieldReachById: props.effectiveReachById, hotTopics: props.hotTopics, comingUpEntries: props.comingUpEntries,
      renderedEntryIds: props.comingUpEntryIds, openableKeys: props.planWindowKeys,
      forecastDates: props.forecastDates, onLaneEntryIds: props.setGraduatedIds, quietOpen: props.openQuietDays,
      onQuietToggle: props.toggleQuietDay, lanesOpen: props.laneBlocks.open, onLanesToggle: props.laneBlocks.toggle,
      onShowOnMap: props.showOnMap, onOpenLaneOnMap: props.openWindowOnMap,
      onOpenWatched: props.openYourPlace, highlightKeys: props.askHighlight, todayStr: props.todayStr, runAge: seen.bar.age,
      light: props.light, onOpenWindow: props.openWindowOnMap, origin: props.origin, homeCoords: props.homeCoords,
      picksLocked: true, onSearchRegion: expect.any(Function),
    });
  });

  it('gives the strip no best window, origin, dates or map door when there is none', async () => {
    await mount({ weekBest: null, origin: undefined, showOnMap: undefined });

    expect(seen.strip.bestWindow).toBeNull();
    expect(seen.strip.origin).toBeNull();
    expect(seen.strip.forecastDates).toStrictEqual([]);
    expect(seen.strip.onShowOnMap).toStrictEqual(expect.any(Function));
  });

  it.each([['waiting', false], ['slow', true]])(
    'while %s, says it is loading and holds the space below, whatever the briefing says',
    async (phase, pendingSlow) => {
      await mount({ phase, empty: false });

      expect(seen.status).toStrictEqual({ loading: true, empty: true, pendingSlow });
      expect(screen.getByTestId('draw-reserve')).toHaveAttribute('aria-hidden', 'true');
    },
  );

  it('holds no space once drawn', async () => {
    await mount({ phase: 'drawn' });

    expect(screen.queryByTestId('draw-reserve')).toBeNull();
  });

  it.each([
    ['there are cards and places and nothing is held', {}, 1],
    ['the first drawing is held', { holding: true }, 0],
    ['there are no cards', { heatStripCards: [] }, 0],
    ['there are no places', { heatSpots: [] }, 0],
  ])('reports the strip as drawn only when %s', async (_, over, calls) => {
    const props = await mount({ phase: 'waiting', ...over });

    expect(props.onStripDrawn).toHaveBeenCalledTimes(calls);
  });

  it("seeds Find with a region's name unless something holds it", async () => {
    const free = await mount();
    seen.strip.onSearchRegion('Teesdale');
    expect(free.setSearchSeed).toHaveBeenCalledWith('Teesdale');

    cleanup();
    const held = await mount({ searchHeld: true });
    seen.strip.onSearchRegion('Teesdale');
    expect(held.setSearchSeed).not.toHaveBeenCalled();
  });
});
