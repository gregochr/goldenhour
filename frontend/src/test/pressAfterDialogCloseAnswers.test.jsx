import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import useHashSelection from '../hooks/useHashSelection.js';
import useRunsAddress from '../hooks/useRunsAddress.js';
import useUserPanel from '../hooks/useUserPanel.js';
import useCloseWhenFilteredOut from '../hooks/useCloseWhenFilteredOut.js';
import { replaceAddress } from '../utils/addressWrite.js';
import {
  installAddressBrowser, uninstallAddressBrowser, pass, land, closing, handingOver,
} from './addressBrowser.js';

// What follows from a server's answer or an effect is not a press: it never takes away a press the reader has waiting
// for the history.

let browser;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-11-02T15:00:00Z') });
  window.localStorage.clear();
  browser = installAddressBrowser({ navigation: true });
});

afterEach(() => {
  uninstallAddressBrowser();
  vi.useRealTimers();
});

/** The reader at `hash`. */
async function startAt(hash) {
  act(() => { window.location.hash = hash; });
  await pass(0);
}

/** The Users selection, on reader 1, with a dialog being taken off. */
async function selectionWhileClosing() {
  await startAt('manage/users/1');
  const { result } = renderHook(() => useHashSelection('users'));
  await closing();
  return result;
}

const ANSWERS = [
  ['an answer that selects', (hook) => hook.select(7, { yielding: true })],
  ['an answer that closes', (hook) => hook.clear({ yielding: true })],
];

describe('an answer, with a reader’s press waiting', () => {
  it.each(ANSWERS)('gives way to it: %s', async (_name, answer) => {
    const result = await selectionWhileClosing();

    act(() => result.current.select(2));
    act(() => answer(result.current));
    await land(browser);

    expect(window.location.hash).toBe('#manage/users/2');
    expect(result.current.selectedId).toBe(2);
  });

  it('is replaced by a press made after it', async () => {
    const result = await selectionWhileClosing();

    act(() => result.current.select(7, { yielding: true }));
    act(() => result.current.select(2));
    await land(browser);

    expect(window.location.hash).toBe('#manage/users/2');
  });

  it('replaces an earlier answer that is waiting', async () => {
    const result = await selectionWhileClosing();

    act(() => result.current.select(7, { yielding: true }));
    act(() => result.current.select(8, { yielding: true }));
    await land(browser);

    expect(window.location.hash).toBe('#manage/users/8');
  });

  it('waits like a press when it is alone', async () => {
    const result = await selectionWhileClosing();

    act(() => result.current.select(7, { yielding: true }));
    expect(window.location.hash).toBe('#manage/users/1');
    await land(browser);

    expect(window.location.hash).toBe('#manage/users/7');
  });
});

describe('a rewrite of the entry, with a press waiting', () => {
  it.each([
    ['a selection that vanished', (hook) => hook.clear({ replace: true })],
    ['a selection that gave way', (hook) => hook.select(9, { replace: true })],
  ])('is made at once and leaves the press to run: %s', async (_name, rewrite) => {
    const result = await selectionWhileClosing();

    act(() => result.current.select(2));
    act(() => rewrite(result.current));
    expect(window.location.hash).not.toBe('#manage/users/1');
    await land(browser);

    expect(window.location.hash).toBe('#manage/users/2');
    expect(result.current.selectedId).toBe(2);
  });
});

describe('a rewrite that stays, with a press waiting', () => {
  it.each([
    {
      what: 'a selection that vanished', hash: 'manage/users/1', use: () => useHashSelection('users'),
      press: (h) => h.select(2), rewrite: (h) => h.clear({ replace: true }), address: '#manage/users/2',
    },
    {
      what: 'the Day’s clamp of a date', hash: 'manage/runs', use: () => useRunsAddress(),
      press: (a) => a.handleFilterChange('attention'), rewrite: (a) => a.handleDateChange('2026-10-30'),
      address: '#manage/runs?date=2026-10-30&filter=attention',
    },
  ])('is not taken for the reader moving: $what', async ({ hash, use, press, rewrite, address }) => {
    await startAt(hash);
    const { result } = renderHook(use);
    await handingOver();

    act(() => press(result.current));
    expect(window.location.hash).toBe(`#${hash}`);
    act(() => rewrite(result.current));
    await land(browser);

    expect(window.location.hash).toBe(address);
  });
});

