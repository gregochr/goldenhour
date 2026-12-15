/**
 * The Map warning row's exact structure: which element holds which text, in which order, with which classes, on a
 * laptop and on a phone (map-warning-row-plan.md M1-M4; PT1).
 *
 * <p>What breaks if these fail: the Where row's two layouts swap or merge (a phone gets the pill row, a laptop the
 * in-region block), the spoken sentence or spoken count goes missing or doubles, the opened region prints its validity
 * twice, or a stale feed with no warning draws the row group.
 */
import React from 'react';
import PropTypes from 'prop-types';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

vi.mock('../api/warningsApi.js', () => ({ getWarnings: vi.fn() }));

import { getWarnings } from '../api/warningsApi.js';
import { WarningsProvider } from '../context/WarningsContext.jsx';
import MapWarningChips from '../components/map/MapWarningChips.jsx';
import { response, warning } from './warningsFixture.js';
import { installViewport, resetViewport } from './askViewport.js';

const DATE = '2026-06-15';
const EVENT = {
  kind: 'solar', eventType: 'SUNSET', date: DATE, past: false,
};
const LOCATIONS = [{
  id: 7,
  forecastsByDate: new Map([[DATE, { sunset: { solarEventTime: `${DATE}T20:10:00` } }]]),
}];
const span = { validFrom: `${DATE}T00:00:00Z`, validTo: `${DATE}T23:59:00Z` };
const REGIONS = [
  {
    id: 1, name: 'Northumberland', placeCount: 9, totalPlaces: 40,
  },
  {
    id: 2, name: 'Tyne & Wear', placeCount: 4, totalPlaces: 12,
  },
];
const RAIN = warning({
  warningId: 'rain', weatherTypes: ['RAIN'], regions: REGIONS, locationIds: [7, 8, 9], ...span,
});
const NO_REGIONS = warning({
  warningId: 'bare', weatherTypes: ['RAIN'], regions: [], locationIds: [7], ...span,
});

const SPOKEN_REGIONS = 'Yellow warning of rain covers 9 of its 40 places in Northumberland.'
  + ' Yellow warning of rain covers 4 of its 12 places in Tyne & Wear.';
const FONT = 'tabular-nums text-meta text-plex-text-secondary';

async function mount(served, props = {}) {
  getWarnings.mockResolvedValue(served);
  await act(async () => {
    render(
      <WarningsProvider>
        <MapWarningChips event={EVENT} locations={LOCATIONS} {...props} />
      </WarningsProvider>,
    );
  });
}

/** The tag, test id and class of each child, in order. */
function shape(parent) {
  return Array.from(parent.children).map((c) => [c.tagName, c.getAttribute('data-testid'), c.getAttribute('class')]);
}

beforeEach(() => {
  getWarnings.mockReset();
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date(`${DATE}T10:00:00Z`));
});
afterEach(() => { vi.useRealTimers(); resetViewport(); });

describe('MapWarningChips Where row on a laptop', () => {
  it('lays its names, count, spoken count and toggle out as one wrapping row under the disclosure button', async () => {
    await mount(response([RAIN]), { onToggleLens: vi.fn(), hiddenById: new Map([['rain', 2]]) });
    const where = screen.getByTestId('map-warning-where');
    expect(where.getAttribute('class'))
      .toBe('flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-plex-border px-2 py-1.5 max-sm:min-h-11 ');
    expect(where.getAttribute('data-pressed')).toBeNull();
    expect(shape(where).map(([tag, id]) => [tag, id])).toEqual([
      ['SPAN', 'map-warning-regions'],
      ['SPAN', null],
      ['SPAN', 'map-warning-where-count'],
      ['SPAN', null],
      ['BUTTON', 'map-warning-where-toggle'],
    ]);
    expect(where.children[0].getAttribute('class')).toBe(`min-w-[8rem] flex-1 ${FONT}`);
    expect(where.children[0].textContent).toBe('Northumberland, Tyne & Wear');
    expect(where.children[1].getAttribute('class')).toBe('sr-only');
    expect(where.children[1].textContent).toBe(SPOKEN_REGIONS);
    expect(where.children[2].getAttribute('class')).toBe(`ml-auto whitespace-nowrap ${FONT}`);
    expect(where.children[2].textContent).toBe('3 places · 2 hidden');
    expect(where.children[3].getAttribute('class')).toBe('sr-only');
    expect(where.children[3].textContent).toBe('3 places, 2 hidden by your filters');
  });

  it('shades the row and marks it pressed while its lens is on', async () => {
    await mount(response([RAIN]), { onToggleLens: vi.fn(), lensWarningId: 'rain' });
    const where = screen.getByTestId('map-warning-where');
    expect(where.getAttribute('data-pressed')).toBe('true');
    expect(where.getAttribute('class'))
      .toBe('flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-plex-border px-2 py-1.5 max-sm:min-h-11 bg-plex-surface-light');
  });

  it('leaves out the names and the spoken sentence for a warning with no region, and the toggle when none is handed down', async () => {
    await mount(response([NO_REGIONS]));
    const where = screen.getByTestId('map-warning-where');
    expect(shape(where).map(([tag, id]) => [tag, id])).toEqual([
      ['SPAN', 'map-warning-where-count'],
      ['SPAN', null],
    ]);
    expect(where.children[0].textContent).toBe('1 place');
    expect(where.children[1].textContent).toBe('1 place');
  });

  it('prints the toggle as a pill and names it for the warning', async () => {
    await mount(response([RAIN]), { onToggleLens: vi.fn() });
    const toggle = screen.getByTestId('map-warning-where-toggle');
    expect(toggle.getAttribute('class')).toContain('rounded-full');
    expect(toggle.textContent).toBe('Show on map, Yellow warning of rain');
    expect(within(toggle).getByText(', Yellow warning of rain').getAttribute('class')).toBe('sr-only');
  });
});

