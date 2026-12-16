import { describe, it, expect, vi } from 'vitest';
import {
  createSettingSaveQueue, keepSettingSaveLineOpen, saveSettingInTurn,
} from '../utils/settingSaveQueue.js';

describe('saveSettingInTurn', () => {
  it('saves one choice, reports it and records it on the line', async () => {
    const queue = createSettingSaveQueue();
    const onSaved = vi.fn();
    const save = vi.fn().mockResolvedValue({ ok: 1 });
    await expect(saveSettingInTurn(queue, 'viridis', { save, onSaved })).resolves.toBe('saved');
    expect(save).toHaveBeenCalledWith('viridis');
    expect(onSaved).toHaveBeenCalledWith({ ok: 1 }, 'viridis');
    expect(queue).toMatchObject({ landed: 1, saved: 'viridis', pending: null, outstanding: 0 });
  });

  it('sends only the newest of several queued choices and supersedes the rest', async () => {
    const queue = createSettingSaveQueue();
    let release;
    const save = vi.fn((scale) => (scale === 'a'
      ? new Promise((resolve) => { release = () => resolve({}); })
      : Promise.resolve({})));
    const first = saveSettingInTurn(queue, 'a', { save });
    const second = saveSettingInTurn(queue, 'b', { save });
    const third = saveSettingInTurn(queue, 'c', { save });
    expect(queue.pending).toBe('c');
    release();
    await expect(first).resolves.toBe('saved');
    await expect(second).resolves.toBe('superseded');
    await expect(third).resolves.toBe('saved');
    expect(save.mock.calls.map((c) => c[0])).toEqual(['a', 'c']);
    expect(queue.saved).toBe('c');
    expect(queue.pending).toBeNull();
  });

  it('says failed when the save rejects, and does not report or count it', async () => {
    const queue = createSettingSaveQueue();
    const onSaved = vi.fn();
    await expect(saveSettingInTurn(queue, 'a', { save: vi.fn().mockRejectedValue(new Error('x')), onSaved }))
      .resolves.toBe('failed');
    expect(onSaved).not.toHaveBeenCalled();
    expect(queue.landed).toBe(0);
  });

  it('sends nothing once the line has ended', async () => {
    const queue = createSettingSaveQueue();
    const end = keepSettingSaveLineOpen(queue);
    end();
    const save = vi.fn();
    await expect(saveSettingInTurn(queue, 'a', { save })).resolves.toBe('ended');
    expect(save).not.toHaveBeenCalled();
  });

  it('reports nothing when the line ends while the save is out', async () => {
    const queue = createSettingSaveQueue();
    keepSettingSaveLineOpen(queue);
    let finish;
    const save = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    const onSaved = vi.fn();
    const run = saveSettingInTurn(queue, 'a', { save, onSaved });
    queue.ended = true;
    finish({});
    await expect(run).resolves.toBe('ended');
    expect(onSaved).not.toHaveBeenCalled();
    expect(queue.landed).toBe(0);
  });
});

describe('keepSettingSaveLineOpen', () => {
  it('reopens an ended line and returns the function that ends it', () => {
    const queue = createSettingSaveQueue();
    queue.ended = true;
    const end = keepSettingSaveLineOpen(queue);
    expect(queue.ended).toBe(false);
    end();
    expect(queue.ended).toBe(true);
  });
});
