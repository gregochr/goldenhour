/**
 * Every reader of the place pool with a ruled-out place's null rating (stood-down-is-poor-plan.md §4, C2): the region
 * panel, the ranked list and its card, and Find. The label, tooltip, warning view and counts have their own suites.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import MapRegionPanel from '../components/map/MapRegionPanel.jsx';
import WindowSpotCard from '../components/WindowSpotCard.jsx';
import { buildRegionLocationRows } from '../utils/mapDrilldown.js';
import { findPickRelaxation } from '../utils/mapDoorPlans.js';
import { listedSpots } from '../utils/windowSpotBrowse.js';
import { gateSpotsByRating } from '../utils/ratingLens.js';
import { compareSpots, spotOrderStatement } from '../utils/windowFirstSpots.js';
import { rampFor } from '../utils/scoreRamp.js';

const point = (id, name, rating) => ({ id, name, rid: 'North East', r: [rating] });

describe('the region panel', () => {
  const rows = () => buildRegionLocationRows({
    regionName: 'North East',
    points: [point(1, 'Sample Tor', 4), point(2, 'Invented Pool', 2)],
    ruledOut: [{ id: 3, name: 'Made Up Ridge', rid: 'North East' }, { id: 4, name: 'Elsewhere', rid: 'The Lakes' }],
    driveMap: new Map(),
    scoreIndex: null,
    tideIndex: null,
    date: '2026-01-15',
    targetType: 'SUNSET',
  });

  it('lists the ruled-out place of the region after the rated Poor one, with no rating', () => {
    expect(rows().map((r) => [r.name, r.rating, r.ruledOut === true])).toEqual([
      ['Sample Tor', 4, false], ['Invented Pool', 2, false], ['Made Up Ridge', null, true],
    ]);
  });

  it('writes the word Poor for it, not a star', () => {
    render(
      <MapRegionPanel
        row={{ id: 'solar:x', kind: 'solar', eventType: 'SUNSET', label: 'Tonight sunset', time: '16:12' }}
        region={{ name: 'North East', tier: 'MAYBE', verdictLabel: 'Maybe', placeCount: 3, atFourPlus: 1 }}
        locations={rows()}
        onBack={vi.fn()}
        onClose={vi.fn()}
        onZoomToRegion={vi.fn()}
        onSelectLocation={vi.fn()}
        rampHex={rampFor('dark').hex}
      />,
    );
    const last = screen.getAllByTestId('wf-reg-panel-stars').at(-1);
    expect(last).toHaveTextContent('Poor');
    expect(last).not.toHaveTextContent('★');
  });
});

describe('the ranked list', () => {
  const spot = (id, name, over = {}) => ({ locationId: id, locationName: name, rating: null, driveMinutes: null, ...over });
  const card = {
    allSpots: [spot(1, 'Sample Tor', { rating: 4 }), spot(2, 'Invented Pool'), spot(3, 'Unrated Fell')],
  };
  const listed = () => listedSpots(card, true, new Set(['#2']));

  it('keeps a ruled-out place among the rated ones, and drops an unrated one', () => {
    expect(listed().map((s) => [s.locationName, s.ruledOut === true])).toEqual([
      ['Sample Tor', false], ['Invented Pool', true],
    ]);
  });

  it('shows the rating of a place rated since the list was opened', () => {
    const later = { allSpots: [spot(2, 'Invented Pool', { rating: 4 })] };
    expect(listedSpots(later, true, new Set(['#2']))).toEqual(later.allSpots);
  });

  it('filters it as Poor: kept at no floor or floor 1, dropped above it', () => {
    expect(gateSpotsByRating(listed(), 1)).toHaveLength(2);
    expect(gateSpotsByRating(listed(), 3).map((s) => s.locationName)).toEqual(['Sample Tor']);
  });

  it('sorts it with the Poor places by drive time, under a rated 2', () => {
    const sorted = [
      spot(1, 'Ruled near', { ruledOut: true, driveMinutes: 10 }),
      spot(2, 'One star far', { rating: 1, driveMinutes: 40 }),
      spot(3, 'Two star', { rating: 2, driveMinutes: 90 }),
    ].sort(compareSpots);
    expect(sorted.map((s) => s.locationName)).toEqual(['Two star', 'Ruled near', 'One star far']);
    expect(spotOrderStatement([sorted[1]])).toContain('rating');
  });

  it('draws it as Poor on the card', () => {
    render(<WindowSpotCard spot={{ ...spot(2, 'Invented Pool'), ruledOut: true }} typeLabels={[]} onOpen={vi.fn()} />);
    expect(screen.getByTestId('window-spot-rating')).toHaveTextContent('Poor');
  });
});

describe('Find', () => {
  const ctx = (over) => ({
    rating: null,
    ruledOut: true,
    minStars: 3,
    words: true,
    activeTypeFilters: new Set(),
    darkSkyFilter: false,
    passesDrive: () => true,
    heatArea: false,
    heat: null,
    ...over,
  });
  const loc = { id: 2, name: 'Invented Pool', locationType: ['LANDSCAPE'] };

  it('relaxes the floor for it as for a rated Poor place', () => {
    expect(findPickRelaxation(loc, ctx()).floorTo).toBe(1);
    expect(findPickRelaxation(loc, ctx()).floorTo).toBe(findPickRelaxation(loc, ctx({ ruledOut: false, rating: 1 })).floorTo);
  });

  it('relaxes nothing for a place that is merely unrated', () => {
    expect(findPickRelaxation(loc, ctx({ ruledOut: false })).floorTo).toBeNull();
  });
});
