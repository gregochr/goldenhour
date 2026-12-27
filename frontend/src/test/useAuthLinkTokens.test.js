import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAuthLinkTokens } from '../hooks/useAuthLinkTokens.js';
import { resetLinkTokenForTests, takeLinkToken } from '../utils/oneTimeLinkToken.js';
import { resetInviteTokenForTests, takeInviteToken } from '../utils/inviteLinkToken.js';

// Passthrough spies: the real readers still run, so the address and the memo behave as in the app, and the
// tests can count how often the hook reads.
vi.mock('../utils/oneTimeLinkToken.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, takeLinkToken: vi.fn(real.takeLinkToken) };
});
vi.mock('../utils/inviteLinkToken.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, takeInviteToken: vi.fn(real.takeInviteToken) };
});

/** Puts the browser on `url` without a navigation, as an opened email link would. */
function openAt(url) {
  window.history.replaceState({}, '', url);
}

const address = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

/** Mounts the hook with the given session token and lets the test change it through `rerender`. */
function mount(token = null, onNewLink = undefined) {
  return renderHook(({ session }) => useAuthLinkTokens(session, onNewLink), { initialProps: { session: token } });
}

describe('useAuthLinkTokens', () => {
  beforeEach(() => {
    takeLinkToken.mockClear();
    takeInviteToken.mockClear();
    resetLinkTokenForTests();
    resetInviteTokenForTests();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetLinkTokenForTests();
    resetInviteTokenForTests();
    window.history.replaceState({}, '', '/');
  });

  describe('reading the link', () => {
    it('on /reset the token is the reset token, and the verify token stays null', () => {
      openAt('/reset?token=abc');
      const { result } = mount();
      expect(result.current.resetToken).toBe('abc');
      expect(result.current.verifyToken).toBeNull();
      expect(result.current.inviteToken).toBeNull();
    });

    it('on /reset the fragment form is read too', () => {
      openAt('/reset#token=frag');
      const { result } = mount();
      expect(result.current.resetToken).toBe('frag');
      expect(result.current.verifyToken).toBeNull();
    });

    it('on /verify the token is the verify token, and the reset token stays null', () => {
      openAt('/verify?token=vtok');
      const { result } = mount();
      expect(result.current.verifyToken).toBe('vtok');
      expect(result.current.resetToken).toBeNull();
    });

    it('on the legacy / path the token is the verify token', () => {
      openAt('/?token=legacy');
      const { result } = mount();
      expect(result.current.verifyToken).toBe('legacy');
      expect(result.current.resetToken).toBeNull();
    });

    it('with no token on the address all three are null', () => {
      const { result } = mount();
      expect(result.current.resetToken).toBeNull();
      expect(result.current.verifyToken).toBeNull();
      expect(result.current.inviteToken).toBeNull();
    });

    it('an invitation fragment is the invite token and leaves the address without it', () => {
      openAt('/register#invite=inv123');
      const { result } = mount();
      expect(result.current.inviteToken).toBe('inv123');
      expect(result.current.resetToken).toBeNull();
      expect(result.current.verifyToken).toBeNull();
      expect(address()).toBe('/register');
    });

    it.each([
      ['/reset?token=abc', 'the reset initialiser only'],
      ['/verify?token=vtok', 'the verify initialiser only'],
    ])('at %s reads the link token once (%s) and the invite once, across re-renders', (url) => {
      openAt(url);
      const { rerender } = mount();
      rerender({ session: null });
      rerender({ session: null });
      rerender({ session: 'access' });
      expect(takeLinkToken).toHaveBeenCalledTimes(1);
      expect(takeInviteToken).toHaveBeenCalledTimes(1);
    });
  });

  describe('the setters', () => {
    it('setResetToken(null) clears the reset token and nothing else', () => {
      openAt('/reset?token=abc');
      const { result } = mount();
      act(() => { result.current.setResetToken(null); });
      expect(result.current.resetToken).toBeNull();
      expect(result.current.verifyToken).toBeNull();
      expect(result.current.inviteToken).toBeNull();
    });

    it('setVerifyToken(null) clears the verify token', () => {
      openAt('/verify?token=vtok');
      const { result } = mount();
      act(() => { result.current.setVerifyToken(null); });
      expect(result.current.verifyToken).toBeNull();
      expect(result.current.resetToken).toBeNull();
      expect(result.current.inviteToken).toBeNull();
    });

    it('setInviteToken(null) clears the invite token', () => {
      openAt('/register#invite=inv123');
      const { result } = mount();
      act(() => { result.current.setInviteToken(null); });
      expect(result.current.inviteToken).toBeNull();
    });
  });

  describe('the clearing effects', () => {
    it('keep the verify token while signed out, and clear it, with the address, once a token appears', () => {
      openAt('/verify?token=vtok');
      const replace = vi.spyOn(window.history, 'replaceState');
      const { result, rerender } = mount(null);
      replace.mockClear();
      rerender({ session: null });
      expect(result.current.verifyToken).toBe('vtok');
      expect(replace).not.toHaveBeenCalled();

      rerender({ session: 'access' });

      expect(result.current.verifyToken).toBeNull();
      expect(replace).toHaveBeenCalledTimes(1);
      expect(replace).toHaveBeenCalledWith({}, '', '/');
      expect(address()).toBe('/');
    });

    it('clear the verify token on mount when a session already exists', () => {
      openAt('/verify?token=vtok');
      const { result } = mount('access');
      expect(result.current.verifyToken).toBeNull();
      expect(address()).toBe('/');
    });

    it('do not touch the address when there is no verify token to clear', () => {
      openAt('/somewhere?x=1');
      const replace = vi.spyOn(window.history, 'replaceState');
      mount('access');
      expect(replace).not.toHaveBeenCalled();
      expect(address()).toBe('/somewhere?x=1');
    });

    it('keep the invite token while signed out, and clear it once a token appears, leaving the address alone', () => {
      openAt('/register#invite=inv123');
      const { result, rerender } = mount(null);
      rerender({ session: null });
      expect(result.current.inviteToken).toBe('inv123');
      const replace = vi.spyOn(window.history, 'replaceState');

      rerender({ session: 'access' });

      expect(result.current.inviteToken).toBeNull();
      expect(replace).not.toHaveBeenCalled();
      expect(address()).toBe('/register');
    });

    it('clear a verify token set after sign-in (the effect depends on the token itself)', () => {
      openAt('/');
      const { result } = mount('access');
      act(() => { result.current.setVerifyToken('late'); });
      expect(result.current.verifyToken).toBeNull();
    });

    it('clear an invite token set after sign-in (the effect depends on the token itself)', () => {
      openAt('/');
      const { result } = mount('access');
      act(() => { result.current.setInviteToken('late'); });
      expect(result.current.inviteToken).toBeNull();
    });

    it('clear the invite token on mount when a session already exists', () => {
      openAt('/register#invite=inv123');
      const { result } = mount('access');
      expect(result.current.inviteToken).toBeNull();
    });

    it('a session clears verify and invite but keeps a held reset token', () => {
      openAt('/reset?token=abc#invite=inv123');
      const { result, rerender } = mount(null);
      act(() => { result.current.setVerifyToken('vtok'); });
      expect(result.current.resetToken).toBe('abc');
      expect(result.current.verifyToken).toBe('vtok');
      expect(result.current.inviteToken).toBe('inv123');
      rerender({ session: 'access' });
      expect(result.current.resetToken).toBe('abc');
      expect(result.current.verifyToken).toBeNull();
      expect(result.current.inviteToken).toBeNull();
    });

    it('never clear the reset token, whatever the session', () => {
      openAt('/reset?token=abc');
      const { result, rerender } = mount(null);
      rerender({ session: 'access' });
      expect(result.current.resetToken).toBe('abc');
      expect(address()).toBe('/reset');
    });

    it('clear the verify token and the invite token in one pass when both are held', () => {
      openAt('/verify?token=vtok#invite=inv123');
      const { result, rerender } = mount(null);
      expect(result.current.verifyToken).toBe('vtok');
      expect(result.current.inviteToken).toBe('inv123');
      rerender({ session: 'access' });
      expect(result.current.verifyToken).toBeNull();
      expect(result.current.inviteToken).toBeNull();
    });
  });

  describe('a new link pasted into the same tab', () => {
    /** What the browser does when only the fragment changes: no load, just the event. */
    function paste(url) {
      act(() => {
        window.history.pushState({ kept: true }, '', url);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
    }

    it('on /verify, takes the new token and cleans the address as the first load does', () => {
      openAt('/verify#token=old');
      const { result } = mount();

      paste('/verify#token=new');

      expect(result.current.verifyToken).toBe('new');
      expect(address()).toBe('/verify');
      expect(window.history.state).toEqual({ kept: true });
      expect(takeLinkToken()).toBe('new');
    });

    it('keeps the token it had when the fragment carries none', () => {
      openAt('/verify#token=old');
      const { result } = mount();

      paste('/verify#section');

      expect(result.current.verifyToken).toBe('old');
      expect(address()).toBe('/verify#section');
    });

    it('for a signed-in reader, cleans the address and verifies nothing', () => {
      openAt('/verify');
      const { result } = mount('session');

      paste('/verify#token=new');

      expect(result.current.verifyToken).toBeNull();
      expect(address()).toBe('/verify');
    });

    it('leaves other paths alone', () => {
      const { result } = mount();

      paste('/#token=elsewhere');

      expect(result.current.verifyToken).toBeNull();
      expect(address()).toBe('/#token=elsewhere');
    });

    it('verifies for a reader who has signed out since the page opened', () => {
      openAt('/verify');
      const { result, rerender } = mount('session');
      rerender({ session: null });

      paste('/verify#token=new');

      expect(result.current.verifyToken).toBe('new');
    });

    it('stops listening when it unmounts', () => {
      openAt('/verify');
      const { unmount } = mount();
      unmount();

      paste('/verify#token=late');

      expect(address()).toBe('/verify#token=late');
    });
  });

  describe('a reset or invitation link opened in a tab already on its path', () => {
    /** What the browser does when only the fragment changes: no load, just the event. */
    function paste(url) {
      act(() => {
        window.history.pushState({ kept: true }, '', url);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
    }

    it.each([
      ['signed out', null],
      ['signed in', 'access'],
    ])('on /reset, %s, takes the new token and says so once', (_, session) => {
      openAt('/reset#token=fake-old');
      const onNewLink = vi.fn();
      const { result } = mount(session, onNewLink);

      paste('/reset#token=fake-new');

      expect(result.current.resetToken).toBe('fake-new');
      expect(result.current.verifyToken).toBeNull();
      expect(address()).toBe('/reset');
      expect(window.history.state).toEqual({ kept: true });
      expect(onNewLink).toHaveBeenCalledTimes(1);
    });

    it('on a bare /reset, takes the first token', () => {
      openAt('/reset');
      const { result } = mount();

      paste('/reset#token=fake-new');

      expect(result.current.resetToken).toBe('fake-new');
    });

    it('on /register, signed out, takes the new invitation and says so', () => {
      openAt('/register#invite=fake-old');
      const onNewLink = vi.fn();
      const { result } = mount(null, onNewLink);

      paste('/register#invite=fake-new');

      expect(result.current.inviteToken).toBe('fake-new');
      expect(address()).toBe('/register');
      expect(onNewLink).toHaveBeenCalledTimes(1);
    });

    it('on /register, signed in, only cleans the address', () => {
      openAt('/register');
      const onNewLink = vi.fn();
      const { result } = mount('access', onNewLink);

      paste('/register#invite=fake-new');

      expect(result.current.inviteToken).toBeNull();
      expect(address()).toBe('/register');
      expect(onNewLink).not.toHaveBeenCalled();
    });

    it.each([
      ['/reset#token=', '/reset', 'resetToken'],
      ['/register#invite=', '/register', 'inviteToken'],
    ])('%s does not wipe the token already held', (empty, path, key) => {
      openAt(`${empty}fake-old`);
      const onNewLink = vi.fn();
      const { result } = mount(null, onNewLink);

      paste(empty);

      expect(result.current[key]).toBe('fake-old');
      expect(address()).toBe(path);
      expect(onNewLink).not.toHaveBeenCalled();
    });

    it.each([
      '/reset#manage/users',
      '/reset#map/2026-01-01/sunrise',
      '/register#manage/users',
      '/register#map/2026-01-01/sunrise',
      '/#invite=fake-elsewhere',
    ])('%s is not read as a link, and stays as written', (url) => {
      openAt('/reset');
      const { result } = mount();

      paste(url);

      expect(result.current.resetToken).toBeNull();
      expect(result.current.inviteToken).toBeNull();
      expect(address()).toBe(url);
    });
  });
});
