import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import MapScreenOriginFact from '../components/shell/MapScreenOriginFact.jsx';

/**
 * The phone's origin button (shell-app-split-plan.md W8). Its names and label are pinned through the shell in
 * `WindowFirstShellMapView`; these hold the component's own contract.
 */
const CLASS = 'relative inline-flex max-w-[170px] items-center gap-1 border-b border-dotted border-ink-3 text-ink after:absolute after:-inset-x-1 after:-inset-y-3 after:content-[\'\'] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';
const draw = (origin = null, openFind = vi.fn()) => {
  render(<MapScreenOriginFact origin={origin} homePlace="Newcastle" openFind={openFind} />);
  return { openFind, button: screen.getByRole('button', { name: 'Plan from: Home, Newcastle. Change' }) };
};

afterEach(cleanup);

describe('MapScreenOriginFact', () => {
  it('is a plain button', () => {
    expect(draw().button).toHaveAttribute('type', 'button');
  });

  it('carries the quiet text-button class', () => {
    expect(draw().button).toHaveAttribute('class', CLASS);
  });

  it('calls openFind once on a click', () => {
    const { openFind, button } = draw();
    fireEvent.click(button);
    expect(openFind).toHaveBeenCalledTimes(1);
  });

  it('reads "from Home" for an origin whose base name is null', () => {
    expect(draw({ baseName: null }).button).toHaveTextContent(/^from Home$/);
  });

  it('names the base name when away', () => {
    cleanup();
    render(<MapScreenOriginFact origin={{ baseName: 'Keswick' }} homePlace="Newcastle" openFind={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Plan from: Keswick. Change' })).toHaveTextContent(/^from Keswick$/);
  });
});
