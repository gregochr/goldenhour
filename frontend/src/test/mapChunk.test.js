import { describe, it, expect, vi } from 'vitest';
import { preloadMapChunk } from '../utils/mapChunk.js';

const loads = vi.hoisted(() => ({ count: 0 }));

// The real pane drags Leaflet in; counting how many times its module is evaluated shows whether the preload fetched it.
vi.mock('../components/WindowFirstMapPane.jsx', () => {
  loads.count += 1;
  return { default: () => null };
});

describe('preloadMapChunk — what the idle callback does', () => {
  it('fetches the map pane\'s module when the browser is idle, and not before', async () => {
    let idle;
    const win = {
      requestIdleCallback: vi.fn((callback) => { idle = callback; return 1; }),
      cancelIdleCallback: vi.fn(),
    };
    preloadMapChunk(win);
    await Promise.resolve();
    expect(loads.count).toBe(0);
    idle();
    await vi.waitFor(() => expect(loads.count).toBe(1));
  });
});
