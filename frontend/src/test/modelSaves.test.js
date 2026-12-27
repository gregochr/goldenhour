import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The store of model switches still on their way. A fresh module (and a fresh mock of the API) per test,
 * so nothing one test sends is left for the next.
 */
let store;
let setActiveModel;

beforeEach(async () => {
  vi.resetModules();
  vi.doMock('../api/modelsApi.js', () => ({ setActiveModel: vi.fn() }));
  ({ setActiveModel } = await import('../api/modelsApi.js'));
  store = await import('../utils/modelSaves.js');
});

/** A save the test settles by hand. */
function deferred() {
  const handle = {};
  setActiveModel.mockReturnValueOnce(new Promise((resolve, reject) => {
    handle.resolve = resolve;
    handle.reject = reject;
  }));
  return handle;
}

/** Sends a switch that the server refuses, and waits until the refusal has landed. */
async function refuse(runType) {
  setActiveModel.mockRejectedValueOnce({ response: { status: 400 } });
  const entry = store.sendModelSave(runType, 'OPUS');
  await expect(entry.save).rejects.toBeTruthy();
  return entry;
}

describe('saves on their way', () => {
  it('lists a save until it is answered, and hands the answer on', async () => {
    const handle = deferred();
    const entry = store.sendModelSave('ASK', 'OPUS');
    expect(store.modelSavesOut()).toEqual([entry]);

    handle.resolve({ ok: true });
    await expect(entry.save).resolves.toEqual({ ok: true });
    expect(store.modelSavesOut()).toEqual([]);
  });

  it('counts each save sent', () => {
    deferred();
    deferred();
    expect(store.modelSavesSent()).toBe(0);
    store.sendModelSave('ASK', 'OPUS');
    store.sendModelSave('ASK', 'HAIKU');
    expect(store.modelSavesSent()).toBe(2);
  });
});

describe('refusals nobody has said', () => {
  it('are handed over once', async () => {
    await refuse('ASK');
    expect(store.takeModelFailures()).toEqual([expect.stringContaining('Failed to switch model')]);
    expect(store.takeModelFailures()).toEqual([]);
  });

  it('are answered by a new try of the same run type, not of another', async () => {
    const first = await refuse('ASK');
    const other = await refuse('BRIEFING');
    deferred();
    store.sendModelSave('ASK', 'HAIKU');

    expect(store.takeModelFailures()).toEqual([other.failure]);
    expect(first.failure).not.toBe(other.failure);
  });

  it('drop only the one a screen has said', async () => {
    const said = await refuse('ASK');
    const unsaid = await refuse('BRIEFING');
    store.modelFailureSaid(said);
    expect(store.takeModelFailures()).toEqual([unsaid.failure]);
  });
});

describe('after sign-out forgets the store', () => {
  it.each([
    ['answered', (handle) => handle.resolve({ ok: true })],
    ['refused', (handle) => handle.reject({ response: { status: 400 } })],
  ])('says nothing of a save %s later', async (_how, settle) => {
    const handle = deferred();
    const heard = vi.fn();
    void store.sendModelSave('ASK', 'OPUS').save.then(heard, heard);

    store.forgetModelSaves();
    settle(handle);
    await new Promise((resolve) => { setTimeout(resolve, 0); });

    expect(heard).not.toHaveBeenCalled();
    expect(store.modelSavesOut()).toEqual([]);
    expect(store.takeModelFailures()).toEqual([]);
  });
});
