import { describe, it, expect } from 'vitest';
import {
  ASK_DOCK_CONTEXT, ASK_FIELD_WIDTH, ASK_VIEW, LOAD_WORD, NIGHT_KIND_TYPE, loadRouteFocus, loadRouteNote,
} from '../utils/shellTables.js';

describe('shellTables lookup tables', () => {
  it('names the view chip and the sent view for the screen and for the map view', () => {
    expect(ASK_VIEW).toEqual({
      plan: { view: 'plan', label: 'This week · all regions' },
      map: { view: 'map', label: 'Map · all regions' },
    });
  });

  it('says what the dock sits beside on the screen and on the map', () => {
    expect(ASK_DOCK_CONTEXT).toEqual({ plan: 'on This week', map: 'on Map' });
  });

  it('gives the Ask field 260px on tablet and desktop and 340px on the wide band', () => {
    expect(ASK_FIELD_WIDTH).toEqual({ tablet: 260, desktop: 260, wide: 340 });
  });

  it('maps a night trigger kind to its served target type', () => {
    expect(NIGHT_KIND_TYPE).toEqual({ aurora: 'AURORA', astro: 'ASTRO' });
  });

  it('speaks each event type as a word for the passed-window note', () => {
    expect(LOAD_WORD).toEqual({ SUNRISE: 'sunrise', SUNSET: 'sunset', ASTRO: 'night', AURORA: 'aurora' });
  });
});

describe('loadRouteNote', () => {
  it('says a past sunrise has passed', () => {
    expect(loadRouteNote('past', 'SUNRISE')).toBe('That sunrise has passed');
  });

  it('says a past night has passed for an astro window', () => {
    expect(loadRouteNote('past', 'ASTRO')).toBe('That night has passed');
  });

  it('falls back to the word window for an event type it has no word for', () => {
    expect(loadRouteNote('past', 'ODD')).toBe('That window has passed');
    expect(loadRouteNote('past', undefined)).toBe('That window has passed');
  });

  it('says an unforecast window is not forecast yet whatever its event type', () => {
    expect(loadRouteNote('unforecast', 'SUNSET')).toBe('Not forecast yet');
  });

  it('carries no note for a window that is fine', () => {
    expect(loadRouteNote('ok', 'SUNSET')).toBeNull();
  });
});

describe('loadRouteFocus', () => {
  const place = { id: 7, name: 'Bamburgh', extra: 'ignored' };

  it('focuses the aurora night rather than the place for an aurora window', () => {
    expect(loadRouteFocus({ eventType: 'AURORA' }, place)).toEqual({ kind: 'aurora' });
  });

  it('focuses the astro night rather than the place for an astro window', () => {
    expect(loadRouteFocus({ eventType: 'ASTRO' }, place)).toEqual({ kind: 'astro' });
  });

  it('focuses the named place with only its kind, id and name for a solar window', () => {
    expect(loadRouteFocus({ eventType: 'SUNSET' }, place)).toEqual({ kind: 'location', id: 7, name: 'Bamburgh' });
  });

  it('focuses the named place when there is no judged window', () => {
    expect(loadRouteFocus(null, place)).toEqual({ kind: 'location', id: 7, name: 'Bamburgh' });
  });

  it('focuses nothing with no place and a solar window', () => {
    expect(loadRouteFocus({ eventType: 'SUNRISE' }, null)).toBeNull();
  });

  it('still focuses a night with no place', () => {
    expect(loadRouteFocus({ eventType: 'AURORA' }, null)).toEqual({ kind: 'aurora' });
  });
});
