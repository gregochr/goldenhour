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
import { declared } from './cssRuleKit.js';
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
      walkMinutes={null}
      driveTo={null}
      onZoom={vi.fn()}
      onOpenInPlan={vi.fn()}
      {...props}
    />,
  );
}

/** The same place with its drive point named, so its minutes can be measured to it. */
const WITH_POINT = { ...PLACE, drivePointName: 'Portinscale' };

describe('MapPlaceActions, a live window', () => {
  it.each([['with a drive', {}], ['with none', { driveMinutes: null }]])(
    'holds its visible words, whole and in order, in its name (WCAG 2.5.3), %s',
    (_name, props) => {
      actions(props);
      const link = screen.getByTestId('map-callout-go');
      // Punctuation aside, as a label-in-name check reads it: the two lines must be two words apart.
      const words = (text) => text.toLowerCase().replace(/[^a-z0-9 ]/g, '');
      expect(words(link.getAttribute('aria-label')).startsWith(words(link.textContent))).toBe(true);
    },
  );

  it('is one amber go link, "Leave by" over the arrival, drive and destination, opening a new tab safely', () => {
    actions();
    const link = screen.getByTestId('map-callout-go');
    expect(link.tagName).toBe('A');
    expect(link).toHaveClass('wf-btn--go');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByTestId('map-callout-go-label')).toHaveTextContent('Leave by 19:02');
    expect(screen.getByTestId('map-callout-go-sub')).toHaveTextContent('Arrive 20:50, 1h 48min drive to Cat Bells');
    expect(link).toHaveAccessibleName(
      'Leave by 19:02, Arrive 20:50, 1h 48min drive to Cat Bells, arriving 20 minutes before sunset. Opens maps in a new tab.',
    );
  });

  it('draws one ↗ icon after the words, hidden from a screen reader, and no navigation arrow', () => {
    actions();
    const link = screen.getByTestId('map-callout-go');
    const icons = link.querySelectorAll('svg');
    expect(icons).toHaveLength(1);
    expect(icons[0]).toHaveAttribute('aria-hidden', 'true');
    expect(link.lastElementChild).toBe(icons[0]);
    expect(icons[0].querySelector('path').getAttribute('d')).not.toContain('12 2 4.5 21');
  });

  it('gives it a third line beside the Plan button, never none, so only a very long name is cut', () => {
    expect(declared('.wf-place-go-row .wf-place-go-sub', '-webkit-line-clamp')).toBe('3');
    expect(declared('.wf-place-go-row .wf-place-go-sub', 'display')).toBeNull();
    expect(declared('.wf-place-go-row .wf-place-go-sub', 'overflow')).toBeNull();
  });

  it('draws the parking links\' focus ring inside the link, where the scroller\'s edge cannot cut it', () => {
    expect(declared('.wf-btn.wf-place-park-link:focus-visible', 'outline-offset')).toBe('-2px');
  });

  it('clamps the line under the label to two lines', () => {
    expect(declared('.wf-place-go-sub', '-webkit-line-clamp')).toBe('2');
    expect(declared('.wf-place-go-sub', 'overflow-wrap')).toBe('anywhere');
  });

  it('links to the place\'s own coordinates, and to nothing else: no postcode, no origin', () => {
    actions();
    const href = screen.getByTestId('map-callout-go').getAttribute('href');
    expect(href).toBe('https://www.google.com/maps/dir/?api=1&destination=54.57,-3.17');
    expect(href).not.toContain('CA12');
    expect(href).not.toMatch(/postcode|origin|saddr|home/i);
  });

  it('links to the drive point the minutes were measured to, and names it', () => {
    actions({ location: WITH_POINT, driveTo: 'Portinscale' });
    expect(screen.getByTestId('map-callout-go').getAttribute('href')).toContain('destination=54.55,-3.15');
    expect(screen.getByTestId('map-callout-go-sub')).toHaveTextContent('1h 48min drive to Portinscale');
  });

  it('reads Directions over the destination with no measured drive (Pro without drive, and Lite)', () => {
    actions({ driveMinutes: null });
    expect(screen.getByTestId('map-callout-go-label')).toHaveTextContent('Directions');
    expect(screen.getByTestId('map-callout-go-sub').textContent).toBe('To Cat Bells');
    expect(screen.getByTestId('map-callout-go').getAttribute('href')).toContain('destination=54.57,-3.17');
  });

  it('reads Directions on a night window', () => {
    actions({ event: { kind: 'aurora', eventType: 'AURORA', date: TODAY } });
    expect(screen.getByTestId('map-callout-go-label')).toHaveTextContent('Directions');
    expect(screen.getByTestId('map-callout-go-sub').textContent).toBe('1h 48min drive to Cat Bells');
  });

  it('reads Directions on the wildlife day card, which has no window', () => {
    actions({ event: null, driveMinutes: null });
    expect(screen.getByTestId('map-callout-go-label')).toHaveTextContent('Directions');
  });

  it('has no second action beside the go link on a live window', () => {
    actions({});
    expect(screen.queryByTestId('map-callout-zoom')).toBeNull();
    expect(screen.getByTestId('actions').children).toHaveLength(1);
  });
});

describe('MapPlaceActions, a past window', () => {
  it('has "Zoom to it" alone: no go link', () => {
    const onZoom = vi.fn();
    actions({ event: { ...SUNSET, past: true }, onZoom });
    expect(screen.queryByTestId('map-callout-go')).toBeNull();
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
