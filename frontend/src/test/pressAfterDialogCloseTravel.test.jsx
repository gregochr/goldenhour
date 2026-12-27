import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import TravelDaysView from '../components/TravelDaysView.jsx';
import {
  fetchTravelDays, addTravelDay, updateTravelDay, deleteTravelDay,
} from '../api/travelDayApi.js';
import { useIsMobile } from '../hooks/useIsMobile.js';
import {
  installAddressBrowser, uninstallAddressBrowser, pass, land, closing,
} from './addressBrowser.js';

// Travel days' own presses with a dialog being taken off: the calendar, the draft, Edit, Cancel and Back, two presses in
// one wait, and the answers that arrive during it.

vi.mock('../api/travelDayApi.js');
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn() }));

const LONDON = { id: 1, startDate: '2026-11-04', endDate: '2026-11-06', note: null };
const SINGLE = { id: 2, startDate: '2026-11-10', endDate: '2026-11-10', note: null };
const OLD = { id: 3, startDate: '2026-10-26', endDate: '2026-10-28', note: null };
const MADE = { id: 9, startDate: '2026-11-18', endDate: '2026-11-19', note: null };

const byId = (id) => screen.getByTestId(id);
const press = (id) => fireEvent.click(byId(id));
const row = (id) => press(`travel-days-row-${id}`);
const tap = (iso) => {
  const cell = byId(`travel-cell-${iso}`);
  fireEvent.pointerDown(cell, { button: 0, pointerType: 'touch' });
  fireEvent.pointerUp(cell, { button: 0, pointerType: 'touch' });
  fireEvent.click(cell);
};
const escape = () => fireEvent.keyDown(document.body, { key: 'Escape' });
const gridKey = (key) => fireEvent.keyDown(screen.getByRole('grid'), { key });
const title = () => screen.queryByTestId('travel-panel-title')?.textContent ?? null;
const editing = () => screen.queryByTestId('travel-edit-form') != null;
const month = () => byId('travel-calendar-month').textContent;
const drafted = () => screen.queryByTestId('travel-draft-bar') != null;
const at = () => window.location.hash.replace('#manage/traveldays', '') || '/';

let browser;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-11-02T10:00:00Z') });
  vi.resetAllMocks();
  useIsMobile.mockReturnValue(false);
  fetchTravelDays.mockResolvedValue([LONDON, SINGLE, OLD]);
  browser = installAddressBrowser({ navigation: true });
});

afterEach(() => {
  uninstallAddressBrowser();
  vi.useRealTimers();
});

/** The view at the tab, or at {@code path} under it, read. */
async function mount(path = '') {
  act(() => { window.location.hash = `manage/traveldays${path}`; });
  await pass(0);
  const view = render(<TravelDaysView />);
  await pass(50);
  return view;
}

/** Everything a press moves, read together. */
const screenNow = () => [at(), title(), editing(), month(), drafted(), screen.queryByTestId('travel-days-row-3') != null];

/** {@code press} with a closed dialog still being taken off: nothing moves before the history settles. */
async function heldThenLanded(action) {
  await closing();
  const before = screenNow();
  act(() => { action(); });
  expect(screenNow()).toEqual(before);
  await land(browser);
}

