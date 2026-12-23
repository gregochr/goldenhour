import { vi } from 'vitest';

/** What {@code useTurnstileSlot} returns, solved and with spies, for drawing a step on its own. */
export default function turnstileSlotFixture(over = {}) {
  return {
    token: 'tok', setToken: vi.fn(), resetKey: 0, loadFailed: false, setLoadFailed: vi.fn(), ...over,
  };
}
