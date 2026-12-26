import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import useModelConfig from '../hooks/useModelConfig.js';
import { getAvailableModels, setActiveModel } from '../api/modelsApi.js';

vi.mock('../api/modelsApi.js', () => ({ getAvailableModels: vi.fn(), setActiveModel: vi.fn() }));

describe('useModelConfig', () => {
  it('saves nothing when the run type is already on the model pressed', async () => {
    getAvailableModels.mockResolvedValue({ available: ['HAIKU'], configs: { ASK: 'HAIKU' } });
    const { result } = renderHook(() => useModelConfig());
    await act(async () => {});

    await act(async () => {
      await result.current.handleModelSwitch('ASK', 'HAIKU');
    });

    expect(setActiveModel).not.toHaveBeenCalled();
    expect(result.current.success).toBeNull();
  });
});
