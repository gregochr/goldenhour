import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { deferred } from './askFixtures.js';
import useModelConfig from '../hooks/useModelConfig.js';
import { forgetModelSaves } from '../utils/modelSaves.js';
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

  beforeEach(() => {
    vi.resetAllMocks();
    forgetModelSaves();
  });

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
    await act(async () => { await second.result.current.handleModelSwitch('ASK_READY', 'SONNET'); });
    await act(async () => reread.resolve(served('OPUS')));
    expect(second.result.current.configs.ASK).toBe('SONNET');
    expect(getAvailableModels).toHaveBeenCalledTimes(4);
  });

  it('shows what the save answered, and says nothing, when the second read fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const save = await leftWithASaveOut();
    const second = await open();
    getAvailableModels.mockRejectedValue(new Error('down'));
    await act(async () => save.resolve({ active: 'OPUS' }));
    expect(second.result.current.configs.ASK).toBe('OPUS');
    expect(second.result.current.error).toBeNull();
  });

  it('holds the run type a save is still out for, and lets it go once that answers', async () => {
    const save = await leftWithASaveOut();
    const second = await open();
    expect(second.result.current.held).toEqual(['ASK']);
    await act(async () => { await second.result.current.handleModelSwitch('ASK', 'SONNET'); });
    expect(setActiveModel).toHaveBeenCalledTimes(1);
    await act(async () => save.resolve({ active: 'OPUS' }));
    expect(second.result.current.held).toEqual([]);
  });

  it('says on the returning screen that the save left out failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const save = await leftWithASaveOut();
    const second = await open();
    await act(async () => save.reject(new Error('no')));
    expect(second.result.current.error).toBe('Failed to switch model for Ask');
    expect(second.result.current.held).toEqual([]);
  });

  it('reads nothing for a screen that has been left', async () => {
    const save = await leftWithASaveOut();
    const second = await open();
    second.unmount();
    await act(async () => save.resolve({ active: 'OPUS' }));
    expect(getAvailableModels).toHaveBeenCalledTimes(2);
  });

  it('waits for a switch sent while it was still waiting, and reads once both have answered', async () => {
    const first = await leftWithASaveOut();
    const second = await open();
    const next = deferred();
    setActiveModel.mockReturnValueOnce(next.promise);
    act(() => { void second.result.current.handleModelSwitch('ASK_READY', 'SONNET'); });
    getAvailableModels.mockResolvedValue({ configs: { ASK: 'OPUS', ASK_READY: 'HAIKU' } });
    await act(async () => first.resolve({ active: 'OPUS' }));
    getAvailableModels.mockResolvedValue({ configs: { ASK: 'OPUS', ASK_READY: 'SONNET' } });
    await act(async () => next.resolve({ active: 'SONNET' }));
    expect(second.result.current.configs).toEqual({ ASK: 'OPUS', ASK_READY: 'SONNET' });
  });

  it('lets a run type go when a save answers between the first draw and the effect', async () => {
    const save = await leftWithASaveOut();
    let drawn = false;
    // Settled from inside the first draw, so it has answered before the effect asks what is out.
    const view = renderHook(() => {
      const config = useModelConfig();
      if (!drawn) {
        drawn = true;
        expect(config.held).toEqual(['ASK']);
        save.resolve({ active: 'OPUS' });
        forgetModelSaves();
      }
      return config;
    });
    await act(async () => {});
    expect(view.result.current.held).toEqual([]);
  });

  it('lets each run type go when its own save answers, whatever another is doing', async () => {
    const save = await leftWithASaveOut();
    const second = await open();
    const other = deferred();
    setActiveModel.mockReturnValueOnce(other.promise);
    act(() => { void second.result.current.handleModelSwitch('ASK_READY', 'SONNET'); });
    second.unmount();
    const third = await open();
    expect(third.result.current.held).toEqual(['ASK', 'ASK_READY']);
    await act(async () => save.resolve({ active: 'OPUS' }));
    expect(third.result.current.held).toEqual(['ASK_READY']);
    expect(third.result.current.configs.ASK).toBe('OPUS');
    await act(async () => other.resolve({ active: 'SONNET' }));
  });

  it('lets a run type go while the list is still being read again', async () => {
    const save = await leftWithASaveOut();
    const second = await open();
    getAvailableModels.mockReturnValue(new Promise(() => {}));
    await act(async () => save.resolve({ active: 'OPUS' }));
    expect(second.result.current.held).toEqual([]);
  });

  it.each([
    ['timed out', { code: 'ECONNABORTED' }, 'No answer came back, so the switch for Ask may have been made'],
    ['met a gateway error', { response: { status: 502 } }, 'No answer came back, so the switch for Ask may have been made'],
    ['was refused', new Error('no'), 'Failed to switch model for Ask'],
  ])('says, once, on the next visit that a save left out %s', async (_label, failure, said) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const save = await leftWithASaveOut();
    await act(async () => save.reject(failure));
    const back = await open();
    expect(back.result.current.error).toBe(said);
    back.unmount();
    expect((await open()).result.current.error).toBeNull();
  });

  it('does not say again a failure the screen that sent it said', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getAvailableModels.mockResolvedValue(served('HAIKU'));
    setActiveModel.mockRejectedValue(new Error('no'));
    const first = await open();
    await act(async () => { await first.result.current.handleModelSwitch('ASK', 'OPUS'); });
    first.unmount();
    expect((await open()).result.current.error).toBeNull();
  });

  it('forgets the saves and their failures at sign-out', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const save = await leftWithASaveOut();
    forgetModelSaves();
    const next = await open();
    expect(next.result.current.held).toEqual([]);
    await act(async () => save.reject(new Error('no')));
    expect(next.result.current.error).toBeNull();
    next.unmount();
    expect((await open()).result.current.error).toBeNull();
  });

  it('takes down the message of a failed load once the second read works, and no other', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const save = await leftWithASaveOut();
    getAvailableModels.mockRejectedValueOnce(new Error('down'));
    const second = await open();
    expect(second.result.current.error).toBe('Failed to load available models');
    await act(async () => save.resolve({ active: 'OPUS' }));
    expect(second.result.current.error).toBeNull();
  });

  describe('after a save that failed', () => {
    const lost = { request: {} };
    const press = async (result) => {
      const save = deferred();
      setActiveModel.mockReturnValueOnce(save.promise);
      act(() => { void result.current.handleModelSwitch('ASK', 'OPUS'); });
      return save;
    };

    it.each([
      ['had been made', 'OPUS'],
      ['had not been made', 'HAIKU'],
    ])('shows what the server holds when the switch %s', async (_label, held) => {
      getAvailableModels.mockResolvedValue(served('HAIKU'));
      const { result } = await open();
      const save = await press(result);
      getAvailableModels.mockResolvedValue(served(held));
      await act(async () => save.reject(lost));
      expect(getAvailableModels).toHaveBeenCalledTimes(2);
      expect(result.current.configs.ASK).toBe(held);
      expect(result.current.error).toBe('No answer came back, so the switch for Ask may have been made');
    });

    it('does not take a read that a newer save overtook', async () => {
      getAvailableModels.mockResolvedValue(served('HAIKU'));
      const { result } = await open();
      const save = await press(result);
      const read = deferred();
      getAvailableModels.mockReturnValueOnce(read.promise);
      await act(async () => save.reject(lost));
      setActiveModel.mockResolvedValue({ active: 'SONNET' });
      await act(async () => { await result.current.handleModelSwitch('ASK', 'SONNET'); });
      await act(async () => read.resolve(served('OPUS')));
      expect(result.current.configs.ASK).toBe('SONNET');
    });

    it('keeps what is shown, and its words, when the read fails too', async () => {
      getAvailableModels.mockResolvedValue(served('HAIKU'));
      const { result } = await open();
      const save = await press(result);
      getAvailableModels.mockRejectedValue(lost);
      await act(async () => save.reject(lost));
      expect(result.current.configs.ASK).toBe('HAIKU');
      expect(result.current.error).toBe('No answer came back, so the switch for Ask may have been made');
    });

    it('names a run type the screen has no tab for by its key', async () => {
      getAvailableModels.mockResolvedValue(served('HAIKU'));
      const { result } = await open();
      setActiveModel.mockRejectedValue(new Error('no'));
      await act(async () => { await result.current.handleModelSwitch('SOMETHING_NEW', 'OPUS'); });
      expect(result.current.error).toBe('Failed to switch model for SOMETHING_NEW');
    });

    it('names the run type as the screen does', async () => {
      getAvailableModels.mockResolvedValue(served('HAIKU'));
      const { result } = await open();
      setActiveModel.mockRejectedValue(lost);
      await act(async () => { await result.current.handleModelSwitch('BATCH_NEAR_TERM', 'OPUS'); });
      expect(result.current.error).toBe('No answer came back, so the switch for Batch Near-Term may have been made');
    });
  });
});
