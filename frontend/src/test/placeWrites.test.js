import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * The writes of Operations' Locations and Regions that are out, and the notices left when no form could show them.
 * What breaks if these fail: a failed save is never said, a late answer of an older save hides a newer one, a
 * dismissed notice comes back, or the next account is told about the last one's writes. The module holds its state
 * itself, so it is imported afresh for every test.
 */

let store;
let listener;

beforeEach(async () => {
  vi.resetModules();
  store = await import('../utils/placeWrites.js');
  listener = vi.fn();
  store.subscribePlaceNotices(listener);
});

const keys = () => store.placeNotices().map((notice) => notice.key);

/** Raises a notice for each key, in order, and forgets the calls they made to the listener. */
function raise(...names) {
  const send = store.placeNoticeSender();
  names.forEach((key) => send(key, key, `${key} failed`));
  listener.mockClear();
}

const never = () => new Promise(() => {});

describe('notices', () => {
  it('starts with none, and no mark', () => {
    expect(store.placeNotices()).toEqual([]);
    expect(store.placeNoticeMark()).toBe(0);
  });

  it('says each one, numbered in the order raised, and tells the listeners', () => {
    const send = store.placeNoticeSender();

    send('location:1', 'Bamburgh', 'not saved');
    send('location:2', 'Craster', 'no answer');

    expect(store.placeNotices()).toEqual([
      { key: 'location:1', about: 'Bamburgh', message: 'not saved', at: 1 },
      { key: 'location:2', about: 'Craster', message: 'no answer', at: 2 },
    ]);
    expect(store.placeNoticeMark()).toBe(2);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('replaces the notice of the same key and keeps the others', () => {
    const send = store.placeNoticeSender();
    send('location:1', 'Bamburgh', 'first');
    send('location:2', 'Craster', 'other');

    send('location:1', 'Bamburgh', 'second');

    expect(store.placeNotices().map((notice) => notice.message)).toEqual(['other', 'second']);
  });

  it('stops telling a listener that has unsubscribed', () => {
    const second = vi.fn();
    const off = store.subscribePlaceNotices(second);
    off();

    store.placeNoticeSender()('location:1', 'Bamburgh', 'not saved');

    expect(second).not.toHaveBeenCalled();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('dismisses only the notice asked for', () => {
    raise('location:1', 'location:2');

    store.clearPlaceNotice('location:1');

    expect(keys()).toEqual(['location:2']);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('leaves the list alone when there is no notice to dismiss', () => {
    raise('location:1');
    const before = store.placeNotices();

    store.clearPlaceNotice('location:9');

    expect(store.placeNotices()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it('clears by prefix only what was up when the read started', () => {
    raise('stale:location:1', 'location:2');
    const mark = store.placeNoticeMark();
    store.placeNoticeSender()('stale:location:3', 'Wall', 'stale');

    store.clearPlaceNoticesFor('stale:', mark);

    expect(keys()).toEqual(['location:2', 'stale:location:3']);
  });

  it('leaves the list alone when a read answers nothing', () => {
    raise('location:1');
    const before = store.placeNotices();

    store.clearPlaceNoticesFor('stale:', store.placeNoticeMark());

    expect(store.placeNotices()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it('says nothing of a write sent before the store was forgotten', () => {
    const late = store.placeNoticeSender();
    raise('location:2');

    store.forgetPlaceWrites();
    late('location:1', 'Bamburgh', 'not saved');

    expect(store.placeNotices()).toEqual([]);
  });
});

describe('saves that are out', () => {
  const sent = { name: 'Bamburgh', values: { name: 'Bamburgh' }, mode: 'edit' };

  it('holds what was sent, found by key and by prefix', () => {
    const done = never();

    const entry = store.trackPlaceSave('location:1', sent, done);
    store.trackPlaceSave('region:1', sent, never());

    expect(entry).toEqual({ ...sent, key: 'location:1', done, viewer: null });
    expect(store.placeSaveOut('location:1')).toBe(entry);
    expect(store.placeSavesOut('location')).toEqual([entry]);
  });

  it('drops a save once it answers', async () => {
    const done = Promise.resolve();
    store.trackPlaceSave('location:1', sent, done);

    await done;

    expect(store.placeSaveOut('location:1')).toBeUndefined();
  });

  it('keeps a newer save of the same place when the older one answers', async () => {
    const older = Promise.resolve();
    store.trackPlaceSave('location:1', sent, older);
    const newer = store.trackPlaceSave('location:1', sent, never());

    await older;

    expect(store.placeSaveOut('location:1')).toBe(newer);
  });

  it('answers the last notices about a place with its next save', () => {
    raise('location:1', 'stale:location:1', 'location:2');

    store.trackPlaceSave('location:1', sent, never());

    expect(keys()).toEqual(['location:2']);
  });

  it('keeps a failed add said until an add succeeds', () => {
    raise('location-add:Wall');

    store.trackPlaceSave('location-add:Wall', sent, never());

    expect(keys()).toEqual(['location-add:Wall']);
  });

  it('forgets saves and notices at sign-out', () => {
    store.trackPlaceSave('location:1', sent, never());
    raise('location:2');

    store.forgetPlaceWrites();

    expect(store.placeSavesOut('location')).toEqual([]);
    expect(store.placeNotices()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
