import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import useDockColumn from '../hooks/useDockColumn.js';
import useDockEdge from '../hooks/useDockEdge.js';

vi.mock('../hooks/useDockEdge.js', () => ({ default: vi.fn(() => 340) }));

const shellRef = { current: null };
const run = (over) => renderHook(() => useDockColumn({
  askDockShown: false, guideDockShown: false, mapOpen: true, shellRef, ...over,
})).result.current;

beforeEach(() => vi.clearAllMocks());

describe('useDockColumn', () => {
  it.each([
    ['nothing is docked', {}, false],
    ["Ask's dock is", { askDockShown: true }, true],
    ['the guide is', { guideDockShown: true }, true],
  ])('makes a row when %s', (_name, over, dockedRow) => {
    expect(run(over)).toStrictEqual({ dockedRow, dockEdge: 340 });
  });

  it.each([
    ['the view is open beside a column', { askDockShown: true }, true],
    ['the view is closed', { askDockShown: true, mapOpen: false }, false],
    ['there is no column', {}, false],
  ])('measures the edge only when %s', (_name, over, active) => {
    run(over);
    expect(useDockEdge).toHaveBeenCalledWith(shellRef, active);
  });
});
