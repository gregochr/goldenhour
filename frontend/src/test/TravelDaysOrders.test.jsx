import { screen, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { LONDON, NOW } from './travelCalendarHarness.jsx';
import {
  fetchTravelDays, addTravelDay, updateTravelDay, deleteTravelDay,
} from '../api/travelDayApi';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';
import {
  MADE, SINGLE, TAKEN, allById, byId, comeBack, draftDays, fillAdd, held, leave, mount, openRow, pressId, settle,
} from './travelViewKit.jsx';

vi.mock('../api/travelDayApi', () => import('./travelDayApiStub.js'));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));

// The rarer orders: several writes and reads out at once, and refusals that answer after their form has gone.

const MOVED = { ...LONDON, endDate: '2026-11-07' };
const down = () => new Error('down');
const type = (id, value) => fireEvent.change(byId(id), { target: { value } });

function editLondon() {
  openRow(1);
  pressId('travel-panel-edit');
}

/** Sends a draft-bar add that never answers, then London's removal; leaves and comes back. */
async function returnBehindAHungAdd() {
  const view = await mount();
  held(addTravelDay);
  draftDays();
  pressId('travel-draft-add');
  const removal = held(deleteTravelDay);
  openRow(1);
  pressId('travel-day-delete-1');
  leave(view);
  await comeBack();
  return removal;
}

/** Saves London a day longer, leaves, comes back and opens its editor before the save answers. */
async function returnToEditorMidSave() {
  const view = await mount();
  const save = held(updateTravelDay);
  editLondon();
  type('travel-edit-end', MOVED.endDate);
  pressId('travel-edit-save');
  leave(view);
  await comeBack();
  editLondon();
  return save;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  window.location.hash = '#manage/traveldays';
  useIsSplitLayout.mockReturnValue(true);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a hung write after a return', () => {
  it('does not hold a removal that was refused', async () => {
    const removal = await returnBehindAHungAdd();
    openRow(1);
    // Its own read is left unanswered: a refusal changed nothing, so there is nothing to wait for.
    fetchTravelDays.mockReturnValue(new Promise(() => {}));
    await settle(() => removal.reject(down()));
    expect(byId('travel-day-delete-1')).not.toHaveAttribute('aria-disabled');
    expect(byId('travel-day-delete-1')).toHaveTextContent('Remove');
  });

  it('does not keep a removed range on screen', async () => {
    const removal = await returnBehindAHungAdd();
    await settle(() => removal.resolve());
    expect(screen.queryByTestId('travel-days-row-1')).not.toBeInTheDocument();
  });

  it('releases a save once its own answer is in', async () => {
    const view = await mount();
    held(addTravelDay);
    draftDays();
    pressId('travel-draft-add');
    const save = held(updateTravelDay);
    editLondon();
    pressId('travel-edit-save');
    leave(view);
    await comeBack();
    editLondon();
    await settle(() => save.resolve({}));
    expect(byId('travel-edit-save')).not.toHaveAttribute('aria-disabled');
  });
});

describe('a range removed while a read is late', () => {
  /** The bar adds; its reload hangs while the new range is removed. */
  async function removeBeforeItsReload() {
    await mount();
    addTravelDay.mockResolvedValue(MADE);
    deleteTravelDay.mockResolvedValue();
    const own = held(fetchTravelDays);
    draftDays();
    await settle(() => pressId('travel-draft-add'));
    fetchTravelDays.mockResolvedValue([LONDON, SINGLE, MADE]);
    openRow(1);
    await settle(() => pressId('travel-day-delete-1'));
    openRow(10);
    fetchTravelDays.mockResolvedValue([SINGLE]);
    await settle(() => pressId('travel-day-delete-10'));
    return own;
  }

  it.each([
    ['answers', (own) => own.resolve([LONDON, SINGLE, MADE])],
    ['fails', (own) => own.reject(down())],
  ])('stays removed when that read %s', async (_, answer) => {
    const own = await removeBeforeItsReload();
    await settle(() => answer(own));
    expect(screen.queryByTestId('travel-days-row-10')).not.toBeInTheDocument();
    expect(screen.queryByTestId('travel-panel')).not.toBeInTheDocument();
    expect(window.location.hash).toBe('#manage/traveldays');
  });
});

describe('a good read and a failed one', () => {
  /** Two removals; the reads after them are left to the test. */
  async function twoReads() {
    await mount();
    deleteTravelDay.mockResolvedValue();
    const older = held(fetchTravelDays);
    const newer = held(fetchTravelDays);
    for (const id of [1, 2]) {
      openRow(id);
      await settle(() => pressId(`travel-day-delete-${id}`));
    }
    return { older, newer };
  }

  it('keeps the good one when the newer one failed first', async () => {
    const { older, newer } = await twoReads();
    await settle(() => newer.reject(down()));
    await settle(() => older.resolve([MADE]));
    expect(byId('travel-days-row-10')).toBeInTheDocument();
    expect(byId('travel-error')).toHaveTextContent('Failed to load travel days');
  });

  it('says nothing of an older failure after a newer read succeeded', async () => {
    const { older, newer } = await twoReads();
    await settle(() => newer.resolve([MADE]));
    await settle(() => older.reject(down()));
    expect(screen.queryByTestId('travel-error')).not.toBeInTheDocument();
  });
});

