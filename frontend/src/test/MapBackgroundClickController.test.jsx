/**
 * `MapBackgroundClickController` — a click on empty map ground calls back; it listens on `click` only, never on
 * `mousedown` (a pan would otherwise clear the selection at its start).
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';

let handlers;
vi.mock('react-leaflet', () => ({
  useMapEvents: (h) => { handlers = h; return null; },
}));

import MapBackgroundClickController from '../components/map/controllers/MapBackgroundClickController.jsx';

describe('MapBackgroundClickController', () => {
  it('calls back on a map click', () => {
    const onBackgroundClick = vi.fn();
    render(<MapBackgroundClickController onBackgroundClick={onBackgroundClick} />);

    handlers.click();

    expect(onBackgroundClick).toHaveBeenCalledTimes(1);
  });

  it('registers only a click handler', () => {
    render(<MapBackgroundClickController onBackgroundClick={vi.fn()} />);

    expect(Object.keys(handlers)).toEqual(['click']);
  });
});