describe('MapWarningChips Where row on a phone', () => {
  beforeEach(() => { installViewport(390); });

  it('lays its names, count and spoken count in one column beside the toggle, first in the opened region', async () => {
    await mount(response([RAIN]), {
      openId: 'rain', onToggleLens: vi.fn(), hiddenById: new Map([['rain', 2]]),
    });
    const where = within(screen.getByTestId('map-warning-region')).getByTestId('map-warning-where');
    expect(where.getAttribute('class')).toBe('flex items-start gap-2');
    expect(shape(where).map(([tag, id]) => [tag, id])).toEqual([
      ['DIV', null],
      ['BUTTON', 'map-warning-where-toggle'],
    ]);
    const column = where.children[0];
    expect(column.getAttribute('class')).toBe('flex min-w-0 flex-1 flex-col gap-0.5');
    expect(shape(column).map(([tag, id]) => [tag, id])).toEqual([
      ['SPAN', 'map-warning-regions'],
      ['SPAN', null],
      ['SPAN', 'map-warning-where-count'],
      ['SPAN', null],
    ]);
    expect(column.children[0].getAttribute('class')).toBe(FONT);
    expect(column.children[0].textContent).toBe('Northumberland, Tyne & Wear');
    expect(column.children[1].getAttribute('class')).toBe('sr-only');
    expect(column.children[1].textContent).toBe(SPOKEN_REGIONS);
    expect(column.children[2].getAttribute('class')).toBe(`whitespace-nowrap ${FONT}`);
    expect(column.children[2].textContent).toBe('3 places · 2 hidden');
    expect(column.children[3].getAttribute('class')).toBe('sr-only');
    expect(column.children[3].textContent).toBe('3 places, 2 hidden by your filters');
  });

  it('leaves out the names and the spoken sentence for a warning with no region', async () => {
    await mount(response([NO_REGIONS]), { openId: 'bare' });
    const where = screen.getByTestId('map-warning-where');
    expect(shape(where).map(([tag, id]) => [tag, id])).toEqual([['DIV', null]]);
    expect(shape(where.children[0]).map(([tag, id]) => [tag, id])).toEqual([
      ['SPAN', 'map-warning-where-count'],
      ['SPAN', null],
    ]);
  });

  it('prints the toggle as a 34px secondary button', async () => {
    await mount(response([RAIN]), { openId: 'rain', onToggleLens: vi.fn() });
    const toggle = screen.getByTestId('map-warning-where-toggle');
    expect(toggle.getAttribute('class')).toContain('h-[34px]');
    expect(toggle.getAttribute('class')).not.toContain('rounded-full');
  });
});

describe('MapWarningChips opened region and stale line', () => {
  it('prints the validity once in the opened region, ahead of the warning text', async () => {
    await mount(response([RAIN]), { openId: 'rain' });
    const region = screen.getByTestId('map-warning-region');
    const full = within(region).getByTestId('map-warning-full-validity');
    expect(full.textContent).toBe('Valid Mon 15 Jun, 01:00 to Tue 16 Jun, 00:59 (UK time)');
    expect(region.textContent.split('Valid Mon 15 Jun').length - 1).toBe(1);
  });

  it('prints only the stale line, with no row group, for a stale feed with no warning', async () => {
    await mount(response([], { stale: true, lastCheckedAt: `${DATE}T09:00:00Z` }));
    const box = screen.getByTestId('wf-map-warnings');
    expect(within(box).queryByRole('group')).toBeNull();
    expect(within(box).queryByTestId('map-warning-row')).toBeNull();
    expect(box.firstElementChild.getAttribute('class')).toBe('flex flex-col gap-1 px-2 py-1.5');
    expect(within(box).getByTestId('warning-stale').textContent).toBe('Last checked 1 h ago. These may be out of date.');
  });

  it('reveals every warning when "+N more" is pressed and then prints no "more" row', async () => {
    const four = ['a', 'b', 'c', 'd'].map((id, i) => warning({
      warningId: id, weatherTypes: ['WIND'], ...span, validFrom: `${DATE}T0${i}:00:00Z`,
    }));
    await mount(response(four));
    expect(screen.getAllByTestId('map-warning-row')).toHaveLength(3);
    fireEvent.click(screen.getByTestId('map-warning-more'));
    expect(screen.getAllByTestId('map-warning-row')).toHaveLength(4);
    expect(screen.queryByTestId('map-warning-more')).toBeNull();
  });
});

describe('MapWarningChips prop types', () => {
  function problems(props) {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    PropTypes.resetWarningCache();
    PropTypes.checkPropTypes(MapWarningChips.propTypes, props, 'prop', 'MapWarningChips');
    const messages = spy.mock.calls.map((c) => c[0]);
    spy.mockRestore();
    return messages;
  }

  it('accepts the props the Map hands down', () => {
    expect(problems({
      event: EVENT, openId: 'a', openPlaceId: 7, lensWarningId: 'a', hiddenById: new Map(),
    })).toEqual([]);
  });

  it('names a wrongly typed openId', () => {
    expect(problems({ openId: 5 })).toEqual([
      'Warning: Failed prop type: Invalid prop `openId` of type `number` supplied to `MapWarningChips`, expected `string`.',
    ]);
  });

  it('names a wrongly typed field of the event row', () => {
    expect(problems({ event: { kind: 5 } })).toEqual([
      'Warning: Failed prop type: Invalid prop `event.kind` of type `number` supplied to `MapWarningChips`, expected `string`.',
    ]);
  });
});
