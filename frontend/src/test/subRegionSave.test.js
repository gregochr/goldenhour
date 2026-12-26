import { describe, it, expect, vi, beforeEach } from 'vitest';
import { saveSubRegions } from '../api/subRegionApi.js';
import { forgetPendingSave, pendingSave, persistSubRegions } from '../utils/subRegionSave.js';

vi.mock('../api/subRegionApi.js', () => ({ saveSubRegions: vi.fn() }));

/** A request the test answers by hand. */
function answerLater() {
  let answer;
  saveSubRegions.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
  return (value) => answer(value);
}

beforeEach(() => {
  vi.clearAllMocks();
  forgetPendingSave();
});

describe('pendingSave', () => {
  it('stays with the later save when an earlier one answers first', async () => {
    const first = answerLater();
    const second = answerLater();
    void persistSubRegions([1]);
    void persistSubRegions([2]);
    const later = pendingSave();

    first({});
    await Promise.resolve();
    await Promise.resolve();

    expect(pendingSave()).toBe(later);
    second({});
    await later;
    expect(pendingSave()).toBeNull();
  });

  it('is not another reader’s', () => {
    localStorage.setItem('goldenhour_username', 'bob');
    answerLater();
    void persistSubRegions([1]);

    localStorage.setItem('goldenhour_username', 'carol');

    expect(pendingSave()).toBeNull();
  });

  it('is over once a save fails', async () => {
    saveSubRegions.mockRejectedValueOnce(new Error('offline'));
    const request = persistSubRegions([1]);
    const done = pendingSave();

    await expect(request).rejects.toThrow('offline');
    await done;

    expect(pendingSave()).toBeNull();
  });
});
