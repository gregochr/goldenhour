import React from 'react';
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import AskDockFallback from '../components/shell/AskDockFallback.jsx';
import { ASK_DOCK_ID } from '../components/ask/askIds.js';

describe('AskDockFallback', () => {
  it('renders an empty, inert, hidden aside carrying the dock id, band and sticky mark', () => {
    const { container } = render(<AskDockFallback band="wide" sticky />);
    expect(container.innerHTML).toBe(
      `<aside id="${ASK_DOCK_ID}" aria-hidden="true" inert="" data-testid="ask-dock-fallback" `
      + 'data-band="wide" data-sticky="" class="wf-ask-dock"></aside>',
    );
  });

  it('leaves the sticky attribute off when not sticky and reports the desktop band', () => {
    const { container } = render(<AskDockFallback band="desktop" sticky={false} />);
    expect(container.innerHTML).toBe(
      `<aside id="${ASK_DOCK_ID}" aria-hidden="true" inert="" data-testid="ask-dock-fallback" `
      + 'data-band="desktop" class="wf-ask-dock"></aside>',
    );
  });
});
