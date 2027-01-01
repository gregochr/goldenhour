import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The store of the low-cloud blend save still on its way. A fresh module (and a fresh mock of the API) per test, so
 * nothing one test sends is left for the next.
 */
let store;
let setLowCloudBlend;

beforeEach(async () => {
  vi.resetModules();
  vi.doMock('../api/lowCloudBlendApi.js', () => ({ setLowCloudBlend: vi.fn() }));
  ({ setLowCloudBlend } = await import('../api/lowCloudBlendApi.js'));
  store = await import('../utils/lowCloudBlendSaves.js');
});

/** A save the test settles by hand. */
function deferred() {
  const handle = {};
  setLowCloudBlend.mockReturnValueOnce(new Promise((resolve, reject) => {
    handle.resolve = resolve;
    handle.reject = reject;
  }));
  return handle;
}

async function refuse(error) {
  setLowCloudBlend.mockRejectedValueOnce(error);
  const entry = store.sendLowCloudBlendSave('NEAR', 'RECORD');
  await expect(entry.save).rejects.toBeTruthy();
  return entry;
}

describe('the save on its way', () => {
  it('is held until it is answered, and hands the answer on', async () => {
    const handle = deferred();
    const entry = store.sendLowCloudBlendSave('NEAR', 'RECORD');
    expect(store.lowCloudBlendSaveOut()).toBe(entry);
    expect(setLowCloudBlend).toHaveBeenCalledWith('NEAR', 'RECORD');

    handle.resolve({ ok: true });
    await expect(entry.save).resolves.toEqual({ ok: true });
    expect(store.lowCloudBlendSaveOut()).toBeNull();
  });

  it.each([
    ['a timeout', { code: 'ECONNABORTED', request: {} }, 'No answer came back, so the change may have been made'],
    ['a gateway', { response: { status: 504 } }, 'No answer came back, so the change may have been made'],
    ['a 409', { response: { status: 409, data: { error: 'A run is sending.' } } }, 'A run is sending.'],
    ['a 409 with no sentence', { response: { status: 409, data: {} } }, 'The low-cloud setting could not be saved'],
    ['a 400', { response: { status: 400, data: { error: 'Unknown' } } }, 'The low-cloud setting could not be saved'],
  ])('says %s in its own words', async (_name, error, message) => {
    const entry = await refuse(error);

    expect(entry.failure).toBe(message);
    expect(store.lowCloudBlendSaveOut()).toBeNull();
  });
});

describe('a refusal nobody has said', () => {
  it('is handed over once', async () => {
    await refuse({ response: { status: 500 } });

    expect(store.takeLowCloudBlendFailure()).toBe('The low-cloud setting could not be saved');
    expect(store.takeLowCloudBlendFailure()).toBeNull();
  });

  it('is not handed over once a screen has said it', async () => {
    const entry = await refuse({ response: { status: 500 } });

    store.lowCloudBlendFailureSaid(entry);

    expect(store.takeLowCloudBlendFailure()).toBeNull();
  });

  it('stays when a screen says a different one', async () => {
    await refuse({ response: { status: 500 } });

    store.lowCloudBlendFailureSaid({});

    expect(store.takeLowCloudBlendFailure()).toBe('The low-cloud setting could not be saved');
  });

  it('is answered by a new try', async () => {
    await refuse({ response: { status: 500 } });
    deferred();

    store.sendLowCloudBlendSave('NEAR', 'RECORD');

    expect(store.takeLowCloudBlendFailure()).toBeNull();
  });
});

describe('forgetting at sign-out', () => {
  it.each([
    ['answered', (handle) => handle.resolve({ ok: true })],
    ['refused', (handle) => handle.reject({ response: { status: 500 } })],
  ])('drops a save still out, and nothing is said when it is later %s', async (_name, settle) => {
    const handle = deferred();
    const entry = store.sendLowCloudBlendSave('NEAR', 'RECORD');
    const heard = vi.fn();
    entry.save.then(heard, heard);

    store.forgetLowCloudBlendSaves();
    expect(store.lowCloudBlendSaveOut()).toBeNull();
    settle(handle);
    await new Promise((resolve) => { setTimeout(resolve, 0); });

    expect(heard).not.toHaveBeenCalled();
    expect(store.takeLowCloudBlendFailure()).toBeNull();
  });

  it('drops a refusal nobody had said', async () => {
    await refuse({ response: { status: 500 } });

    store.forgetLowCloudBlendSaves();

    expect(store.takeLowCloudBlendFailure()).toBeNull();
  });
});