describe('a press waits whole and then takes effect', () => {
  it.each([
    ['an away day on the calendar', '', () => tap('2026-11-05'), '/1', 'Wed 4 Nov → Fri 6 Nov'],
    ['a past away day', '', () => tap('2026-10-27'), '/3', 'Mon 26 Oct → Wed 28 Oct'],
    ['the × of a range panel', '/1', () => press('travel-panel-close'), '/', null],
    ['Escape on a range panel', '/1', escape, '/', null],
    ['the scrim', '/1', () => press('travel-split-scrim'), '/', null],
  ])('%s', async (_name, path, action, address, heading) => {
    await mount(path);

    await heldThenLanded(action);

    expect([at(), title()]).toEqual([address, heading]);
  });

  it('Enter on an away day', async () => {
    await mount();
    // The cursor starts on today, Mon 2 Nov; two to the right is an away day.
    gridKey('ArrowRight');
    gridKey('ArrowRight');

    await heldThenLanded(() => gridKey('Enter'));

    expect([at(), title()]).toEqual(['/1', 'Wed 4 Nov → Fri 6 Nov']);
  });

  it('a row in another month than the calendar shows', async () => {
    await mount();
    press('travel-calendar-next');

    await heldThenLanded(() => row(1));

    expect([at(), month()]).toEqual(['/1', 'November 2026']);
  });

  it.each([
    ['Edit', () => {}, () => press('travel-panel-edit'), true],
    ['Cancel in the editor', () => press('travel-panel-edit'), () => press('travel-edit-cancel'), false],
    ['Escape in the editor', () => press('travel-panel-edit'), escape, false],
  ])('%s', async (_name, enter, action, open) => {
    await mount('/1');
    act(() => { enter(); });

    await heldThenLanded(action);

    expect([at(), editing()]).toEqual(['/1', open]);
  });

  it('Cancel on the Add panel drops its draft only when it lands', async () => {
    await mount();
    press('travel-day-add-open');
    tap('2026-11-24');
    await closing();

    act(() => press('travel-add-cancel'));
    expect(byId('travel-cell-2026-11-24')).toHaveAttribute('data-draft', 'true');
    await land(browser);

    expect(byId('travel-cell-2026-11-24')).toHaveAttribute('data-draft', 'false');
  });

  it('Add range takes the bar\'s draft only when it lands', async () => {
    await mount('/1');
    tap('2026-11-18');

    await heldThenLanded(() => press('travel-day-add-open'));

    expect([at(), title(), byId('travel-day-start').value]).toEqual(['/', 'Add travel days', '2026-11-18']);
  });

  it.each([
    ['back to the list', () => {}, '/', null],
    ['back from the editor', () => press('travel-panel-edit'), '/1', 'Wed 4 Nov → Fri 6 Nov'],
  ])('the phone\'s %s', async (_name, enter, address, heading) => {
    useIsMobile.mockReturnValue(true);
    await mount('/1');
    act(() => { enter(); });

    await heldThenLanded(() => press('travel-split-back'));

    expect([at(), title(), editing()]).toEqual([address, heading, false]);
  });
});

describe('two presses in one wait', () => {
  it.each([
    ['row then Add', () => row(2), () => press('travel-day-add-open'), '/', 'Add travel days'],
    ['Add then a row', () => press('travel-day-add-open'), () => row(2), '/2', 'Tue 10 Nov'],
    ['row then Edit', () => row(2), () => press('travel-panel-edit'), '/1', 'Wed 4 Nov → Fri 6 Nov'],
  ])('keep the last: %s', async (_name, first, second, address, heading) => {
    await mount('/1');
    await closing();

    act(() => { first(); });
    act(() => { second(); });
    await land(browser);

    expect([at(), title()]).toEqual([address, heading]);
  });
});

describe('a view left while a press waits', () => {
  it('does nothing later', async () => {
    const view = await mount();
    await closing();
    act(() => row(2));

    view.unmount();
    await land(browser);

    expect(at()).toBe('/');
  });
});

/** An add sent from the draft bar, with the answer in the caller's hand. */
async function barAddSent() {
  let answer;
  addTravelDay.mockReturnValue(new Promise((done) => { answer = done; }));
  await mount();
  tap('2026-11-18');
  tap('2026-11-19');
  press('travel-draft-add');
  return async () => {
    fetchTravelDays.mockResolvedValue([MADE, LONDON, SINGLE, OLD]);
    await act(async () => { answer(MADE); });
    await pass(0);
  };
}

describe('an answer while the history is busy', () => {
  it('opens the range the bar added once the address can go', async () => {
    const answer = await barAddSent();
    await closing();

    await answer();
    expect(at()).toBe('/');
    await land(browser);

    expect([at(), title()]).toEqual(['/9', 'Wed 18 Nov → Thu 19 Nov']);
  });

  it('gives way to a row pressed before it', async () => {
    const answer = await barAddSent();
    await closing();
    act(() => row(2));

    await answer();
    await land(browser);

    expect([at(), title()]).toEqual(['/2', 'Tue 10 Nov']);
  });

  it('leaves a waiting press alone when a removal answers', async () => {
    let answer;
    deleteTravelDay.mockReturnValue(new Promise((done) => { answer = done; }));
    await mount('/1');
    press('travel-day-delete-1');
    await closing();
    act(() => row(2));

    fetchTravelDays.mockResolvedValue([SINGLE, OLD]);
    await act(async () => { answer(); });
    await land(browser);

    expect([at(), title()]).toEqual(['/2', 'Tue 10 Nov']);
  });

  it('closes the removed range\'s panel and leaves the bare address', async () => {
    let answer;
    deleteTravelDay.mockReturnValue(new Promise((done) => { answer = done; }));
    await mount('/1');
    press('travel-day-delete-1');
    await closing();

    fetchTravelDays.mockResolvedValue([SINGLE, OLD]);
    await act(async () => { answer(); });
    await land(browser);

    // The landing puts '/1' back over the close's own rewrite. Chromium then fires hashchange, which the fake does not
    // after a replaceState, so it is fired here: the view tidies the vanished selection.
    act(() => { window.dispatchEvent(new HashChangeEvent('hashchange')); });
    await pass(0);

    expect([at(), title()]).toEqual(['/', null]);
  });
});

