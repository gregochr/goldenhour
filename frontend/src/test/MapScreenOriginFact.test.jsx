import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import MapScreenOriginFact from '../components/shell/MapScreenOriginFact.jsx';

/** The phone's origin button on the map view (shell-app-split-plan.md W8). */
const CLASS = 'relative inline-flex max-w-[170px] items-center gap-1 border-b border-dotted border-ink-3 text-ink after:absolute after:-inset-x-1 after:-inset-y-3 after:content-[\'\'] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';
const draw = (origin, homePlace = 'Newcastle', openFind = vi.fn()) => {
  render(<MapScreenOriginFact origin={origin} homePlace={homePlace} openFind={openFind} />);
  return { openFind, button: screen.getByTestId('map-screen-origin') };
};

afterEach(cleanup);

describe('MapScreenOriginFact at home', () => {
  it('is named for the home place', () => {
    expect(draw(null).button).toHaveAccessibleName('Plan from: Home, Newcastle. Change');
  });

  it('reads "from Home"', () => {
    expect(draw(null).button.firstElementChild.textContent).toBe('from Home');
  });

  it('reads "from Home" for an origin with no base name', () => {
    expect(draw({ baseName: null }).button.firstElementChild.textContent).toBe('from Home');
  });
});

describe('MapScreenOriginFact away', () => {
  it('is named for the base name', () => {
    expect(draw({ baseName: 'Keswick' }).button).toHaveAccessibleName('Plan from: Keswick. Change');
  });

  it('reads "from Keswick"', () => {
    expect(draw({ baseName: 'Keswick' }).button.firstElementChild.textContent).toBe('from Keswick');
  });

  it('is named for the base name when there is no home place', () => {
    expect(draw({ baseName: 'Keswick' }, null).button).toHaveAccessibleName('Plan from: Keswick. Change');
  });
});

describe('MapScreenOriginFact shape', () => {
  it('is a plain button', () => {
    expect(draw(null).button).toHaveAttribute('type', 'button');
  });

  it('carries the quiet text-button class', () => {
    expect(draw(null).button).toHaveAttribute('class', CLASS);
  });

  it('truncates the label', () => {
    expect(draw(null).button.firstElementChild).toHaveAttribute('class', 'truncate');
  });

  it('ends with the caret', () => {
    expect(draw(null).button.lastElementChild).toHaveAttribute('class', 'wf-caret flex-none');
  });

  it('draws the caret as an svg', () => {
    expect(draw(null).button.lastElementChild.tagName.toLowerCase()).toBe('svg');
  });

  it('calls openFind once on a click', () => {
    const { openFind, button } = draw(null);
    fireEvent.click(button);
    expect(openFind).toHaveBeenCalledTimes(1);
  });
});
