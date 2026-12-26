import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, screen, fireEvent, act } from '@testing-library/react';
import { getWaitlist } from '../api/waitlistApi.js';
import { fetchLocations } from '../api/forecastApi.js';
import { fetchRuns } from '../api/runsApi.js';
import useHashSelection from '../hooks/useHashSelection.js';
import useOperationsRoute from '../hooks/useOperationsRoute.js';
import useSettledPress from '../hooks/useSettledPress.js';
import ManageView from '../components/ManageView.jsx';
import {
  installAddressBrowser, uninstallAddressBrowser, openDialog, pressAfterClose, pass, land,
} from './addressBrowser.js';

// A press made just after a dialog closes, while the dialog-history engine is still taking the dialog's entry off:
// the address it wrote used to be undone by the landing, and the press was lost.

vi.mock('../api/waitlistApi.js');
vi.mock('../api/forecastApi.js');
vi.mock('../api/runsApi.js');
vi.mock('../components/UserManagementView.jsx', () => ({
  default: () => <a href="#manage/locations/3" data-testid="stub-link">a link to another tab</a>,
}));
vi.mock('../components/runs/RunsView.jsx', () => ({ default: () => <div data-testid="stub-view">Runs</div> }));
vi.mock('../components/LocationManagementView.jsx', () => ({ default: () => <div data-testid="stub-view">Locations</div> }));

const OFFSETS = [
  ['before the engine has issued its go', 0],
  ['with the go in flight', 1],
  ['with the go still in flight', 5],
  ['after it has landed', 20],
];
const START = '#manage/users/1';

let browser;

/** The address the reader is on, and what a press is made from. */
async function startAt(hash = START) {
  act(() => { window.location.hash = hash; });
  await pass(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  getWaitlist.mockResolvedValue([]);
  fetchLocations.mockResolvedValue([]);
  fetchRuns.mockResolvedValue({ items: [] });
  browser = installAddressBrowser({ navigation: true });
});

afterEach(() => {
  uninstallAddressBrowser();
  vi.useRealTimers();
});

/** The presses an admin can make: what is on screen, what is pressed, and what must be true afterwards. */
const PRESSES = [
  ['a tab press', () => {
    render(<ManageView onComplete={vi.fn()} />);
    return {
      press: () => fireEvent.click(screen.getByTestId('manage-group-runs')),
      check: () => expect(screen.getByTestId('stub-view')).toHaveTextContent('Runs'),
      address: '#manage/runs',
    };
  }],
  ['a row press', () => {
    const { result } = renderHook(() => useHashSelection('users'));
    return {
      press: () => result.current.select(2),
      check: () => expect(result.current.selectedId).toBe(2),
      address: '#manage/users/2',
    };
  }],
  ['a panel Close', () => {
    const { result } = renderHook(() => useHashSelection('users'));
    return {
      press: () => result.current.clear(),
      check: () => expect(result.current.selectedId).toBeNull(),
      address: '#manage/users',
    };
  }],
  ['the Operations close', () => {
    const { result } = renderHook(() => useOperationsRoute({ allowed: true }));
    return {
      press: () => result.current.close(),
      check: () => expect(result.current.isOpen).toBe(false),
      address: '',
    };
  }],
  ['an Operations open', () => {
    const { result } = renderHook(() => useOperationsRoute({ allowed: true }));
    return {
      press: () => result.current.open('manage/runs/start'),
      check: () => expect(result.current.isOpen).toBe(true),
      address: '#manage/runs/start',
    };
  }],
];

const CASES = PRESSES.flatMap(([what, mount]) => OFFSETS.map(([when, offset]) => [what, when, offset, mount]));

describe('a press straight after a dialog closes', () => {
  it.each(CASES)('keeps %s %s', async (_what, _when, offset, mount) => {
    await startAt();
    const { press, check, address } = mount();
    const dialog = await openDialog();

    await pressAfterClose(browser, dialog, offset, press);

    expect(window.location.hash).toBe(address);
    check();
  });
});

