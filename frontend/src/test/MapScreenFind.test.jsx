import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import MapScreenFind from '../components/shell/MapScreenFind.jsx';

/** The map view's Find control (shell-app-split-plan.md W8), one button per arm. */
const PHONE_CLASS = 'inline-flex h-11 w-11 flex-none items-center justify-center rounded-ctl border border-edge bg-surface tabular-nums text-xl leading-none text-ink hover:bg-chip focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';
const draw = (isMobile, openFind = vi.fn()) => {
  render(<MapScreenFind isMobile={isMobile} openFind={openFind} />);
  return { openFind, button: screen.getByRole('button', { name: 'Find' }) };
};

afterEach(cleanup);

describe('MapScreenFind on a phone', () => {
  it('is an icon button carrying the glyph alone', () => {
    expect(draw(true).button.textContent).toBe('⌕');
  });

  it('carries the 44px icon class', () => {
    expect(draw(true).button).toHaveAttribute('class', PHONE_CLASS);
  });

  it('keeps its test id', () => {
    expect(draw(true).button).toHaveAttribute('data-testid', 'map-screen-find');
  });

  it('is a plain button', () => {
    expect(draw(true).button).toHaveAttribute('type', 'button');
  });

  it('names the shortcut', () => {
    expect(draw(true).button).toHaveAttribute('aria-keyshortcuts', 'Meta+K Control+K');
  });

  it('hides the glyph from a screen reader', () => {
    expect(draw(true).button.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('calls openFind once on a click', () => {
    const { openFind, button } = draw(true);
    fireEvent.click(button);
    expect(openFind).toHaveBeenCalledTimes(1);
  });
});

describe('MapScreenFind off the phone', () => {
  it('is a text button carrying the glyph and the word', () => {
    expect(draw(false).button.textContent).toBe('⌕ Find');
  });

  it('carries the pane button class', () => {
    expect(draw(false).button).toHaveAttribute('class', 'wf-map-screen-btn tabular-nums');
  });

  it('keeps its test id', () => {
    expect(draw(false).button).toHaveAttribute('data-testid', 'map-screen-find');
  });

  it('is a plain button', () => {
    expect(draw(false).button).toHaveAttribute('type', 'button');
  });

  it('names the shortcut', () => {
    expect(draw(false).button).toHaveAttribute('aria-keyshortcuts', 'Meta+K Control+K');
  });

  it('hides the glyph from a screen reader', () => {
    expect(draw(false).button.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('calls openFind once on a click', () => {
    const { openFind, button } = draw(false);
    fireEvent.click(button);
    expect(openFind).toHaveBeenCalledTimes(1);
  });
});
