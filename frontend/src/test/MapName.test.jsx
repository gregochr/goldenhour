import React from 'react';
import {
  describe, it, expect, vi,
} from 'vitest';
import { fireEvent, render } from '@testing-library/react';

const container = document.createElement('div');
vi.mock('react-leaflet', () => ({ useMap: () => ({ getContainer: () => container }) }));

import MapName from '../components/map/controllers/MapName.jsx';

describe('MapName', () => {
  it('names the Leaflet container as a group called Map', () => {
    render(<MapName />);

    expect(container.getAttribute('role')).toBe('group');
    expect(container.getAttribute('aria-label')).toBe('Map');
  });

  it('marks a pointer press, so no ring is drawn for it, until a key is pressed', () => {
    const { unmount } = render(<MapName />);

    fireEvent.pointerDown(container);
    expect(container.hasAttribute('data-by-pointer')).toBe(true);
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(container.hasAttribute('data-by-pointer')).toBe(false);

    unmount();
    fireEvent.pointerDown(container);
    expect(container.hasAttribute('data-by-pointer')).toBe(false);
  });
});