describe('a link straight after a dialog closes', () => {
  /** Clicks the stub's link and says whether the app took the click over from the browser. */
  function clickLink(init) {
    // `fireEvent` returns false when a handler called preventDefault.
    return !fireEvent.click(screen.getByTestId('stub-link'), init);
  }

  async function linkShown() {
    await startAt();
    render(<ManageView onComplete={vi.fn()} />);
    return openDialog();
  }

  it('is held back and written once the history has settled', async () => {
    const dialog = await linkShown();
    let taken;

    await pressAfterClose(browser, dialog, 1, () => { taken = clickLink(); });

    expect(taken).toBe(true);
    expect(window.location.hash).toBe('#manage/locations/3');
  });

  it('is left to the browser when nothing is closing', async () => {
    await linkShown();

    expect(clickLink()).toBe(false);
  });

  it.each([
    ['ctrl', { ctrlKey: true }],
    ['meta', { metaKey: true }],
    ['shift', { shiftKey: true }],
    ['alt', { altKey: true }],
    ['middle-button', { button: 1 }],
  ])('leaves a %s click to the browser even while the history is busy', async (_name, init) => {
    const dialog = await linkShown();
    await act(async () => { dialog.release(); });

    expect(clickLink(init)).toBe(false);
  });
});

describe('while a press is waiting', () => {
  /** Two tabs behind the reader, a dialog over the second, closed and still being taken off. */
  async function closing(options) {
    await startAt('#manage/runs');
    await startAt();
    const hook = renderHook(() => useHashSelection('users'));
    const dialog = await openDialog(options);
    await act(async () => { dialog.release(); });
    await pass(1);
    return hook;
  }

  it('writes nothing until the history has settled', async () => {
    const { result } = await closing();

    act(() => result.current.select(2));

    expect(window.location.hash).toBe(START);
    expect(result.current.selectedId).toBe(1);
  });

  it('keeps only the last of two presses, with one new entry', async () => {
    const { result } = await closing();
    act(() => result.current.select(2));
    act(() => result.current.select(3));

    await land(browser);

    expect(window.location.hash).toBe('#manage/users/3');
    expect(browser.entries.map((entry) => entry.hash)).not.toContain('#manage/users/2');
  });

  it('drops the press when the reader presses Back', async () => {
    const { result } = await closing();
    act(() => result.current.select(2));

    act(() => browser.userBack());
    await land(browser);

    expect(window.location.hash).not.toBe('#manage/users/2');
    expect(result.current.selectedId).not.toBe(2);
  });

  it('drops the press when the reader has moved somewhere else in one jump', async () => {
    await startAt('#manage/runs');
    await startAt();
    const { result } = renderHook(() => useHashSelection('users'));
    const dialog = await openDialog();
    await act(async () => { dialog.release(); });
    act(() => result.current.select(2));

    // A long-press jump that lands before the engine has issued its go: one popstate, another address.
    act(() => { browser.userGo(-2); browser.step(); });
    await land(browser);

    expect(window.location.hash).toBe('#manage/runs');
  });

  it('drops the press when its screen has gone (leaving, or signing out)', async () => {
    const { result, unmount } = await closing();
    act(() => result.current.select(2));

    unmount();
    await land(browser);

    expect(window.location.hash).toBe(START);
  });

  it('is not disturbed when a screen that pressed nothing goes', async () => {
    const { result } = await closing();
    const other = renderHook(() => useSettledPress());
    act(() => result.current.select(2));

    other.unmount();
    await land(browser);

    expect(window.location.hash).toBe('#manage/users/2');
  });

  it('drops the press when a Back is absorbed by a blocking dialog underneath', async () => {
    await startAt();
    const { result } = renderHook(() => useHashSelection('users'));
    await openDialog({ mode: 'block' });
    const top = await openDialog();
    await act(async () => { top.release(); });
    await pass(1);
    act(() => result.current.select(2));

    act(() => browser.userBack());
    await land(browser);

    expect(window.location.hash).toBe(START);
  });
});

describe('a browser that never answers', () => {
  it('runs the press once the engine gives up, after about two seconds', async () => {
    uninstallAddressBrowser();
    browser = installAddressBrowser({ dropGo: true });
    await startAt();
    const { result } = renderHook(() => useHashSelection('users'));
    const dialog = await openDialog();
    await act(async () => { dialog.release(); });
    await pass(1);
    act(() => result.current.select(2));

    await pass(1900);
    expect(window.location.hash).toBe(START);
    await pass(200);

    expect(window.location.hash).toBe('#manage/users/2');
  });
});
