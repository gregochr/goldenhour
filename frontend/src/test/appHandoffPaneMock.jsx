/** The real shell with its map doors registered, over a Map pane printing the handoff and the selected date. */
import React from 'react';
import { vi } from 'vitest';

vi.mock('../components/WindowFirstShell.jsx', async (importOriginal) => (
  (await import('./shellMapDoor.js')).withMapDoors(await importOriginal())
));
vi.mock('../components/WindowFirstMapPane.jsx', () => ({
  default: ({ handoff, selectedDate }) => (
    <div data-testid="map-pane-stub" data-selected-date={selectedDate ?? ''}>
      <span data-testid="map-pane-handoff">{handoff ? JSON.stringify(handoff) : 'none'}</span>
    </div>
  ),
}));