/** The Add panel's save sent, with the answer in the caller's hand. */
async function formAddSent() {
  let answer;
  addTravelDay.mockReturnValue(new Promise((done) => { answer = done; }));
  await mount();
  press('travel-day-add-open');
  fireEvent.change(byId('travel-day-start'), { target: { value: MADE.startDate } });
  fireEvent.change(byId('travel-day-end'), { target: { value: MADE.endDate } });
  press('travel-day-add');
  return async () => {
    fetchTravelDays.mockResolvedValue([MADE, LONDON, SINGLE, OLD]);
    await act(async () => { answer(MADE); });
    await pass(0);
  };
}

const formUp = () => screen.queryByTestId('travel-day-add') != null;

describe('the Add form\'s own save, answered while the history is busy', () => {
  it('closes the form at once and opens the new range once the address can go', async () => {
    const answer = await formAddSent();
    await closing();

    await answer();
    expect([at(), formUp()]).toEqual(['/', false]);
    await land(browser);

    expect([at(), title()]).toEqual(['/9', 'Wed 18 Nov → Thu 19 Nov']);
  });

  it('leaves no form over the added range when Back drops the press that was waiting', async () => {
    const answer = await formAddSent();
    await closing();
    act(() => row(2));

    await answer();
    await act(async () => { browser.history.back(); });
    await land(browser);

    expect([formUp(), title()]).toEqual([false, null]);
  });

  it.each([
    ['a row', () => row(2)],
    ['an away day', () => tap('2026-11-05')],
    ['the ×', () => press('travel-panel-close')],
  ])('keeps a draft dragged after the form closed, with %s waiting', async (_name, action) => {
    const answer = await formAddSent();
    await closing();
    act(() => { action(); });

    await answer();
    tap('2026-11-24');
    await land(browser);

    expect(byId('travel-cell-2026-11-24')).toHaveAttribute('data-draft', 'true');
  });
});

describe('Add range reads the draft when it runs, not when it was pressed', () => {
  it('opens blank when the bar\'s own add answers in the wait', async () => {
    const answer = await barAddSent();
    await closing();
    act(() => press('travel-day-add-open'));

    await answer();
    await land(browser);

    expect([title(), byId('travel-day-start').value]).toEqual(['Add travel days', '']);
  });

  it('takes a draft dragged in the wait', async () => {
    await mount();
    await closing();
    act(() => press('travel-day-add-open'));

    tap('2026-11-18');
    tap('2026-11-19');
    await land(browser);

    expect([byId('travel-day-start').value, byId('travel-day-end').value, drafted()])
      .toEqual(['2026-11-18', '2026-11-19', false]);
  });
});

describe('the calendar after the bar\'s add', () => {
  it('moves to the new range\'s month from another one', async () => {
    const answer = await barAddSent();
    press('travel-calendar-next');

    await answer();

    expect([at(), month()]).toEqual(['/9', 'November 2026']);
  });
});

describe('a press ignored while a save is out stays ignored', () => {
  it.each([
    ['the ×', () => press('travel-panel-close')],
    ['Escape', escape],
  ])('%s pressed during the save, with the history busy', async (_name, action) => {
    let answer;
    updateTravelDay.mockReturnValue(new Promise((_done, fail) => { answer = fail; }));
    await mount('/1');
    press('travel-panel-edit');
    press('travel-edit-save');
    await closing();

    act(() => { action(); });
    await act(async () => { answer(new Error('refused')); });
    await land(browser);

    expect([at(), title(), editing()]).toEqual(['/1', 'Wed 4 Nov → Fri 6 Nov', true]);
  });

  it('does not open the editor over a Remove pressed in the wait', async () => {
    deleteTravelDay.mockReturnValue(new Promise(() => {}));
    await mount('/1');
    await closing();

    act(() => press('travel-panel-edit'));
    press('travel-day-delete-1');
    await land(browser);

    expect([at(), editing()]).toEqual(['/1', false]);
  });

  it.each([
    ['closing', () => press('travel-panel-close')],
    ['cancelling the edit', escape],
  ])('does not run a waiting %s once a save has started', async (_name, action) => {
    updateTravelDay.mockReturnValue(new Promise(() => {}));
    await mount('/1');
    press('travel-panel-edit');
    await closing();

    act(() => { action(); });
    press('travel-edit-save');
    await land(browser);

    expect([at(), editing()]).toEqual(['/1', true]);
  });
});
