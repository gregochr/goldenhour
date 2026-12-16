import { describe, it, expect, vi } from 'vitest';
import {
  createSettingSaveQueue, keepSettingSaveLineOpen, saveSettingInTurn,
} from '../utils/settingSaveQueue.js';

/**
 * `utils/settingSaveQueue.js` — a per-reader setting's one line of saves.
 *
 * <p>The line exists because a setting's control stays enabled while a save is out, so choices can
 * overlap, and because the settings dialog's saves outlive the dialog: a line per opening let a
 * closed dialog's waiting choice go out after a reopened dialog's newer one (found by review, and
 * reproduced against the real components). Every rule here is what keeps "the newest choice is the
 * last one written" true.
 */

/** A save the test settles by hand. */
function heldSave() {
  const calls = [];
  const save = vi.fn((scale) => new Promise((resolve, reject) => {
    calls.push({ scale, resolve, reject });
  }));
  return { save, calls };
}

/**
 * Lets a settled save's continuations run — microtasks only, no timer (the suite uses none). The
 * line is a few `then`s deep per turn, so twenty turns of the microtask queue is ample.
 */
async function drain() {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

describe('settingSaveQueue', () => {
  it('starts a save at once, in the same task, when nothing is ahead of it', () => {
    const queue = createSettingSaveQueue();
    const { save } = heldSave();

    saveSettingInTurn(queue, 'temp', { save });

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('temp');
  });

  it('holds a later choice until the save ahead of it has landed', async () => {
    const queue = createSettingSaveQueue();
    const { save, calls } = heldSave();
    saveSettingInTurn(queue, 'temp', { save });
    saveSettingInTurn(queue, 'verdict', { save });
    await drain();

    expect(save, 'nothing goes out beside a save in flight').toHaveBeenCalledTimes(1);

    calls[0].resolve({ mode: 'king' });
    await drain();

    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith('verdict');
  });

  it('⚠️ skips a waiting choice a newer one has overtaken — the NEWEST is the last written', async () => {
    // temp is out; verdict then temp arrive behind it. The first queued (verdict) is not the answer:
    // the reader has since chosen temp again.
    const queue = createSettingSaveQueue();
    const { save, calls } = heldSave();
    const first = saveSettingInTurn(queue, 'temp', { save });
    const skipped = saveSettingInTurn(queue, 'verdict', { save });
    const newest = saveSettingInTurn(queue, 'temp', { save });

    calls[0].resolve({});
    await drain();
    calls[1].resolve({});

    expect(await first).toBe('saved');
    expect(await skipped).toBe('superseded');
    expect(await newest).toBe('saved');
    expect(save.mock.calls.map(([scale]) => scale)).toEqual(['temp', 'temp']);
  });

  it('keeps the line moving past a save that fails', async () => {
    const queue = createSettingSaveQueue();
    const { save, calls } = heldSave();
    const first = saveSettingInTurn(queue, 'temp', { save });
    const second = saveSettingInTurn(queue, 'verdict', { save });

    calls[0].reject(new Error('502'));
    await drain();
    calls[1].resolve({});

    expect(await first).toBe('failed');
    expect(await second).toBe('saved');
  });

  it('keeps the line moving past a reporter that throws', async () => {
    const queue = createSettingSaveQueue();
    const { save, calls } = heldSave();
    const first = saveSettingInTurn(queue, 'temp', {
      save, onSaved: () => { throw new Error('reporter bug'); },
    });
    const second = saveSettingInTurn(queue, 'verdict', { save });

    calls[0].resolve({});
    await expect(first).rejects.toThrow('reporter bug');
    await drain();
    calls[1].resolve({});

    expect(await second).toBe('saved');
  });

  it('reports each landed save with its response and its own scale, in the order chosen', async () => {
    const queue = createSettingSaveQueue();
    const { save, calls } = heldSave();
    const onSaved = vi.fn();
    saveSettingInTurn(queue, 'temp', { save, onSaved });
    saveSettingInTurn(queue, 'verdict', { save, onSaved });

    calls[0].resolve({ mode: 'king' });
    await drain();
    calls[1].resolve({});
    await drain();

    expect(onSaved.mock.calls).toEqual([[{ mode: 'king' }, 'temp'], [{}, 'verdict']]);
  });

  it('does not report a failed save, or a skipped one', async () => {
    const queue = createSettingSaveQueue();
    const { save, calls } = heldSave();
    const onSaved = vi.fn();
    saveSettingInTurn(queue, 'temp', { save, onSaved });
    saveSettingInTurn(queue, 'verdict', { save, onSaved });
    saveSettingInTurn(queue, 'temp', { save, onSaved });

    calls[0].reject(new Error('502'));
    await drain();
    calls[1].reject(new Error('502'));
    await drain();

    expect(onSaved).not.toHaveBeenCalled();
  });

  it('is idle again once everything has landed — the next choice goes out at once', async () => {
    // "Idle" is what lets a save start in the same task. A line that never became idle again would
    // hold every later choice a microtask back — and one that never reset would never send at all.
    const queue = createSettingSaveQueue();
    const { save, calls } = heldSave();
    saveSettingInTurn(queue, 'temp', { save });
    calls[0].resolve({});
    await drain();

    saveSettingInTurn(queue, 'verdict', { save });

    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith('verdict');
  });

  it('counts the saves that land — a failed or skipped turn counts for nothing', async () => {
    const queue = createSettingSaveQueue();
    const { save, calls } = heldSave();
    expect(queue.landed).toBe(0);
    saveSettingInTurn(queue, 'temp', { save });
    calls[0].resolve({});
    await drain();
    expect(queue.landed).toBe(1);

    saveSettingInTurn(queue, 'verdict', { save });
    saveSettingInTurn(queue, 'temp', { save }); // overtaken by the next before its turn: skipped
    saveSettingInTurn(queue, 'temp', { save });
    calls[1].resolve({});
    await drain();
    expect(queue.landed).toBe(2);

    calls[2].reject(new Error('502'));
    await drain();
    expect(queue.landed, 'the failed temp, like the skipped one, counts for nothing').toBe(2);
  });

  it('counts a landed save even when its reporter throws — the server holds it all the same', async () => {
    const queue = createSettingSaveQueue();
    const { save, calls } = heldSave();
    const run = saveSettingInTurn(queue, 'temp', { save, onSaved: () => { throw new Error('reporter bug'); } });

    calls[0].resolve({});
    await expect(run).rejects.toThrow('reporter bug');

    expect(queue.landed).toBe(1);
  });
});

describe('settingSaveQueue — the line ends with its owner', () => {
  // From review (Codex, on #859): `App` unmounts when the reader signs out, and a choice still
  // waiting in its line went out when its turn came — under whichever token was stored by then.

  it('⚠️ sends no waiting choice once the line has ended', async () => {
    const queue = createSettingSaveQueue();
    const end = keepSettingSaveLineOpen(queue);
    const { save, calls } = heldSave();
    const first = saveSettingInTurn(queue, 'temp', { save });
    const waiting = saveSettingInTurn(queue, 'verdict', { save });

    end(); // the owner unmounts: the reader signed out
    calls[0].resolve({});

    expect(await first).toBe('ended');
    expect(await waiting).toBe('ended');
    expect(save.mock.calls.map(([scale]) => scale), 'only the save already out').toEqual(['temp']);
  });

  it('reports nothing from a save already out when the line ended — the page it belonged to is gone', async () => {
    const queue = createSettingSaveQueue();
    const end = keepSettingSaveLineOpen(queue);
    const { save, calls } = heldSave();
    const onSaved = vi.fn();
    saveSettingInTurn(queue, 'temp', { save, onSaved });

    end();
    calls[0].resolve({ mode: 'king' });
    await drain();

    expect(onSaved).not.toHaveBeenCalled();
    expect(queue.landed, 'nor is it counted for a later read').toBe(0);
  });

  it('sends nothing chosen on an ended line, even when it is idle', async () => {
    const queue = createSettingSaveQueue();
    keepSettingSaveLineOpen(queue)();
    const { save } = heldSave();

    expect(await saveSettingInTurn(queue, 'temp', { save })).toBe('ended');
    expect(save).not.toHaveBeenCalled();
  });

  it('opens again when held open again — StrictMode re-runs an owner\'s effect on a page that stays', async () => {
    const queue = createSettingSaveQueue();
    keepSettingSaveLineOpen(queue)(); // the development re-run's cleanup …
    keepSettingSaveLineOpen(queue); // … and its setup, straight after
    const { save, calls } = heldSave();
    const onSaved = vi.fn();
    const run = saveSettingInTurn(queue, 'temp', { save, onSaved });

    calls[0].resolve({});

    expect(await run).toBe('saved');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });
});

describe('the line\'s own record of what landed', () => {
  it('counts the first choice that went out at once, while the second still waits', async () => {
    const queue = createSettingSaveQueue();
    const { save, calls } = heldSave();
    saveSettingInTurn(queue, 'auto', { save });
    saveSettingInTurn(queue, 'king', { save });
    calls[0].resolve({});
    await drain();
    expect(queue.landed).toBe(1);
  });
});
