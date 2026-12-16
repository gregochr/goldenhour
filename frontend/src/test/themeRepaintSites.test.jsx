import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render } from '@testing-library/react';

vi.mock('../hooks/useTheme.js', async () => (await import('./themeFakes.js')).fakeUseThemeModule());
vi.mock('../utils/palette.js', async (importOriginal) => (await import('./themeFakes.js')).fakePaletteModule(await importOriginal()));
vi.mock('../utils/scoreRamp.js', async (importOriginal) => (await import('./themeFakes.js')).fakeRampModule(await importOriginal()));
let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));

import { LIGHT_RGB, setFakeTheme } from './themeFakes.js';
import MapRegionPanel from '../components/map/MapRegionPanel.jsx';
import MapWindowPanel from '../components/map/MapWindowPanel.jsx';
import RegionsJump from '../components/map/RegionsJump.jsx';
import LocationSheetRow from '../components/LocationSheetRow.jsx';
import WindowSpotSheet from '../components/WindowSpotSheet.jsx';
import { PeekLaterCell } from '../components/map/MapPeekSheetParts.jsx';
import WindowControl from '../components/map/WindowControl.jsx';
import MapPlacePanel from '../components/map/MapPlacePanel.jsx';
import { scanRowsOf } from '../components/locationFourDaySheetModel.js';
import {
  LOCATION, SUNSET_EVENT, makeMap,
} from './placePanelKit.jsx';

/**
 * Fell F4a: every paint site that colours from the score ramp calls `useTheme()` and reads `rampFor(theme)`. The real
 * ramp is dark for both themes until F4b, so these run a two-theme world (`themeFakes.js`): the fake light ramp paints
 * {@link LIGHT_RGB}. Each case renders a site in dark (no light swatch), flips the theme, and must show the light
 * swatch; a site that hard-wires `rampFor('dark')` or never calls `useTheme()` fails here.
 */
beforeEach(() => { setFakeTheme('dark'); });
afterEach(() => { setFakeTheme('dark'); currentMap = null; document.body.innerHTML = ''; });

/** Renders {@code element}, asserts it carries no light swatch, flips the theme and asserts it does now. */
function followsTheme(element, { host = null } = {}) {
  const view = render(element);
  const html = () => (host ? host() : document.body).innerHTML;
  expect(html()).not.toContain(LIGHT_RGB);
  act(() => { setFakeTheme('light'); });
  expect(html()).toContain(LIGHT_RGB);
  return view;
}

const ROW = {
  id: 'solar:2026-01-15:SUNSET', kind: 'solar', eventType: 'SUNSET', label: 'Tonight sunset', dayLabel: 'Tonight',
  time: '20:28', confidence: 'medium', pickKind: 'best', pickRegion: 'The Lakes',
};
const REGION = {
  name: 'The Lakes', tier: 'WORTH_IT', verdictLabel: 'Worth it', meanRating: 4.2, bestRating: 5,
  driveLabel: '1h 35min', placeCount: 9, atFourPlus: 4,
};

