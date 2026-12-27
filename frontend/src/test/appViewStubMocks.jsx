/** The overlay map and the Operations pane, stubbed for `App` suites that read neither. */
import React from 'react';
import { vi } from 'vitest';

vi.mock('../components/MapView.jsx', () => ({
  default: () => <div data-testid="overlay-map-stub" />,
}));
vi.mock('../components/ManageView.jsx', () => ({
  default: () => <div data-testid="manage-stub" />,
}));
