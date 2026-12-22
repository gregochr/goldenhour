import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import MapScreenFind from '../components/shell/MapScreenFind.jsx';

/**
 * The map view's Find control (shell-app-split-plan.md W8), one button per arm. The text, name and shortcut of each arm
 * are pinned through the shell in `WindowFirstShellMapView`; these hold the component's own contract.
 */
const PHONE_CLASS = 'inline-flex h-11 w-11 flex-none items-center justify-center rounded-ctl border border-edge bg-surface tabular-nums text-xl leading-none text-ink hover:bg-chip focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';
const draw = (isMobile, openFind = vi.fn()) => {
  render(<MapScreenFind isMobile={isMobile} openFind={openFind} />);
  return { openFind, button: screen.getByRole('button', { name: 'Find' }) };
};

afterEach(cleanup);

describe.each([['on a phone', true], ['off the phone', false]])('MapScreenFind %s', (_arm, isMobile) => {
  it('is a plain button', () => {
    expect(draw(isMobile).button).toHaveAttribute('type', 'button');
  });

  it('hides the glyph from a screen reader', () => {
    expect(draw(isMobile).button.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('calls openFind once on a click', () => {
    const { openFind, button } = draw(isMobile);
    fireEvent.click(button);
    expect(openFind).toHaveBeenCalledTimes(1);
  });
});

describe('MapScreenFind classes', () => {
  it('carries the 44px icon class on a phone', () => {
    expect(draw(true).button).toHaveAttribute('class', PHONE_CLASS);
  });

  it('carries the pane button class off the phone', () => {
    expect(draw(false).button).toHaveAttribute('class', 'wf-map-screen-btn tabular-nums');
  });
});
