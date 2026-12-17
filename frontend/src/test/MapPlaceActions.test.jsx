/**
 * `components/map/MapPlaceActions.jsx`: the place card's actions (Fell F5g), shared by the docked panel and the phone
 * card. A live window's one primary is the go link; a past window has "Zoom to it" alone; the Lite viewline offer sits
 * above the actions.
 *
 * What breaks if these fail: the go link opens in the same tab or leaks an opener; carries something other than
 * coordinates (the home postcode, an origin); says "Leave by" without a drive; a past window offers a trip; or a live
 * window offers "Zoom to it".
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { buildScoreIndex } from '../utils/locationSheet.js';
import MapPlaceActions from '../components/map/MapPlaceActions.jsx';

vi.mock('../components/shared/ProUpsell.jsx', () => ({
  default: () => <span data-testid="stub-door" />,
  AURORA_UPSELL_HEADING: 'h',
  AURORA_UPSELL_BODY: 'b',
}));

const TODAY = '2026-06-15';
// A place that also carries things that must never reach the link.
const PLACE = {
  id: 7,
  name: 'Cat Bells',
  lat: 54.57,
  lon: -3.17,
  drivePointLat: 54.55,
  drivePointLon: -3.15,
  postcode: 'CA12 5UL',
};
const SUNSET = { kind: 'solar', eventType: 'SUNSET', date: TODAY };
const scoreIndex = buildScoreIndex([{
  locationId: 7, locationName: 'Cat Bells', date: TODAY, targetType: 'SUNSET', rating: 4, goldenHourEnd: `${TODAY}T20:10:00Z`,
}]);

function actions(props = {}) {
  return render(
    <MapPlaceActions
      className="wf-place-actions"
      testId="actions"
      location={PLACE}
      event={SUNSET}
      scoreIndex={scoreIndex}
      driveMinutes={108}
      driveTo={null}
      onZoom={vi.fn()}
      onOpenInPlan={vi.fn()}
      {...props}
    />,
  );
}

describe('MapPlaceActions, a live window', () => {
  it('is one amber go link, "Leave by" over the drive and arrival, opening a new tab safely', () => {
    actions();
    const link = screen.getByTestId('map-callout-go');
    expect(link.tagName).toBe('A');
    expect(link).toHaveClass('wf-btn--go');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByTestId('map-callout-go-label')).toHaveTextContent('Leave by 19:02');
    expect(screen.getByTestId('map-callout-go-sub'))
      .toHaveTextContent('1h 48min drive, arrive 20:50, 20 min before sunset');
    // The accessible name carries the visible words and says it leaves the page.
    expect(link).toHaveAccessibleName(/^Leave by 19:02, 1h 48min drive, arrive 20:50, 20 min before sunset, opens maps in a new tab$/);
  });

  it('links to the place\'s own coordinates, and to nothing else: no postcode, no origin', () => {
    actions();
    const href = screen.getByTestId('map-callout-go').getAttribute('href');
    expect(href).toBe('https://www.google.com/maps/dir/?api=1&destination=54.57,-3.17');
    expect(href).not.toContain('CA12');
    expect(href).not.toMatch(/postcode|origin|saddr|home/i);
  });

  it('links to the drive point when the minutes are measured to one', () => {
    actions({ driveTo: 'Portinscale' });
    expect(screen.getByTestId('map-callout-go').getAttribute('href')).toContain('destination=54.55,-3.15');
    expect(screen.getByTestId('map-callout-go-sub')).toHaveTextContent('1h 48min drive to Portinscale');
  });

  it('reads Directions with no measured drive (Pro without drive, and Lite)', () => {
    actions({ driveMinutes: null });
    expect(screen.getByTestId('map-callout-go-label')).toHaveTextContent('Directions');
    expect(screen.queryByTestId('map-callout-go-sub')).toBeNull();
    expect(screen.getByTestId('map-callout-go').getAttribute('href')).toContain('destination=54.57,-3.17');
  });

  it('reads Directions on a night window', () => {
    actions({ event: { kind: 'aurora', eventType: 'AURORA', date: TODAY } });
    expect(screen.getByTestId('map-callout-go-label')).toHaveTextContent('Directions');
    expect(screen.getByTestId('map-callout-go-sub')).toHaveTextContent(/^1h 48min drive$/);
  });

  it('reads Directions on the wildlife day card, which has no window', () => {
    actions({ event: null, driveMinutes: null });
    expect(screen.getByTestId('map-callout-go-label')).toHaveTextContent('Directions');
  });

  it('has Show in This week as a quiet secondary, and no Zoom to it', () => {
    const onOpenInPlan = vi.fn();
    actions({ onOpenInPlan });
    const quiet = screen.getByTestId('map-callout-open-in-plan');
    expect(quiet).toHaveClass('wf-btn--quiet');
    expect(quiet).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(quiet);
    expect(onOpenInPlan).toHaveBeenCalledWith(quiet);
    expect(screen.queryByTestId('map-callout-zoom')).toBeNull();
  });
});

describe('MapPlaceActions, a past window', () => {
  it('has "Zoom to it" alone: no go link, no Show in This week', () => {
    const onZoom = vi.fn();
    actions({ event: { ...SUNSET, past: true }, onZoom });
    expect(screen.queryByTestId('map-callout-go')).toBeNull();
    expect(screen.queryByTestId('map-callout-open-in-plan')).toBeNull();
    fireEvent.click(screen.getByTestId('map-callout-zoom'));
    expect(onZoom).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('actions').children).toHaveLength(1);
  });
});

describe('MapPlaceActions, the Lite viewline offer', () => {
  it('sits above the go link in the same row, and its cross dismisses it', () => {
    const onDismiss = vi.fn();
    const mapPane = document.createElement('div');
    mapPane.tabIndex = -1;
    document.body.appendChild(mapPane);
    actions({ driveMinutes: null, viewlineUpsell: { show: true, onDismiss, mapPaneRef: { current: mapPane } } });
    const row = screen.getByTestId('actions');
    const chip = screen.getByTestId('viewline-upsell-chip');
    const go = screen.getByTestId('map-callout-go');
    expect(row).toContainElement(chip);
    expect(chip.compareDocumentPosition(go) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByTestId('viewline-upsell-close'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(mapPane).toHaveFocus();
  });

  it('is absent unless shown', () => {
    actions({ viewlineUpsell: { show: false, onDismiss: vi.fn(), mapPaneRef: { current: null } } });
    expect(screen.queryByTestId('viewline-upsell-chip')).toBeNull();
  });
});
