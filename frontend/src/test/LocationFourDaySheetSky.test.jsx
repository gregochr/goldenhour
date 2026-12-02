import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import LocationFourDaySheet from '../components/LocationFourDaySheet.jsx';
import { buildScoreIndex, buildSlotIndex } from '../utils/locationSheet.js';

/**
 * The four-day sheet's sky symbol (docs/engineering/sky-symbols-plan.md, SK2): an aria-hidden picture plus an `sr-only`
 * word in each row's title, before the event word, the glyph convention the row's stars keep. What breaks if these
 * fail: a symbol that is the row's only statement of the sky (a screen reader hears nothing), a symbol on an away day
 * whose slot was never forecast, or a symbol where the slot has no weather.
 */

const TODAY = '2026-08-14';
const SPOT = { id: 7, name: 'Bamburgh', regionName: 'Northumberland' };

const WINDOWS = [
  { key: '2026-08-14:SUNSET', date: '2026-08-14', targetType: 'SUNSET', dow: 'Fri', sunrise: false, label: 'Tonight Sunset', time: '20:37', verdictLabel: 'Worth it', confidence: 'high', away: false },
  { key: '2026-08-15:SUNRISE', date: '2026-08-15', targetType: 'SUNRISE', dow: 'Sat', sunrise: true, label: 'Tomorrow Sunrise', time: '05:38', verdictLabel: 'Maybe', confidence: 'high', away: false },
  { key: '2026-08-16:SUNRISE', date: '2026-08-16', targetType: 'SUNRISE', dow: 'Sun', sunrise: true, label: 'Sun Sunrise', time: '05:40', verdictLabel: 'Not forecast', confidence: null, away: true },
];

const slot = (over) => ({ locationId: 7, locationName: 'Bamburgh', ...over });
const SLOTS = buildSlotIndex([
  {
    date: '2026-08-14',
    eventSummaries: [{
      targetType: 'SUNSET',
      regions: [{ regionName: 'Northumberland', slots: [slot({ solarEventTime: '2026-08-14T19:41:00', sky: 'RAIN' })] }],
    }],
  },
  {
    date: '2026-08-15',
    eventSummaries: [{
      targetType: 'SUNRISE',
      // No weather, so no sky.
      regions: [{ regionName: 'Northumberland', slots: [slot({ solarEventTime: '2026-08-15T04:38:00' })] }],
    }],
  },
  {
    date: '2026-08-16',
    eventSummaries: [{
      targetType: 'SUNRISE',
      regions: [{ regionName: 'Northumberland', slots: [slot({ solarEventTime: '2026-08-16T04:40:00', sky: 'CLEAR' })] }],
    }],
  },
]);

const row = (key) => screen.getAllByTestId('location-sheet-row').find((el) => el.dataset.window === key);

function setup() {
  render(
    <LocationFourDaySheet
      spot={SPOT}
      windows={WINDOWS}
      scoreIndex={buildScoreIndex([])}
      slotIndex={SLOTS}
      scoresKnown
      reachById={new Map([[7, { driveMinutes: 66 }]])}
      scopeRegionNames={['Northumberland']}
      originLabel="Newcastle"
      todayStr={TODAY}
      onClose={vi.fn()}
      onShowOnMap={vi.fn()}
    />,
  );
}

describe('LocationFourDaySheet sky symbol', () => {
  it('draws an aria-hidden symbol and says the sky in an sr-only word before the event word', () => {
    setup();
    const title = within(row('2026-08-14:SUNSET')).getByText('Sunset').parentElement;
    const symbol = title.querySelector('svg');
    expect(symbol).toHaveAttribute('data-sky', 'RAIN');
    expect(symbol).toHaveAttribute('aria-hidden', 'true');
    const word = within(row('2026-08-14:SUNSET')).getByTestId('location-sheet-sky-word');
    expect(word).toHaveClass('sr-only');
    expect(word).toHaveTextContent('Rain');
    // Before the event word, in DOM order.
    expect(word.compareDocumentPosition(within(row('2026-08-14:SUNSET')).getByText('Sunset')))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('puts the sky word in the row control\'s accessible name', () => {
    setup();
    const toggle = within(row('2026-08-14:SUNSET')).getByTestId('location-sheet-row-toggle');
    expect(toggle).toHaveAccessibleName(/Rain\s*Sunset/);
  });

  it('draws nothing for a slot with no weather, and nothing on an away day', () => {
    setup();
    expect(within(row('2026-08-15:SUNRISE')).queryByTestId('location-sheet-sky-word')).toBeNull();
    expect(row('2026-08-15:SUNRISE').querySelector('svg[data-sky]')).toBeNull();
    // The away day's slot is collected and never forecast, so even a served sky is not shown.
    expect(within(row('2026-08-16:SUNRISE')).queryByTestId('location-sheet-sky-word')).toBeNull();
    expect(row('2026-08-16:SUNRISE').querySelector('svg[data-sky]')).toBeNull();
  });
});
