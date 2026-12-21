import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import useLiftToApp from '../hooks/useLiftToApp.js';

/**
 * The shell's two lifts to `App` (shell-app-split-plan.md W3): the evaluation scores and the seasonal features, each
 * fired on mount and again only when its own value or receiver changes.
 */
const SCORES = { 'a|2026-12-21|SUNRISE': 4 };
const FEATURES = [{ id: 'bluebells' }];
const props = (over = {}) => ({
  evaluationScores: SCORES,
  onEvaluationScoresChange: vi.fn(),
  seasonalFeatures: FEATURES,
  onSeasonalFeaturesChange: vi.fn(),
  ...over,
});

describe('useLiftToApp', () => {
  it('lifts both values on mount, the scores as they are and the features as they are', () => {
    const p = props();
    renderHook(() => useLiftToApp(p));
    expect(p.onEvaluationScoresChange.mock.calls).toEqual([[SCORES]]);
    expect(p.onSeasonalFeaturesChange.mock.calls).toEqual([[FEATURES]]);
  });

  it('lifts an empty list when the briefing carries no features field at all', () => {
    const p = props({ seasonalFeatures: undefined });
    renderHook(() => useLiftToApp(p));
    expect(p.onSeasonalFeaturesChange.mock.calls).toEqual([[[]]]);
  });

  it('lifts an empty list for a null features field', () => {
    const p = props({ seasonalFeatures: null });
    renderHook(() => useLiftToApp(p));
    expect(p.onSeasonalFeaturesChange.mock.calls).toEqual([[[]]]);
  });

  it('keeps an explicit empty list as the very array it was given', () => {
    const empty = [];
    const p = props({ seasonalFeatures: empty });
    renderHook(() => useLiftToApp(p));
    expect(p.onSeasonalFeaturesChange.mock.calls[0][0]).toBe(empty);
  });

  it('lifts undefined scores as undefined, with no default', () => {
    const p = props({ evaluationScores: undefined });
    renderHook(() => useLiftToApp(p));
    expect(p.onEvaluationScoresChange.mock.calls).toEqual([[undefined]]);
  });

  it('fires only the lift whose value changed', () => {
    const p = props();
    const { rerender } = renderHook((q) => useLiftToApp(q), { initialProps: p });
    const nextScores = { 'b|2026-12-22|SUNSET': 2 };
    rerender({ ...p, evaluationScores: nextScores });
    expect(p.onEvaluationScoresChange.mock.calls).toEqual([[SCORES], [nextScores]]);
    expect(p.onSeasonalFeaturesChange.mock.calls).toEqual([[FEATURES]]);
    const nextFeatures = [{ id: 'aurora' }];
    rerender({ ...p, evaluationScores: nextScores, seasonalFeatures: nextFeatures });
    expect(p.onEvaluationScoresChange.mock.calls).toEqual([[SCORES], [nextScores]]);
    expect(p.onSeasonalFeaturesChange.mock.calls).toEqual([[FEATURES], [nextFeatures]]);
  });

  it('fires neither lift on a rerender with the same values and receivers', () => {
    const p = props();
    const { rerender } = renderHook((q) => useLiftToApp(q), { initialProps: p });
    rerender({ ...p });
    expect(p.onEvaluationScoresChange).toHaveBeenCalledTimes(1);
    expect(p.onSeasonalFeaturesChange).toHaveBeenCalledTimes(1);
  });

  it('re-lifts to a new receiver', () => {
    const p = props();
    const { rerender } = renderHook((q) => useLiftToApp(q), { initialProps: p });
    const nextScoresCb = vi.fn();
    const nextFeaturesCb = vi.fn();
    rerender({ ...p, onEvaluationScoresChange: nextScoresCb, onSeasonalFeaturesChange: nextFeaturesCb });
    expect(nextScoresCb.mock.calls).toEqual([[SCORES]]);
    expect(nextFeaturesCb.mock.calls).toEqual([[FEATURES]]);
  });

  it('lifts the empty features list once across rerenders while the field stays undefined', () => {
    const p = props({ seasonalFeatures: undefined });
    const { rerender } = renderHook((q) => useLiftToApp(q), { initialProps: p });
    rerender({ ...p });
    rerender({ ...p });
    rerender({ ...p });
    expect(p.onSeasonalFeaturesChange.mock.calls).toEqual([[[]]]);
  });

  it('fires the scores lift before the features lift', () => {
    const order = [];
    renderHook(() => useLiftToApp(props({
      onEvaluationScoresChange: () => order.push('scores'),
      onSeasonalFeaturesChange: () => order.push('features'),
    })));
    expect(order).toEqual(['scores', 'features']);
  });

  it('tolerates both receivers being absent', () => {
    expect(() => renderHook(() => useLiftToApp(props({
      onEvaluationScoresChange: null, onSeasonalFeaturesChange: undefined,
    })))).not.toThrow();
  });
});