describe('what counts as moving, and as an answer', () => {
  it('drops the press when the reader has moved, even if that place is then rewritten', async () => {
    await startAt('manage/users/1');
    const { result } = renderHook(() => useHashSelection('users'));
    await handingOver();
    act(() => result.current.select(2));

    act(() => { window.location.hash = 'manage/regions/9'; });
    act(() => replaceAddress('#manage/regions'));
    await land(browser);

    expect(window.location.hash).toBe('#manage/regions');
  });

  it('takes a button’s click event for a press', async () => {
    const result = await selectionWhileClosing();

    act(() => result.current.select(2));
    act(() => result.current.clear({ type: 'click' }));
    await land(browser);

    expect(window.location.hash).toBe('#manage/users');
  });
});

describe('the selection’s own state', () => {
  it('stays with the address while the press waits', async () => {
    const result = await selectionWhileClosing();

    act(() => result.current.clear());

    expect(result.current.selectedId).toBe(1);
  });

  it('changes with the address, without waiting to hear of it', async () => {
    await startAt('manage/users/1');
    const { result } = renderHook(() => useHashSelection('users'));

    act(() => result.current.select(2));

    expect(result.current.selectedId).toBe(2);
  });
});

describe('a new account or a deleted one, with a reader’s press waiting', () => {
  /** The Users panel with a dialog being taken off and reader 2 pressed. */
  async function readerTwoPressed(prepare) {
    await startAt('manage/users/1');
    const { result } = renderHook(() => useUserPanel({
      users: [{ id: 1 }, { id: 2 }, { id: 7 }], loading: false, loadError: null, refreshUsers: vi.fn(),
      onToast: vi.fn(),
    }));
    act(() => prepare(result.current));
    await pass(0);
    await closing();
    act(() => result.current.selectUser({ id: 2 }));
    return result;
  }

  it.each([
    ['a new account', (panel) => panel.startAdd(), (panel) => panel.handleCreated({ id: 7 })],
    ['the open account deleted', () => {}, (panel) => panel.handleDeleted(1)],
  ])('opens the reader who was pressed: %s', async (_name, prepare, answer) => {
    const result = await readerTwoPressed(prepare);

    await act(async () => { await answer(result.current); });
    await land(browser);

    expect(window.location.hash).toBe('#manage/users/2');
  });
});

describe('a list filtered past its open item', () => {
  it('closes as an answer does, not as a press', () => {
    const onClose = vi.fn();
    const { rerender } = renderHook((props) => useCloseWhenFilteredOut(props), {
      initialProps: { selectedId: 1, items: [{ id: 1 }], getId: (i) => i.id, filterKey: 'a', onClose },
    });

    rerender({ selectedId: 1, items: [], getId: (i) => i.id, filterKey: 'b', onClose });

    expect(onClose).toHaveBeenCalledWith({ yielding: true });
  });
});

describe('the Runs view’s own changes', () => {
  async function addressWhileClosing() {
    await startAt('manage/runs?view=cost');
    const { result } = renderHook(() => useRunsAddress());
    await closing();
    return result;
  }

  it.each([
    ['the view', (a) => a.handleViewChange('timing'), '#manage/runs?view=timing'],
    ['a range', (a) => a.handleParams({ range: 30 }), '#manage/runs?view=cost&range=30'],
    ['a type', (a) => a.handleParams({ type: 'AFTERNOON' }), '#manage/runs?view=cost&type=AFTERNOON'],
    ['a day opened from a chart', (a) => a.handleOpenDay('2026-11-01'), '#manage/runs?view=day&date=2026-11-01'],
    ['the filter', (a) => a.handleFilterChange('attention'), '#manage/runs?view=cost&filter=attention'],
    ['the date', (a) => a.handleDatePress('2026-11-01'), '#manage/runs?view=cost&date=2026-11-01'],
  ])('waits for the history: %s', async (_name, change, address) => {
    const result = await addressWhileClosing();

    act(() => change(result.current));
    expect(window.location.hash).toBe('#manage/runs?view=cost');
    await land(browser);

    expect(window.location.hash).toBe(address);
  });

  it('makes the view’s own correction of a date at once, and keeps a waiting press', async () => {
    const result = await addressWhileClosing();

    act(() => result.current.handleFilterChange('attention'));
    act(() => result.current.handleDateChange('2026-10-30'));
    expect(window.location.hash).toBe('#manage/runs?view=cost&date=2026-10-30');
    await land(browser);

    // The press ran (the landing itself takes the correction off the entry underneath).
    expect(window.location.hash).toBe('#manage/runs?view=cost&filter=attention');
  });
});