describe('the ramp-coloured sites repaint when the theme changes', () => {
  it('MapRegionPanel swatches its places from the theme ramp', () => {
    followsTheme(
      <MapRegionPanel
        row={ROW}
        region={REGION}
        locations={[{
          id: 1, name: 'Ashness Bridge', rating: 5, driveLabel: '1h 35min', leaveTime: '14:25', leaveDayWord: null,
          tideTier: null, tideShortfall: null,
        }]}
        onBack={vi.fn()}
        onClose={vi.fn()}
        onZoomToRegion={vi.fn()}
        onOpenLocationSheet={vi.fn()}
      />,
    );
  });

  it('MapWindowPanel swatches its regions from the theme ramp', () => {
    followsTheme(
      <MapWindowPanel
        row={ROW}
        verdict={{ tier: 'WORTH_IT' }}
        note="n"
        rows={[{ ...REGION, driveMinutes: 95 }]}
        onClose={vi.fn()}
        onSelectRegion={vi.fn()}
      />,
    );
  });

  it('RegionsJump swatches its rows from the theme ramp', () => {
    followsTheme(
      <RegionsJump
        open
        onOpenChange={vi.fn()}
        rows={[{ name: 'North East', driveMinutes: 35, beyondArea: false, bestRating: 5 }]}
        onSelectRegion={vi.fn()}
      />,
    );
  });

  it('LocationSheetRow badges its rating from the theme ramp', () => {
    const row = {
      key: '2026-08-14:SUNSET', date: '2026-08-14', targetType: 'SUNSET', dow: 'Fri', dayNum: '14', eventWord: 'Sunset',
      time: '20:37', away: false, rating: 4, scoresKnown: true, unratedWord: 'Not rated', stateLabel: 'Not forecast',
      sky: null, confidence: null, leave: null, light: null, fierySky: null, goldenHour: null, summary: null,
      summaryRegion: null,
    };
    followsTheme(
      <LocationSheetRow
        row={row}
        rowIndex={0}
        expanded={false}
        bestKey={null}
        place={{ spot: { id: 7, name: 'Bamburgh' }, location: null }}
        tide={{ index: null, scanRows: scanRowsOf([row]), want: null, horizonWord: '1 day' }}
        eclipseIndex={null}
        reader={{ scoresLocked: false, outsidePicks: false, isPro: false }}
        drive={null}
        warnings={[]}
        warningsHref="https://example.test/warnings"
        onToggle={vi.fn()}
        onFocusRow={vi.fn()}
      />,
    );
  });

  it('WindowSpotCard (in the window spot sheet) badges its rating from the theme ramp', () => {
    const spot = {
      key: '1', locationId: 1, locationName: 'Bamburgh Beach', regionName: 'Northumberland & Tyneside', rating: 4,
      driveMinutes: 30, distanceMiles: 21,
    };
    followsTheme(
      <WindowSpotSheet
        card={{
          key: '2026-08-08:SUNSET', kicker: 'Tonight', when: 'Sunset', time: '20:41', allSpots: [spot], spots: [spot],
        }}
        barTierId="45"
        barFloorId="any"
        typesByName={new Map([['Bamburgh Beach', ['SEASCAPE']]])}
        onClose={() => {}}
      />,
    );
  });

  it('PeekLaterCell (the peek sheet\'s later cell) dots a night\'s best from the theme ramp', () => {
    followsTheme(
      <PeekLaterCell
        row={{ id: 'astro:2026-09-02:ASTRO', kind: 'astro', eventType: 'ASTRO', bestRating: 4, scored: true }}
        night
        verdict={null}
        shaped={false}
      />,
    );
  });

  it('WindowControl (its row score cells) swatches a rating from the theme ramp', () => {
    const events = [{
      id: 'solar:2026-09-02:SUNSET', kind: 'solar', eventType: 'SUNSET', date: '2026-09-02', label: 'Tonight',
      time: '19:45', bestRating: 4, scored: true, badges: [],
    }];
    const view = render(<WindowControl events={events} activeIndex={0} onSelect={vi.fn()} />);
    const open = view.container.querySelector('[data-testid="wf-win-pill"]');
    act(() => { open.click(); });
    expect(document.body.innerHTML).not.toContain(LIGHT_RGB);
    act(() => { setFakeTheme('light'); });
    expect(document.body.innerHTML).toContain(LIGHT_RGB);
  });

  it('MapPlaceBody (the docked place panel) badges and tints from the theme ramp', async () => {
    currentMap = makeMap();
    let view;
    await act(async () => {
      view = render(
        <MapPlacePanel
          location={LOCATION}
          event={SUNSET_EVENT}
          rating={4}
          ratingKnown
        />,
      );
    });
    expect(view.baseElement.innerHTML).not.toContain(LIGHT_RGB);
    await act(async () => { setFakeTheme('light'); });
    expect(view.baseElement.innerHTML).toContain(LIGHT_RGB);
  });
});
