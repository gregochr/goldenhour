/**
 * `paneIsOffScreen` — whether the Map pane is detached or inside a hidden tab panel (the drilldown-close focus
 * restore must not pull focus onto a pane the reader cannot see).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { paneIsOffScreen } from '../utils/paneIsOffScreen.js';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('paneIsOffScreen', () => {
  it('treats a missing pane as off screen', () => {
    expect(paneIsOffScreen(null)).toBe(true);
    expect(paneIsOffScreen(undefined)).toBe(true);
  });

  it('treats a detached pane as off screen', () => {
    expect(paneIsOffScreen(document.createElement('div'))).toBe(true);
  });

  it('treats a pane inside a [hidden] ancestor as off screen', () => {
    const panel = document.createElement('div');
    panel.hidden = true;
    const pane = document.createElement('div');
    panel.appendChild(pane);
    document.body.appendChild(panel);

    expect(paneIsOffScreen(pane)).toBe(true);
  });

  it('treats a connected pane with no hidden ancestor as on screen', () => {
    const pane = document.createElement('div');
    document.body.appendChild(pane);

    expect(paneIsOffScreen(pane)).toBe(false);
  });
});
