import { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, screen, fireEvent, act } from '@testing-library/react';
import { getWaitlist } from '../api/waitlistApi.js';
import { fetchLocations } from '../api/forecastApi.js';
import { fetchRuns } from '../api/runsApi.js';
import useHashSelection from '../hooks/useHashSelection.js';
import useOperationsRoute from '../hooks/useOperationsRoute.js';
import useSettledPress from '../hooks/useSettledPress.js';
import useUserPanel from '../hooks/useUserPanel.js';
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
      check: () => {
        expect(screen.getByTestId('stub-view')).toHaveTextContent('Runs');
        expect(screen.getByTestId('manage-group-runs').className).toContain('text-on');
      },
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

  it('leaves a click another handler has already taken', async () => {
    const dialog = await linkShown();
    const link = screen.getByTestId('stub-link');
    link.addEventListener('click', (event) => event.preventDefault());

    await pressAfterClose(browser, dialog, 1, () => clickLink());

    expect(window.location.hash).toBe(START);
  });

  it('holds back a plain Enter on a focused link, which clicks it', async () => {
    const dialog = await linkShown();
    let taken;

    // Enter on a link reaches the page as a click with no button and no modifier.
    await pressAfterClose(browser, dialog, 1, () => { taken = clickLink({ detail: 0 }); });

    expect(taken).toBe(true);
    expect(window.location.hash).toBe('#manage/locations/3');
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

describe('a group pressed with nothing closing', () => {
  it('is highlighted with its page at once, before the address is heard of', async () => {
    await startAt();
    render(<ManageView onComplete={vi.fn()} />);
    expect(screen.getByTestId('manage-group-runs').className).not.toContain('text-on');

    fireEvent.click(screen.getByTestId('manage-group-runs'));

    expect(screen.getByTestId('manage-group-runs').className).toContain('text-on');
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

describe('a press that is more than an address', () => {
  /** A view whose panel closes itself at the press that selects the next reader. */
  function View() {
    const { selectedId, select } = useHashSelection('users');
    const [open, setOpen] = useState(true);
    return (
      <>
        <p data-testid="selected">{selectedId}</p>
        {open && <button type="button" onClick={() => { select(3); setOpen(false); }}>next reader</button>}
      </>
    );
  }

  it('is kept when the panel it was made from closes in the same moment', async () => {
    await startAt();
    render(<View />);
    const dialog = await openDialog();

    await pressAfterClose(browser, dialog, 1, () => fireEvent.click(screen.getByText('next reader')));

    expect(window.location.hash).toBe('#manage/users/3');
    expect(screen.getByTestId('selected')).toHaveTextContent('3');
  });

  /** The Users panel, open on the reader the address names. */
  function userPanel() {
    return renderHook(() => useUserPanel({
      users: [{ id: 1 }, { id: 2 }], loading: false, loadError: null, refreshUsers: vi.fn(), onToast: vi.fn(),
    }));
  }

  it.each([
    ['closing the panel', (panel) => panel.closePanel(), '#manage/users', false],
    ['opening another reader', (panel) => panel.selectUser({ id: 2 }), '#manage/users/2', false],
    ['starting Add user', (panel) => panel.startAdd(), '#manage/users', true],
  ])('changes nothing on screen until the address can go too: %s', async (_name, act_, address, adding) => {
    await startAt();
    const { result } = userPanel();
    act(() => result.current.setMode('edit'));
    const dialog = await openDialog();
    await act(async () => { dialog.release(); });
    await pass(1);

    act(() => act_(result.current));

    expect(window.location.hash).toBe(START);
    expect(result.current.mode).toBe('edit');
    expect(result.current.selectedUser?.id).toBe(1);
    expect(result.current.adding).toBe(false);

    await land(browser);

    expect(window.location.hash).toBe(address);
    expect(result.current.mode).toBe('view');
    expect(result.current.adding).toBe(adding);
  });
});

describe('a new account that answers while a dialog is being taken off', () => {
  it('leaves the Add form until the new reader can be opened', async () => {
    await startAt('#manage/users');
    const { result } = renderHook(() => useUserPanel({
      users: [{ id: 7 }], loading: false, loadError: null, refreshUsers: vi.fn(), onToast: vi.fn(),
    }));
    act(() => result.current.startAdd());
    await pass(0);
    const dialog = await openDialog();
    await act(async () => { dialog.release(); });
    await pass(1);

    await act(async () => { await result.current.handleCreated({ id: 7 }); });

    expect(result.current.adding).toBe(true);
    expect(window.location.hash).toBe('#manage/users');

    await land(browser);

    expect(result.current.adding).toBe(false);
    expect(window.location.hash).toBe('#manage/users/7');
  });
});
