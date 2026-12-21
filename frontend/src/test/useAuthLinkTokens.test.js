import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAuthLinkTokens } from '../hooks/useAuthLinkTokens.js';
import { resetLinkTokenForTests } from '../utils/oneTimeLinkToken.js';
import { resetInviteTokenForTests } from '../utils/inviteLinkToken.js';

/** Puts the browser on `url` without a navigation, as an opened email link would. */
function openAt(url) {
  window.history.replaceState({}, '', url);
}

const address = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

/** Mounts the hook with the given session token and lets the test change it through `rerender`. */
function mount(token = null) {
  return renderHook(({ session }) => useAuthLinkTokens(session), { initialProps: { session: token } });
}

describe('useAuthLinkTokens', () => {
  beforeEach(() => {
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

    it('reads each link once per mount: a re-render does not read the address again', () => {
      openAt('/verify?token=vtok');
      const { result, rerender } = mount();
      expect(result.current.verifyToken).toBe('vtok');
      openAt('/verify?token=other');
      rerender({ session: null });
      expect(result.current.verifyToken).toBe('vtok');
    });
  });

  describe('the setters', () => {
    it('setResetToken(null) clears the reset token and nothing else', () => {
      openAt('/reset?token=abc');
      const { result } = mount();
      act(() => { result.current.setResetToken(null); });
      expect(result.current.resetToken).toBeNull();
    });

    it('setVerifyToken(null) clears the verify token', () => {
      openAt('/verify?token=vtok');
      const { result } = mount();
      act(() => { result.current.setVerifyToken(null); });
      expect(result.current.verifyToken).toBeNull();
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

    it('keep the invite token while signed out, and clear it once a token appears', () => {
      openAt('/register#invite=inv123');
      const { result, rerender } = mount(null);
      rerender({ session: null });
      expect(result.current.inviteToken).toBe('inv123');

      rerender({ session: 'access' });

      expect(result.current.inviteToken).toBeNull();
    });

    it('clear the invite token on mount when a session already exists', () => {
      openAt('/register#invite=inv123');
      const { result } = mount('access');
      expect(result.current.inviteToken).toBeNull();
    });

    it('clearing one token leaves the other alone', () => {
      openAt('/register#invite=inv123');
      const { result, rerender } = mount(null);
      act(() => { result.current.setInviteToken('kept'); });
      expect(result.current.verifyToken).toBeNull();
      expect(result.current.inviteToken).toBe('kept');
      rerender({ session: 'access' });
      expect(result.current.inviteToken).toBeNull();
      expect(result.current.verifyToken).toBeNull();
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
});
