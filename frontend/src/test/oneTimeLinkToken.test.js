import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { takeLinkToken, takeNewLinkToken, resetLinkTokenForTests } from '../utils/oneTimeLinkToken.js';

/** Puts the browser on `url` without a navigation; the spy is installed after, so seeding is not counted. */
function openAt(url) {
  window.history.replaceState({ keep: 1 }, '', url);
  return vi.spyOn(window.history, 'replaceState');
}

const address = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

describe('takeLinkToken', () => {
  beforeEach(() => {
    resetLinkTokenForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetLinkTokenForTests();
    window.history.replaceState({}, '', '/');
  });

  it('returns the query token and removes it from the address, keeping the path', () => {
    const spy = openAt('/reset?token=abc');
    expect(takeLinkToken()).toBe('abc');
    expect(address()).toBe('/reset');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toEqual({ keep: 1 });
  });

  it('keeps every other query parameter and the fragment', () => {
    openAt('/verify?a=1&token=abc&b=2#manage/metrics');
    expect(takeLinkToken()).toBe('abc');
    expect(address()).toBe('/verify?a=1&b=2#manage/metrics');
  });

  it('leaves a URL with no token untouched and never calls replaceState', () => {
    const spy = openAt('/?x=1#manage/metrics');
    expect(takeLinkToken()).toBeNull();
    expect(address()).toBe('/?x=1#manage/metrics');
    expect(spy).not.toHaveBeenCalled();
  });

  it('returns the same token on a second call without touching history again', () => {
    const spy = openAt('/verify?token=abc');
    expect(takeLinkToken()).toBe('abc');
    expect(takeLinkToken()).toBe('abc');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('forgets the memo when reset, so a new page load reads afresh', () => {
    openAt('/verify?token=one');
    expect(takeLinkToken()).toBe('one');
    resetLinkTokenForTests();
    openAt('/verify?token=two');
    expect(takeLinkToken()).toBe('two');
  });

  it.each([
    ['reads and drops a fragment-only token, including the emptied #', '/reset#token=xyz', 'xyz', '/reset'],
    ['keeps the other fragment keys when stripping #token=', '/reset#token=xyz&a=b', 'xyz', '/reset#a=b'],
    ['prefers the fragment when both forms are present, and strips both',
      '/reset?token=fromquery#token=fromhash', 'fromhash', '/reset'],
    ['strips every token= pair but returns the first value (query)',
      '/verify?token=a&x=1&token=b', 'a', '/verify?x=1'],
    ['strips every token= pair but returns the first value (fragment)',
      '/verify#token=a&x=1&token=b', 'a', '/verify#x=1'],
    ['decodes + as a space, as URLSearchParams does', '/verify?token=a+b', 'a b', '/verify'],
    ['decodes %2B as a plus', '/verify?token=a%2Bb', 'a+b', '/verify'],
    ['keeps the raw text of a malformed escape and still strips it', '/verify?token=%E0%A4%A', '%E0%A4%A', '/verify'],
    ['keeps = inside the value', '/verify?token=ab==', 'ab==', '/verify'],
    ['treats an empty token= as no token, and still strips the pair', '/verify?token=&x=1', null, '/verify?x=1'],
    // Pinned as-is: the fragment is not a key=value list here, so it is left alone (as before).
    ['does not read a token that sits inside a #manage/ route fragment',
      '/#manage/metrics?token=x', null, '/#manage/metrics?token=x'],
  ])('%s', (_title, url, token, left) => {
    openAt(url);
    expect(takeLinkToken()).toBe(token);
    expect(address()).toBe(left);
  });
});

describe('takeNewLinkToken', () => {
  beforeEach(() => {
    resetLinkTokenForTests();
  });

  afterEach(() => {
    resetLinkTokenForTests();
    window.history.replaceState({}, '', '/');
  });

  it('leaves the remembered token alone when the address now carries none', () => {
    window.history.replaceState({}, '', '/reset?token=first');
    expect(takeLinkToken()).toBe('first');
    window.history.replaceState({}, '', '/reset#manage/metrics');

    expect(takeNewLinkToken()).toBeNull();
    expect(takeLinkToken()).toBe('first');
  });
});
