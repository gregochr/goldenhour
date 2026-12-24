import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import useShellAskHost from '../hooks/useShellAskHost.js';
import useAskChoiceSuperseded from '../hooks/useAskChoiceSuperseded.js';

const ask = vi.hoisted(() => ({ latestSelectionNonce: 4, latestAnswerId: 'a1' }));
const guide = vi.hoisted(() => ({ guideModal: true }));
vi.mock('../context/AskContext.jsx', () => ({ useAsk: () => ask }));
vi.mock('../context/GuideContext.jsx', () => ({ useGuide: () => guide }));
vi.mock('../hooks/useAskSurface.js', () => ({ default: () => 'dock' }));
vi.mock('../hooks/useAskChoiceSuperseded.js', () => ({
  default: vi.fn(() => ({ overtakenNonce: 3, overtakenAnswerId: 'a0', overtake: 'take' })),
}));

beforeEach(() => vi.mocked(useAskChoiceSuperseded).mockClear());

describe('useShellAskHost', () => {
  it('hands the choice watcher the map\'s nonce and the conversation\'s latest pick', () => {
    renderHook(() => useShellAskHost({ mapHandoff: { nonce: 9 } }));
    expect(useAskChoiceSuperseded).toHaveBeenCalledWith(9, 4, 'a1');
  });

  it('hands it a null nonce before anything was sent to the map', () => {
    renderHook(() => useShellAskHost({ mapHandoff: null }));
    expect(useAskChoiceSuperseded).toHaveBeenCalledWith(null, 4, 'a1');
  });

  it('returns the conversation, the band, the guide and what was overtaken', () => {
    const { result } = renderHook(() => useShellAskHost({ mapHandoff: null }));
    expect(result.current).toMatchObject({
      ask, askSurface: 'dock', guide, guideModal: true, overtakenNonce: 3, overtakenAnswerId: 'a0', overtake: 'take',
    });
  });

  it('keeps the same empty refs and upsell id from one render to the next', () => {
    const { result, rerender } = renderHook(() => useShellAskHost({ mapHandoff: null }));
    const first = result.current;
    rerender();
    for (const name of ['askTriggerRef', 'askUpsellRootRef', 'askDockInputRef']) {
      expect(result.current[name]).toBe(first[name]);
      expect(result.current[name]).toStrictEqual({ current: null });
    }
    expect(result.current.askUpsellId).toBe(first.askUpsellId);
    expect(first.askUpsellId).toBeTruthy();
  });
});
