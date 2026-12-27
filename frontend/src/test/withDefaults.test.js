import { describe, it, expect } from 'vitest';
import withDefaults from '../utils/withDefaults.js';
import { SHELL_DEFAULTS } from '../utils/shellTables.js';

describe('withDefaults', () => {
  const DEFAULTS = { flag: true, count: 5, door: 'open', name: 'x' };

  it('fills a prop that is missing or undefined', () => {
    expect(withDefaults({ flag: undefined }, DEFAULTS)).toStrictEqual(DEFAULTS);
  });

  it('keeps null, false, 0 and the empty string', () => {
    const passed = { flag: false, count: 0, door: null, name: '' };

    expect(withDefaults(passed, DEFAULTS)).toStrictEqual(passed);
  });

  it('carries props that have no default and leaves the input alone', () => {
    const passed = { other: 'y', flag: undefined };

    expect(withDefaults(passed, DEFAULTS)).toStrictEqual({ other: 'y', ...DEFAULTS });
    expect(passed).toStrictEqual({ other: 'y', flag: undefined });
  });
});

describe('SHELL_DEFAULTS', () => {
  it('holds each defaulted shell prop and its value', () => {
    expect(SHELL_DEFAULTS).toStrictEqual({
      operationsOpen: false,
      onOpenOperations: null,
      onCloseOperations: null,
      healthDot: null,
      healthStatusLine: null,
      homeCoords: null,
      onScreenChange: null,
      mapHandoff: null,
      onOpenMapTab: null,
      settingsOpen: false,
      forecastDates: null,
      registerCloseDialogs: null,
      onFindOnMap: null,
      onFindOpenChange: null,
      registerOpenMap: null,
      loadMapRoute: null,
      onLoadMapRouteHandled: null,
      placesHintDue: false,
      onDismissPlacesHint: null,
      onSettlePlacesHint: null,
      placesPending: false,
    });
    expect(Object.isFrozen(SHELL_DEFAULTS)).toBe(true);
  });
});
