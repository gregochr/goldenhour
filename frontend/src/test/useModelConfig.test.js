import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { deferred } from './askFixtures.js';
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

  const served = (model) => ({ available: ['HAIKU', 'OPUS', 'SONNET'], configs: { ASK: model, ASK_READY: model } });
  const open = async () => {
    const view = renderHook(() => useModelConfig());
    await act(async () => {});
    return view;
  };

  /** A screen that pressed a switch and was left before the save landed. */
  async function leftWithASaveOut() {
    const save = deferred();
    setActiveModel.mockReturnValueOnce(save.promise);
    getAvailableModels.mockResolvedValue(served('HAIKU'));
    const first = await open();
    act(() => { void first.result.current.handleModelSwitch('ASK', 'OPUS'); });
    first.unmount();
    return save;
  }

  beforeEach(() => vi.resetAllMocks());

  it('sends one request for two switches pressed in the same instant', async () => {
    const save = deferred();
    setActiveModel.mockReturnValue(save.promise);
    getAvailableModels.mockResolvedValue(served('HAIKU'));
    const { result } = await open();
    act(() => {
      void result.current.handleModelSwitch('ASK', 'OPUS');
      void result.current.handleModelSwitch('ASK', 'SONNET');
    });
    expect(setActiveModel).toHaveBeenCalledTimes(1);
    await act(async () => save.resolve({ active: 'OPUS' }));
    setActiveModel.mockResolvedValue({ active: 'SONNET' });
    await act(async () => { await result.current.handleModelSwitch('ASK', 'SONNET'); });
    expect(result.current.configs.ASK).toBe('SONNET');
  });

  it.each([
    ['saved', (save) => save.resolve({ active: 'OPUS' }), 'OPUS'],
    ['refused', (save) => save.reject(new Error('no')), 'HAIKU'],
  ])('reads the list again once a save left out is %s', async (_label, settle, holds) => {
    const save = await leftWithASaveOut();
    const second = await open();
    expect(second.result.current.configs.ASK).toBe('HAIKU');
    expect(second.result.current.loading).toBe(false);
    getAvailableModels.mockResolvedValue(served(holds));
    await act(async () => settle(save));
    expect(getAvailableModels).toHaveBeenCalledTimes(3);
    expect(second.result.current.configs.ASK).toBe(holds);
  });

  it('reads again rather than adopt a list that a newer switch overtook', async () => {
    const save = await leftWithASaveOut();
    const second = await open();
    const reread = deferred();
    getAvailableModels.mockReturnValueOnce(reread.promise).mockResolvedValue(served('SONNET'));
    await act(async () => save.resolve({ active: 'OPUS' }));
    setActiveModel.mockResolvedValue({ active: 'SONNET' });
    await act(async () => { await second.result.current.handleModelSwitch('ASK', 'SONNET'); });
    await act(async () => reread.resolve(served('OPUS')));
    expect(second.result.current.configs.ASK).toBe('SONNET');
    expect(getAvailableModels).toHaveBeenCalledTimes(4);
  });

  it('keeps what it showed, and says nothing, when the second read fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const save = await leftWithASaveOut();
    const second = await open();
    getAvailableModels.mockRejectedValue(new Error('down'));
    await act(async () => save.resolve({ active: 'OPUS' }));
    expect(second.result.current.configs.ASK).toBe('HAIKU');
    expect(second.result.current.error).toBeNull();
  });
});