describe('an editor opened over a save still out', () => {
  it('follows the saved dates in the fields not typed in, keeping what was typed', async () => {
    const save = await returnToEditorMidSave();
    type('travel-edit-note', 'Kept');
    fetchTravelDays.mockResolvedValue([MOVED, SINGLE]);
    await settle(() => save.resolve({}));
    expect(byId('travel-edit-end')).toHaveValue(MOVED.endDate);
    expect(byId('travel-edit-note')).toHaveValue('Kept');
  });

  it('leaves a typed date alone', async () => {
    const save = await returnToEditorMidSave();
    type('travel-edit-end', '2026-11-09');
    fetchTravelDays.mockResolvedValue([MOVED, SINGLE]);
    await settle(() => save.resolve({}));
    expect(byId('travel-edit-end')).toHaveValue('2026-11-09');
  });

  it('keeps another range\'s editor open when a save answers', async () => {
    await mount();
    const save = held(updateTravelDay);
    editLondon();
    pressId('travel-edit-save');
    openRow(2);
    pressId('travel-panel-edit');
    type('travel-edit-note', 'Half typed');
    await settle(() => save.resolve({}));
    expect(byId('travel-edit-note')).toHaveValue('Half typed');
  });
});

describe('a refusal with its form gone', () => {
  const ADD_SAID = 'Wed 18 Nov → Thu 19 Nov was not added: Those days are taken.';
  const SAVE_SAID = 'Changes to Wed 4 Nov → Fri 6 Nov were not saved: Those days are taken.';

  async function sendPanelAdd() {
    const view = await mount();
    const request = held(addTravelDay);
    pressId('travel-day-add-open');
    fillAdd();
    pressId('travel-day-add');
    return { view, request };
  }

  async function sendSave() {
    const view = await mount();
    const request = held(updateTravelDay);
    editLondon();
    pressId('travel-edit-save');
    return { view, request };
  }

  async function sendBarAdd() {
    const view = await mount();
    const request = held(addTravelDay);
    draftDays();
    pressId('travel-draft-add');
    return { view, request };
  }

  const movesOn = () => openRow(2);
  const returns = async (view) => { leave(view); await comeBack(); };

  it.each([
    ['the Add panel, after opening a range', sendPanelAdd, movesOn, ADD_SAID],
    ['the Add panel, after returning', sendPanelAdd, returns, ADD_SAID],
    ['the draft bar, after returning', sendBarAdd, returns, ADD_SAID],
    ['Save, after moving on', sendSave, movesOn, SAVE_SAID],
    ['Save, after returning', sendSave, returns, SAVE_SAID],
  ])('is said in the banner: %s', async (_, send, goAway, said) => {
    const { view, request } = await send();
    await goAway(view);
    await settle(() => request.reject(TAKEN));
    expect(allById('travel-notice')).toEqual([said]);
  });

  it('goes when the same thing is tried again', async () => {
    const { request } = await sendSave();
    movesOn();
    await settle(() => request.reject(TAKEN));
    editLondon();
    held(updateTravelDay);
    pressId('travel-edit-save');
    expect(allById('travel-notice')).toEqual([]);
  });

  it('goes, for an add, when Add is opened', async () => {
    const { request } = await sendPanelAdd();
    movesOn();
    await settle(() => request.reject(TAKEN));
    pressId('travel-day-add-open');
    expect(allById('travel-notice')).toEqual([]);
  });

  it('is said over a range panel that covers the draft bar', async () => {
    useIsSplitLayout.mockReturnValue(false);
    const { request } = await sendBarAdd();
    openRow(2);
    await settle(() => request.reject(TAKEN));
    const panel = byId('travel-split-panel');
    expect(panel).toHaveTextContent('Those days are taken.');
  });
});

describe('the address opening a range over the Add panel', () => {
  it('drops the panel\'s own draft', async () => {
    await mount();
    pressId('travel-day-add-open');
    fireEvent.pointerDown(byId('travel-cell-2026-11-24'), { button: 0, pointerType: 'touch' });
    fireEvent.click(byId('travel-cell-2026-11-24'));
    await act(async () => {
      window.location.hash = '#manage/traveldays/2';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    pressId('travel-panel-close');
    expect(screen.queryByTestId('travel-draft-bar')).not.toBeInTheDocument();
  });
});
