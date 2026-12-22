import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import useAskChoiceSuperseded from '../hooks/useAskChoiceSuperseded.js';

/** The hook at its latest inputs: the map handoff's nonce, and Ask's newest choice and landed answer. */
const render = () => renderHook(
  ({ door, choice, answer }) => useAskChoiceSuperseded(door, choice, answer),
  { initialProps: { door: null, choice: 1, answer: 2 } },
);

describe('useAskChoiceSuperseded, the answer a press overtook', () => {
  it('is nothing before any press', () => {
    expect(render().result.current.overtakenAnswerId).toBeNull();
  });

  it('is the one that had landed at a door, and stays so when a newer one lands', () => {
    const view = render();
    view.rerender({ door: 0, choice: 1, answer: 2 });
    view.rerender({ door: 0, choice: 1, answer: 3 });

    expect(view.result.current.overtakenAnswerId).toBe(2);
  });

  it('is not taken at the rewind’s seed handoff, whose nonce is negative and no press', () => {
    const view = render();
    view.rerender({ door: -1, choice: 1, answer: 2 });

    expect(view.result.current.overtakenAnswerId).toBeNull();
  });

  it('is the one that had landed at a press on the map itself', () => {
    const view = render();
    view.rerender({ door: null, choice: 1, answer: 4 });
    act(() => view.result.current.overtake());

    expect(view.result.current.overtakenAnswerId).toBe(4);
  });
});
