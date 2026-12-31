import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import useLiftToApp from '../hooks/useLiftToApp.js';

/** The shell's lift of the evaluation scores to `App`: on mount, then only when the value or receiver changes. */
const SCORES = { 'a|2026-12-21|SUNRISE': 4 };
const props = (over = {}) => ({ evaluationScores: SCORES, onEvaluationScoresChange: vi.fn(), ...over });

describe('useLiftToApp', () => {
  it('lifts the scores on mount, as they are', () => {
    const p = props();
    renderHook(() => useLiftToApp(p));
    expect(p.onEvaluationScoresChange.mock.calls).toEqual([[SCORES]]);
  });

  it('lifts undefined scores as undefined, with no default', () => {
    const p = props({ evaluationScores: undefined });
    renderHook(() => useLiftToApp(p));
    expect(p.onEvaluationScoresChange.mock.calls).toEqual([[undefined]]);
  });

  it('lifts again when the scores change, and not on a rerender with the same ones', () => {
    const p = props();
    const { rerender } = renderHook((q) => useLiftToApp(q), { initialProps: p });
    rerender({ ...p });
    const nextScores = { 'b|2026-12-22|SUNSET': 2 };
    rerender({ ...p, evaluationScores: nextScores });
    expect(p.onEvaluationScoresChange.mock.calls).toEqual([[SCORES], [nextScores]]);
  });

  it('re-lifts to a new receiver', () => {
    const p = props();
    const { rerender } = renderHook((q) => useLiftToApp(q), { initialProps: p });
    const next = vi.fn();
    rerender({ ...p, onEvaluationScoresChange: next });
    expect(next.mock.calls).toEqual([[SCORES]]);
  });

  it('tolerates an absent receiver', () => {
    expect(() => renderHook(() => useLiftToApp(props({ onEvaluationScoresChange: null })))).not.toThrow();
  });
});
