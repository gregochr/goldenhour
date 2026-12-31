/**
 * The night cards as This week draws them: the served nights and the reader's interests come from the briefing context,
 * and a press asks the Map for Night on the card's date (night-nav-plan.md "This week cards").
 */
import React from 'react';
import {
  describe, it, expect, beforeEach, afterEach, vi,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import WindowFirstHeatStrip from '../components/WindowFirstHeatStrip.jsx';

const mockBriefing = vi.hoisted(() => ({ value: {} }));
vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({ useWindowFirstBriefing: () => mockBriefing.value }));
vi.mock('../utils/heatField.js', async (importOriginal) => (await import('./heatStripMocks.js'))
  .stubHeatField(await importOriginal()));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn(() => false) }));

const TODAY = '2026-12-31';
const best = (name, rating) => ({ locationId: 1, name, rating });
const block = (place) => ({ scored: true, best: place, byTier: {}, order: [] });

const card = {
  key: `${TODAY}:SUNSET`, date: TODAY, targetType: 'SUNSET', dow: 'Thu', sunrise: false, label: 'Tonight Sunset',
  time: '15:51', verdict: 'MAYBE', verdictLabel: 'Maybe', bestRating: 3, pickKind: null, away: false,
  confidence: 'high', reachMeasured: true, reachTotal: 0, reachLimitMinutes: 45, bestReach: null, badges: [], pool: [],
};
const topic = (type, over = {}) => ({
  type, label: type, date: TODAY, night: true, eventType: 'NIGHT', glance: { weather: false, value: 'Kp 5' }, ...over,
});

let originalGetContext;
beforeEach(() => {
  originalGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = () => ({});
  mockBriefing.value = {
    reachMeasured: false,
    interests: { nightSkyEvents: true, darkSkyNights: true },
    nights: {
      data: { nights: [{ date: TODAY, darkSky: block(best('Blackhall Rocks', 4)), aurora: block(best('Boathouse', 3)) }] },
    },
  };
});
afterEach(() => {
  cleanup();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  vi.clearAllMocks();
});

async function renderStrip(props = {}) {
  const onShowOnMap = vi.fn();
  await act(async () => {
    render(
      <WindowFirstHeatStrip
        cards={[card]}
        pointSets={new Map([[card.key, []]])}
        spots={[{
          id: 1, name: 'Place 1', lat: 54.49, lng: -0.61, regionName: 'R', rid: 'R', skySubject: true, scores: [2],
        }]}
        todayStr={TODAY}
        onOpenWindow={() => {}}
        onShowOnMap={onShowOnMap}
        hotTopics={[topic('AURORA')]}
        {...props}
      />,
    );
  });
  return onShowOnMap;
}

const lanes = () => screen.getAllByTestId('wf-glance-lane');

describe('This week night cards', () => {
  it('draws the aurora card with its best place, and the dark-sky card after it', async () => {
    await renderStrip();
    expect(lanes().map((l) => l.getAttribute('data-topic'))).toEqual(['AURORA', 'DARK_SKY']);
    expect(lanes()[0].textContent).toContain('Best: Boathouse, Maybe');
    expect(lanes()[1].textContent).toContain('Dark sky');
    expect(lanes()[1].textContent).toContain('Best: Blackhall Rocks, Worth\u00a0it');
    expect(lanes()[1].textContent).toContain('opens the Map that night');
  });

  it('asks the Map for the night on each card, never for a sunset', async () => {
    const onShowOnMap = await renderStrip();
    fireEvent.click(lanes()[0]);
    fireEvent.click(lanes()[1]);
    expect(onShowOnMap.mock.calls).toEqual([
      [{ kind: 'aurora', date: TODAY }],
      [{ kind: 'astro', date: TODAY }],
    ]);
  });

  it('keeps today\'s Sun route for noctilucent cloud', async () => {
    mockBriefing.value = { ...mockBriefing.value, interests: null };
    const onShowOnMap = await renderStrip({
      hotTopics: [topic('NLC', { glance: { weather: true, value: 'low in the NW' } })],
      forecastDates: [TODAY],
    });
    fireEvent.click(lanes()[0]);
    expect(onShowOnMap).toHaveBeenCalledWith(expect.objectContaining({ kind: 'event', eventType: 'SUNSET' }));
  });

  it('gives a reader of events alone no dark-sky card', async () => {
    mockBriefing.value = { ...mockBriefing.value, interests: { nightSkyEvents: true, darkSkyNights: false } };
    await renderStrip();
    expect(lanes().map((l) => l.getAttribute('data-topic'))).toEqual(['AURORA']);
  });

  it('reads the active drive tier\'s best once drives are measured', async () => {
    const tiered = { ...block(best('Far Point', 5)), byTier: { 45: { best: best('Near Point', 4) } } };
    mockBriefing.value = {
      ...mockBriefing.value,
      reachMeasured: true,
      reachLens: { tier: { limitMinutes: 45 } },
      nights: { data: { nights: [{ date: TODAY, darkSky: tiered, aurora: null }] } },
    };
    await renderStrip();
    expect(lanes()[1].textContent).toContain('Best: Near Point, Worth\u00a0it');
  });

  it.each([
    ['measured with no lens', { reachMeasured: true }],
    ['on Any', { reachMeasured: true, reachLens: { tier: { limitMinutes: null } } }],
  ])('reads the top level when %s', async (_, lens) => {
    mockBriefing.value = { ...mockBriefing.value, ...lens };
    await renderStrip();
    expect(lanes()[1].textContent).toContain('Best: Blackhall Rocks, Worth\u00a0it');
  });

  it('draws the aurora card with no second line while the nights load', async () => {
    mockBriefing.value = { ...mockBriefing.value, nights: { status: 'loading', data: null } };
    await renderStrip();
    expect(lanes()).toHaveLength(1);
    expect(screen.queryByTestId('wf-lane-note')).toBeNull();
  });

  it('opens nothing where there is no Map', async () => {
    await renderStrip({ forecastDates: [] });
    expect(screen.queryByRole('button', { name: /opens the Map that night/ })).toBeNull();
  });
});
