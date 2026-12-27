import { describe, it, expect, vi } from 'vitest';
import { postcodeLookupFailure } from '../utils/postcodeLookupError.js';
import { placeActionProps } from '../utils/placeActionProps.js';
import { requireSession } from '../utils/sessionAnswer.js';

/** Three small guards a reader meets when something else has gone wrong. */
describe('when a lookup or a sign-in answers badly', () => {
  it('words a postcode failure that came with no response', () => {
    expect(postcodeLookupFailure(new Error('offline')))
      .toEqual({ message: 'Couldn\'t look that up. Try again.', refused: false });
  });

  it('refuses an empty sign-in answer as unreachable, not as a crash', () => {
    expect(() => requireSession(undefined)).toThrow('reach');
  });
});

describe('the zoom action of a place', () => {
  const card = { location: { lat: 55, lon: -1.5 } };

  it('does nothing on a map that cannot fly', () => {
    expect(() => placeActionProps({}, card).onZoom()).not.toThrow();
  });

  it('flies on a map that cannot say its zoom', () => {
    const flyTo = vi.fn();

    placeActionProps({ flyTo }, card).onZoom();

    expect(flyTo).toHaveBeenCalledWith([55, -1.5], expect.any(Number));
  });
});
