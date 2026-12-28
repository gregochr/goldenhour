/**
 * {@link useCutMark}: which prose in a clipping box is marked, and how far down it may be painted. jsdom lays nothing
 * out, so the box, its blocks and each line are given their geometry.
 */
import React from 'react';
import {
  describe, it, expect, afterEach, beforeEach, vi,
} from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { useCutMark } from '../hooks/useCutMark.js';

const FOOT = 100;
const original = Range.prototype.getClientRects;
/** Each word's line, as [top, bottom]; a test moves one to reflow it. */
let lines;
let watched;

beforeEach(() => {
  lines = {};
  watched = new Map();
  Range.prototype.getClientRects = function rects() {
    const [top, bottom] = lines[this.startContainer.textContent];
    return [{ top, bottom, height: bottom - top }];
  };
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback) { this.callback = callback; }

    observe(node) { watched.set(node, this.callback); }

    disconnect() { watched.clear(); }
  });
});

afterEach(() => {
  Range.prototype.getClientRects = original;
  vi.unstubAllGlobals();
});

function Box({ blocks }) {
  const ref = useCutMark();
  return (
    <div ref={ref} data-testid="box">
      {blocks.map(([word, prose]) => (
        <p key={word} data-testid={word} {...(prose ? { 'data-cut-prose': true } : {})}>{word}</p>
      ))}
    </div>
  );
}

/** A box `FOOT` tall holding one block per entry; each block starts where its line does. */
function draw(entries) {
  Object.assign(lines, Object.fromEntries(entries.map(([word, line]) => [word, line])));
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
    return this.dataset.testid === 'box' ? { bottom: FOOT } : { top: lines[this.textContent]?.[0] ?? 0 };
  });
  const view = render(<Box blocks={entries.map(([word, , prose = true]) => [word, prose])} />);
  return { ...view, block: (word) => view.getByTestId(word) };
}

const paintedTo = (node) => node.style.getPropertyValue('--wf-cut-at');

describe('useCutMark', () => {
  afterEach(() => vi.restoreAllMocks());

  it('paints a cut block down to the top of its first line that is not whole', () => {
    const { block } = draw([['half', [90, 111]], ['below', [120, 140]]]);
    expect(block('half')).toHaveAttribute('data-cut');
    expect(paintedTo(block('half'))).toBe('0px');
    expect(block('below')).toHaveAttribute('data-cut');
    expect(paintedTo(block('below'))).toBe('-20px');
  });

  it('leaves whole prose alone, within rounding, whatever is hidden under it', () => {
    const { block } = draw([['whole', [40, 100.4]], ['below', [101, 121]]]);
    expect(block('whole')).not.toHaveAttribute('data-cut');
    expect(paintedTo(block('whole'))).toBe('');
  });

  it.each(['verdict', 'warning chip'])('never marks a clipped %s, and still marks the prose below it', (name) => {
    const { block } = draw([[name, [80, 122], false], ['why', [126, 146]]]);
    expect(block(name)).not.toHaveAttribute('data-cut');
    expect(paintedTo(block(name))).toBe('');
    expect(block('why')).toHaveAttribute('data-cut');
  });

  it('looks again on a scroll', () => {
    const view = draw([['why', [90, 111]]]);
    lines.why = [40, 61];
    act(() => { fireEvent.scroll(view.getByTestId('box')); });
    expect(view.block('why')).not.toHaveAttribute('data-cut');
    expect(paintedTo(view.block('why'))).toBe('');
  });

  it('looks again when text reflows under a box that keeps its size', () => {
    const { block } = draw([['why', [40, 61]]]);
    expect(block('why')).not.toHaveAttribute('data-cut');
    lines.why = [90, 111];
    act(() => { watched.get(block('why'))(); });
    expect(block('why')).toHaveAttribute('data-cut');
  });

  it('watches and marks content that arrives without a render', async () => {
    const view = draw([['why', [40, 61]]]);
    const late = document.createElement('p');
    late.dataset.cutProse = '';
    late.textContent = 'late';
    lines.late = [90, 111];
    await act(async () => { view.getByTestId('box').appendChild(late); });
    expect(watched.has(late)).toBe(true);
    expect(late).toHaveAttribute('data-cut');
  });
});
