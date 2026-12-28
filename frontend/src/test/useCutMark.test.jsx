/**
 * {@link useCutMark}: the mark on a clipped box and how much of its foot holds a half-drawn line. jsdom lays nothing out,
 * so the box and each line are given their geometry.
 */
import React from 'react';
import {
  describe, it, expect, afterEach, vi,
} from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { useCutMark } from '../hooks/useCutMark.js';

const FOOT = 100;
const original = Range.prototype.getClientRects;

afterEach(() => {
  Range.prototype.getClientRects = original;
  vi.restoreAllMocks();
});

function Box({ words }) {
  const ref = useCutMark();
  return <div ref={ref} data-testid="box">{words.map((word) => <p key={word}>{word}</p>)}</div>;
}

/** Draws one line per word, at the given [top, bottom], in a box `FOOT` tall that holds `content` px. */
function draw(lines, { content = 200 } = {}) {
  Range.prototype.getClientRects = function rects() {
    const [top, bottom] = lines[this.startContainer.textContent];
    return [{ top, bottom, height: bottom - top }];
  };
  const view = render(<Box words={Object.keys(lines)} />);
  const box = view.getByTestId('box');
  box.getBoundingClientRect = () => ({ bottom: FOOT });
  Object.defineProperties(box, {
    scrollHeight: { value: content, configurable: true },
    clientHeight: { value: FOOT, configurable: true },
  });
  act(() => { fireEvent.scroll(box); });
  return box;
}

const depth = (box) => box.style.getPropertyValue('--wf-cut');

describe('useCutMark', () => {
  it('states the depth down from the top of the highest half-drawn line', () => {
    const box = draw({ whole: [40, 60], half: [90, 111], 'higher half': [84, 105], below: [120, 140] });
    expect(box).toHaveAttribute('data-cut');
    expect(depth(box)).toBe('16px');
  });

  it('takes nothing where the edge falls between lines, within rounding, or through screen-reader text', () => {
    const box = draw({ whole: [80, 100.4], hidden: [99.5, 100.5], below: [101, 121] });
    expect(box).toHaveAttribute('data-cut');
    expect(depth(box)).toBe('0px');
  });

  it('marks nothing and takes nothing where all of it is shown', () => {
    const box = draw({ half: [90, 111] }, { content: FOOT });
    expect(box).not.toHaveAttribute('data-cut');
    expect(depth(box)).toBe('0px');
  });
});
