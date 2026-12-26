import {
  render, screen, act, fireEvent,
} from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import TravelDaysView from '../components/TravelDaysView.jsx';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';
import { setRemoved } from '../utils/travelWrites.js';
import { deferred } from './travelCalendarHarness.jsx';
import {
  LONDON, MADE, SINGLE, TAKEN, addTravelDay, allById, byId, comeBack, deleteTravelDay, draftDays,
  fetchTravelDays, fillAdd, held, leave, mount, openRow, pinViewWorld, pressId, removeBothWithHeldReads,
  settle, updateTravelDay,
} from './travelViewKit.jsx';

vi.mock('../api/travelDayApi', () => import('./travelDayApiStub.js'));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));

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

pinViewWorld();
beforeEach(() => useIsSplitLayout.mockReturnValue(true));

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
  it('keeps the good one when the newer one failed first', async () => {
    const { older, newer } = await removeBothWithHeldReads();
    await settle(() => newer.reject(down()));
    await settle(() => older.resolve([MADE]));
    expect(byId('travel-days-row-10')).toBeInTheDocument();
    expect(byId('travel-error')).toHaveTextContent('Failed to load travel days');
  });

  it('says nothing of an older failure after a newer read succeeded', async () => {
    const { older, newer } = await removeBothWithHeldReads();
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

describe('a range just made and a read sent before it', () => {
  /** A removal whose read hangs, then an add whose own read fails, so the new range is merged in and opened. */
  async function addBehindAHungRead() {
    await mount();
    deleteTravelDay.mockResolvedValue();
    const older = held(fetchTravelDays);
    openRow(2);
    await settle(() => pressId('travel-day-delete-2'));
    addTravelDay.mockResolvedValue(MADE);
    fetchTravelDays.mockRejectedValueOnce(down());
    pressId('travel-day-add-open');
    fillAdd();
    await settle(() => pressId('travel-day-add'));
    return older;
  }

  it('keeps the range and its panel when that read answers without it', async () => {
    const older = await addBehindAHungRead();
    await settle(() => older.resolve([LONDON]));
    expect(byId('travel-days-row-10')).toBeInTheDocument();
    expect(window.location.hash).toBe('#manage/traveldays/10');
  });

  it('believes a read sent after it that no longer lists it', async () => {
    await addBehindAHungRead();
    fetchTravelDays.mockResolvedValue([SINGLE]);
    openRow(1);
    await settle(() => pressId('travel-day-delete-1'));
    expect(screen.queryByTestId('travel-days-row-10')).not.toBeInTheDocument();
  });
});

describe('what a save that answers leaves alone', () => {
  it('keeps the typing in an editor opened again on the same range', async () => {
    await mount();
    const save = held(updateTravelDay);
    editLondon();
    pressId('travel-edit-save');
    openRow(2);
    openRow(1);
    pressId('travel-panel-edit');
    type('travel-edit-note', 'Half typed');
    fetchTravelDays.mockResolvedValue([MOVED, SINGLE]);
    await settle(() => save.resolve({}));
    expect(byId('travel-edit-note')).toHaveValue('Half typed');
    expect(byId('travel-range-1')).toHaveTextContent('Sat 7 Nov');
  });

  it('keeps a refusal under the form when the range is read back changed', async () => {
    await mount();
    const removal = held(deleteTravelDay);
    openRow(2);
    pressId('travel-day-delete-2');
    updateTravelDay.mockRejectedValue(TAKEN);
    editLondon();
    await settle(() => pressId('travel-edit-save'));
    fetchTravelDays.mockResolvedValue([MOVED]);
    await settle(() => removal.resolve());
    expect(byId('travel-edit-end')).toHaveValue(MOVED.endDate);
    expect(byId('travel-split-panel')).toHaveTextContent('Those days are taken.');
  });
});

describe('the order of reads', () => {
  it('drops an older answer that arrives after a newer one', async () => {
    const { older, newer } = await removeBothWithHeldReads();
    await settle(() => newer.resolve([MADE]));
    await settle(() => older.resolve([]));
    expect(byId('travel-days-row-10')).toBeInTheDocument();
  });

  it('takes the failure banner down after a later good read', async () => {
    const { newer } = await removeBothWithHeldReads();
    await settle(() => newer.reject(down()));
    expect(byId('travel-error')).toBeInTheDocument();
    addTravelDay.mockResolvedValue(MADE);
    fetchTravelDays.mockResolvedValue([MADE]);
    pressId('travel-day-add-open');
    fillAdd();
    await settle(() => pressId('travel-day-add'));
    expect(screen.queryByTestId('travel-error')).not.toBeInTheDocument();
  });

  it('keeps every removed range off the screen', async () => {
    await removeBothWithHeldReads();
    expect(screen.queryByTestId('travel-days-row-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('travel-days-row-2')).not.toBeInTheDocument();
  });

  it.each([
    ['Add panel', () => { pressId('travel-day-add-open'); fillAdd(); return 'travel-day-add'; }],
    ['draft bar', () => { draftDays(); return 'travel-draft-add'; }],
  ])('does not open a range already removed, added from the %s', async (_, fill) => {
    await mount();
    addTravelDay.mockResolvedValue(MADE);
    const own = held(fetchTravelDays);
    const button = fill();
    await settle(() => pressId(button));
    await settle(() => setRemoved(MADE.id));
    const entries = window.history.length;
    await settle(() => own.resolve([LONDON, SINGLE, MADE]));
    expect(window.history.length).toBe(entries);
    expect(window.location.hash).toBe('#manage/traveldays');
  });
});

describe('the waits a returning view holds', () => {
  /** An add and a save go out; the reader leaves, comes back and drafts two days. */
  async function returnBehindTwoWrites() {
    const view = await mount();
    const add = held(addTravelDay);
    draftDays();
    pressId('travel-draft-add');
    const save = held(updateTravelDay);
    editLondon();
    pressId('travel-edit-save');
    leave(view);
    await comeBack();
    draftDays();
    return { add, save };
  }

  it('keeps one wait when the other write answers', async () => {
    const { save } = await returnBehindTwoWrites();
    await settle(() => save.resolve({}));
    expect(byId('travel-draft-add')).toHaveAttribute('aria-disabled', 'true');
  });

  it('holds until the read after the write is in', async () => {
    const { add } = await returnBehindTwoWrites();
    // Every read from here waits, the one the old view makes included.
    const read = deferred();
    fetchTravelDays.mockReturnValue(read.promise);
    await settle(() => add.resolve(MADE));
    expect(byId('travel-draft-add')).toHaveAttribute('aria-disabled', 'true');
    await settle(() => read.resolve([LONDON, SINGLE]));
    expect(byId('travel-draft-add')).not.toHaveAttribute('aria-disabled');
  });
});

describe('which refusals the banner keeps', () => {
  /** London's save and Single's are both refused after the reader has moved off them. */
  async function twoRefusedSaves() {
    await mount();
    const first = held(updateTravelDay);
    editLondon();
    pressId('travel-edit-save');
    const second = held(updateTravelDay);
    openRow(2);
    pressId('travel-panel-edit');
    pressId('travel-edit-save');
    openRow(1);
    await settle(() => first.reject(TAKEN));
    await settle(() => second.reject(TAKEN));
  }

  it('keeps the other range\'s when one save is tried again', async () => {
    await twoRefusedSaves();
    held(updateTravelDay);
    editLondon();
    pressId('travel-edit-save');
    expect(allById('travel-notice')).toEqual(['Changes to Tue 10 Nov were not saved: Those days are taken.']);
  });

  it('keeps both when Add is opened', async () => {
    await twoRefusedSaves();
    pressId('travel-day-add-open');
    expect(allById('travel-notice')).toHaveLength(2);
  });

  it('drops a range\'s refused save once that range is removed', async () => {
    await mount();
    const save = held(updateTravelDay);
    editLondon();
    pressId('travel-edit-save');
    openRow(2);
    await settle(() => save.reject(TAKEN));
    expect(allById('travel-notice')).toHaveLength(1);
    deleteTravelDay.mockResolvedValue();
    openRow(1);
    await settle(() => pressId('travel-day-delete-1'));
    expect(allById('travel-notice')).toEqual([]);
  });

  it('names a range that has left the list by the days sent', async () => {
    const view = await mount();
    const save = held(updateTravelDay);
    editLondon();
    pressId('travel-edit-save');
    leave(view);
    await comeBack([SINGLE]);
    await settle(() => save.reject(TAKEN));
    expect(allById('travel-notice')).toEqual(['Changes to Wed 4 Nov → Fri 6 Nov were not saved: Those days are taken.']);
  });

  it.each([
    ['Save', updateTravelDay, () => { editLondon(); pressId('travel-edit-save'); }],
    ['the Add panel', addTravelDay, () => { pressId('travel-day-add-open'); fillAdd(); pressId('travel-day-add'); }],
  ])('says nothing of a refusal its own form is showing: %s', async (_, write, send) => {
    useIsSplitLayout.mockReturnValue(false);
    await mount();
    write.mockRejectedValue(TAKEN);
    send();
    await settle();
    expect(byId('travel-split-panel')).toHaveTextContent('Those days are taken.');
    expect(allById('travel-notice')).toEqual([]);
  });
});

describe('a save whose read back is late', () => {
  /** London's save has landed; the read after it is held, and its editor is opened again. */
  async function savedAndReopened() {
    await mount();
    updateTravelDay.mockResolvedValue({});
    const read = held(fetchTravelDays);
    editLondon();
    type('travel-edit-end', MOVED.endDate);
    await settle(() => pressId('travel-edit-save'));
    pressId('travel-panel-edit');
    return read;
  }

  it('holds Save until the list shows what was saved', async () => {
    const read = await savedAndReopened();
    pressId('travel-edit-save');
    expect(updateTravelDay).toHaveBeenCalledTimes(1);
    await settle(() => read.resolve([MOVED, SINGLE]));
    expect(byId('travel-edit-save')).not.toHaveAttribute('aria-disabled');
    expect(byId('travel-edit-end')).toHaveValue(MOVED.endDate);
  });

  it('lets Save go when that read fails', async () => {
    const read = await savedAndReopened();
    await settle(() => read.reject(down()));
    expect(byId('travel-edit-save')).not.toHaveAttribute('aria-disabled');
  });

  it('holds nothing on another range', async () => {
    await savedAndReopened();
    openRow(2);
    pressId('travel-panel-edit');
    expect(byId('travel-edit-save')).not.toHaveAttribute('aria-disabled');
  });
});

describe('a draft-bar add that lands under an open editor', () => {
  it('leaves the editor and its typing alone', async () => {
    await mount();
    const add = held(addTravelDay);
    // Open before the press, so the selection is the same when the add lands.
    openRow(1);
    draftDays();
    pressId('travel-draft-add');
    pressId('travel-panel-edit');
    type('travel-edit-note', 'Half typed');
    fetchTravelDays.mockResolvedValue([LONDON, SINGLE, MADE]);
    await settle(() => add.resolve(MADE));
    expect(byId('travel-edit-note')).toHaveValue('Half typed');
    expect(window.location.hash).toBe('#manage/traveldays/1');
  });
});

describe('a refused save while the list loads', () => {
  /** London's save is refused with the view gone, and a new view opens whose read is held. */
  async function reopenedMidLoad() {
    const view = await mount();
    const save = held(updateTravelDay);
    editLondon();
    pressId('travel-edit-save');
    leave(view);
    await settle(() => save.reject(TAKEN));
    const read = deferred();
    fetchTravelDays.mockReturnValue(read.promise);
    render(<TravelDaysView />);
    return read;
  }

  it('is worded once, from the range as it now is', async () => {
    const read = await reopenedMidLoad();
    expect(allById('travel-notice')).toEqual([]);
    await settle(() => read.resolve([MOVED, SINGLE]));
    expect(allById('travel-notice')).toEqual(['Changes to Wed 4 Nov → Sat 7 Nov were not saved: Those days are taken.']);
  });

  it('is said with the days sent when the list cannot be read', async () => {
    const read = await reopenedMidLoad();
    await settle(() => read.reject(down()));
    expect(allById('travel-notice')).toEqual(['Changes to Wed 4 Nov → Fri 6 Nov were not saved: Those days are taken.']);
  });
});
