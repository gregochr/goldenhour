import { screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';
import { UNANSWERED_ADD, UNANSWERED_REMOVE, UNANSWERED_SAVE } from '../utils/placeSentences.js';
import {
  LONDON, MADE, SINGLE, addTravelDay, allById, byId, deleteTravelDay, draftDays, fetchTravelDays, fillAdd, held,
  leave, mount, openRow, pinViewWorld, pressId, settle, updateTravelDay,
} from './travelViewKit.jsx';
import { tap } from './travelCalendarHarness.jsx';

vi.mock('../api/travelDayApi', () => import('./travelDayApiStub.js'));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));

// Refusals, lost answers and ranges removed elsewhere: what is said, and where focus is left.

/** A request sent and never answered, as axios gives it. */
const lost = () => Object.assign(new Error('Network Error'), { request: {} });
const NOT_THERE = { request: {}, response: { status: 404, data: { error: 'No travel range with id 1' } } };
/** A refusal as axios gives it: the request with its answer. */
const answered = (status, error) => ({ request: {}, response: { status, data: { error } } });
const TAKEN = answered(400, 'Those days are taken.');
const OTHER = { startDate: '2026-11-24', endDate: '2026-11-25' };

/** Presses a button as a reader does, focus on it, then drops focus as a browser does when it is disabled. */
function pressAndDrop(id) {
  byId(id).focus();
  pressId(id);
  document.activeElement.blur();
}

async function openEditor(id = 1) {
  await mount();
  openRow(id);
  pressId('travel-panel-edit');
}

pinViewWorld();
beforeEach(() => useIsSplitLayout.mockReturnValue(true));

describe('two adds refused after the reader has left', () => {
  it('says both on return', async () => {
    const view = await mount();
    const bar = held(addTravelDay);
    draftDays();
    pressId('travel-draft-add');
    const panel = held(addTravelDay);
    pressId('travel-day-add-open');
    fillAdd(OTHER);
    pressId('travel-day-add');
    leave(view);
    await settle(() => bar.reject(TAKEN));
    await settle(() => panel.reject(TAKEN));
    await mount();
    expect(allById('travel-notice')).toEqual([
      'Wed 18 Nov → Thu 19 Nov was not added: Those days are taken.',
      'Tue 24 Nov → Wed 25 Nov was not added: Those days are taken.',
    ]);
  });
});

describe('focus after a refused add or save', () => {
  it.each([
    ['names no field', answered(500), 'travel-day-add'],
    ['names the end date', answered(400, 'endDate must not be before startDate'), 'travel-day-end'],
  ])('goes, when the message %s, to what it is about', async (_label, refusal, target) => {
    await mount();
    const request = held(addTravelDay);
    pressId('travel-day-add-open');
    fillAdd();
    pressAndDrop('travel-day-add');
    await settle(() => request.reject(refusal));
    expect(byId(target)).toHaveFocus();
  });

  it.each([
    ['names no field', answered(500), 'travel-edit-save'],
    ['names the start date', answered(400, 'startDate and endDate are required'), 'travel-edit-start'],
    ['names the note', answered(400, 'note must be at most 200 characters'), 'travel-edit-note'],
  ])('after a refused save that %s', async (_label, refusal, target) => {
    await openEditor();
    const request = held(updateTravelDay);
    pressAndDrop('travel-edit-save');
    await settle(() => request.reject(refusal));
    expect(byId(target)).toHaveFocus();
  });

  it('is left alone after a press elsewhere while the save was out', async () => {
    await openEditor();
    const request = held(updateTravelDay);
    pressAndDrop('travel-edit-save');
    fireEvent.pointerDown(document.body);
    await settle(() => request.reject(answered(500)));
    expect(document.body).toHaveFocus();
  });

  it('goes without scrolling', async () => {
    await openEditor();
    const request = held(updateTravelDay);
    pressAndDrop('travel-edit-save');
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    await settle(() => request.reject(answered(500)));
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    focus.mockRestore();
  });

  it('stays where the reader moved it', async () => {
    await openEditor();
    const request = held(updateTravelDay);
    pressAndDrop('travel-edit-save');
    byId('travel-day-add-open').focus();
    await settle(() => request.reject(answered(500)));
    expect(byId('travel-day-add-open')).toHaveFocus();
  });
});

describe('a write that had no answer', () => {
  let current;
  const mounted = async () => { current = await mount(); };
  it.each([
    ['the Add panel', () => { pressId('travel-day-add-open'); fillAdd(); pressId('travel-day-add'); }, 'travel-add-error'],
    ['the draft bar', () => { draftDays(); pressId('travel-draft-add'); }, 'travel-draft-error'],
  ])('from %s says it may have been added, and reads the list again', async (_label, add, where) => {
    await mount();
    const request = held(addTravelDay);
    add();
    fetchTravelDays.mockClear();
    await settle(() => request.reject(lost()));
    expect(byId(where)).toHaveTextContent(UNANSWERED_ADD);
    expect(fetchTravelDays).toHaveBeenCalledTimes(1);
  });

  it('from a save says it may have been saved, and reads the list again', async () => {
    await openEditor();
    const request = held(updateTravelDay);
    pressId('travel-edit-save');
    fetchTravelDays.mockClear();
    await settle(() => request.reject(lost()));
    expect(byId('travel-edit-error').textContent).toBe(UNANSWERED_SAVE);
    expect(fetchTravelDays).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an add', async () => {
      await mounted();
      const request = held(addTravelDay);
      draftDays();
      pressId('travel-draft-add');
      return request;
    }, `Wed 18 Nov → Thu 19 Nov: ${UNANSWERED_ADD}`],
    ['a panel add', async () => {
      await mounted();
      const request = held(addTravelDay);
      pressId('travel-day-add-open');
      fillAdd();
      pressId('travel-day-add');
      return request;
    }, `Wed 18 Nov → Thu 19 Nov: ${UNANSWERED_ADD}`],
    ['a save', async () => {
      await mounted();
      openRow(1);
      pressId('travel-panel-edit');
      const request = held(updateTravelDay);
      pressId('travel-edit-save');
      return request;
    }, `Changes to Wed 4 Nov → Fri 6 Nov: ${UNANSWERED_SAVE}`],
  ])('does not say %s left behind was not made', async (_label, send, said) => {
    const request = await send();
    leave(current);
    await settle(() => request.reject(lost()));
    await mount();
    expect(allById('travel-notice')).toEqual([said]);
  });
});

describe('a range removed elsewhere', () => {
  const GONE = 'Wed 4 Nov → Fri 6 Nov has gone: it had already been removed.';

  it.each([
    ['Remove', async () => { await mount(); openRow(1); return [held(deleteTravelDay), 'travel-day-delete-1']; }],
    ['Save', async () => { await openEditor(); return [held(updateTravelDay), 'travel-edit-save']; }],
  ])('is said to have gone when %s finds it so, and the list is read again', async (_label, ready) => {
    const [request, button] = await ready();
    pressId(button);
    // The read fails, so only the 404 can have taken the row away.
    fetchTravelDays.mockClear().mockRejectedValue(new Error('down'));
    await settle(() => request.reject(NOT_THERE));
    expect(allById('travel-notice')).toEqual([GONE]);
    expect(screen.queryByTestId('travel-days-row-1')).toBeNull();
    expect(screen.queryByTestId('travel-panel-title')).toBeNull();
    expect(fetchTravelDays).toHaveBeenCalledTimes(1);
  });

  it('stops being said at the next Add', async () => {
    await mount([LONDON, SINGLE, MADE]);
    const request = held(deleteTravelDay);
    openRow(1);
    pressId('travel-day-delete-1');
    await settle(() => request.reject(NOT_THERE));
    fireEvent.click(byId('travel-day-add-open'));
    expect(screen.queryByTestId('travel-notice')).toBeNull();
  });
});

describe('a removal that had no answer', () => {
  it('says it may have been removed, and reads the list again', async () => {
    await mount();
    const request = held(deleteTravelDay);
    openRow(1);
    pressId('travel-day-delete-1');
    fetchTravelDays.mockClear();
    await settle(() => request.reject(lost()));
    expect(byId('travel-remove-error').textContent).toBe(UNANSWERED_REMOVE);
    expect(fetchTravelDays).toHaveBeenCalledTimes(1);
  });

  it('is said the same way in the list, and dismissed there', async () => {
    await mount();
    const request = held(deleteTravelDay);
    openRow(1);
    pressId('travel-day-delete-1');
    openRow(2);
    await settle(() => request.reject(lost()));
    expect(allById('travel-notice')).toEqual([`Wed 4 Nov → Fri 6 Nov: ${UNANSWERED_REMOVE}`]);
    pressId('travel-notice-dismiss');
    expect(screen.queryByTestId('travel-notice')).toBeNull();
  });
});

describe('dismissing one of two refused adds', () => {
  it('leaves the other', async () => {
    const view = await mount();
    const bar = held(addTravelDay);
    draftDays();
    pressId('travel-draft-add');
    const panel = held(addTravelDay);
    pressId('travel-day-add-open');
    fillAdd(OTHER);
    pressId('travel-day-add');
    leave(view);
    await settle(() => bar.reject(TAKEN));
    await settle(() => panel.reject(TAKEN));
    await mount();
    fireEvent.click(screen.getAllByTestId('travel-notice-dismiss')[0]);
    expect(allById('travel-notice')).toEqual(['Tue 24 Nov → Wed 25 Nov was not added: Those days are taken.']);
  });
});

describe('after an add whose answer was lost had been made', () => {
  it('moves focus from the disabled Add range to Clear', async () => {
    await mount();
    const request = held(addTravelDay);
    draftDays();
    byId('travel-draft-add').focus();
    pressId('travel-draft-add');
    fetchTravelDays.mockResolvedValue([LONDON, SINGLE, MADE]);
    await settle(() => request.reject(lost()));
    expect(byId('travel-draft-add')).toBeDisabled();
    expect(byId('travel-draft-clear')).toHaveFocus();
  });
});

describe('a removal with no answer that had been made', () => {
  it('is still said, by its days, once the range has gone from the list', async () => {
    await mount();
    const request = held(deleteTravelDay);
    openRow(1);
    pressId('travel-day-delete-1');
    fetchTravelDays.mockResolvedValue([SINGLE]);
    await settle(() => request.reject(answered(503)));
    expect(screen.queryByTestId('travel-days-row-1')).toBeNull();
    expect(allById('travel-notice')).toEqual([`Wed 4 Nov → Fri 6 Nov: ${UNANSWERED_REMOVE}`]);
  });
});

describe('two adds with the same first day', () => {
  const LONGER = { startDate: MADE.startDate, endDate: '2026-11-21' };

  it('are both said, and one dismissed leaves the other', async () => {
    const view = await mount();
    const bar = held(addTravelDay);
    draftDays();
    pressId('travel-draft-add');
    const panel = held(addTravelDay);
    pressId('travel-day-add-open');
    fillAdd(LONGER);
    pressId('travel-day-add');
    leave(view);
    await settle(() => bar.reject(TAKEN));
    await settle(() => panel.reject(TAKEN));
    await mount();
    expect(allById('travel-notice')).toHaveLength(2);
    fireEvent.click(screen.getAllByTestId('travel-notice-dismiss')[0]);
    expect(allById('travel-notice')).toEqual(['Wed 18 Nov → Sat 21 Nov was not added: Those days are taken.']);
  });
});

describe('Save after a lost save', () => {
  it('is held until the list has been read', async () => {
    await openEditor();
    const request = held(updateTravelDay);
    pressId('travel-edit-save');
    const read = held(fetchTravelDays);
    await settle(() => request.reject(lost()));
    expect(byId('travel-edit-save')).toHaveAttribute('aria-disabled', 'true');
    await settle(() => read.resolve([LONDON, SINGLE]));
    expect(byId('travel-edit-save')).not.toHaveAttribute('aria-disabled');
  });
});

describe('sending an add while an earlier one has just been refused', () => {
  /** A screen whose bar add is still out, left and opened again. */
  async function leftWithABarAddOut() {
    const view = await mount();
    const request = held(addTravelDay);
    draftDays();
    pressId('travel-draft-add');
    leave(view);
    await mount();
    return request;
  }
  const FIRST = 'Wed 18 Nov → Thu 19 Nov was not added: Those days are taken.';

  it('from the Add panel leaves that refusal for other days', async () => {
    const first = await leftWithABarAddOut();
    pressId('travel-day-add-open');
    await settle(() => first.reject(TAKEN));
    held(addTravelDay);
    fillAdd(OTHER);
    pressId('travel-day-add');
    expect(allById('travel-notice')).toEqual([FIRST]);
  });

  it('from the calendar bar leaves that refusal for other days', async () => {
    const first = await leftWithABarAddOut();
    tap(OTHER.startDate);
    tap(OTHER.endDate);
    await settle(() => first.reject(TAKEN));
    held(addTravelDay);
    pressId('travel-draft-add');
    expect(allById('travel-notice')).toEqual([FIRST]);
  });
});

describe('a removal with no answer, its panel still open', () => {
  it('is said once, in the panel', async () => {
    await mount();
    const request = held(deleteTravelDay);
    openRow(1);
    pressId('travel-day-delete-1');
    await settle(() => request.reject(lost()));
    expect(byId('travel-remove-error').textContent).toBe(UNANSWERED_REMOVE);
    expect(screen.queryByTestId('travel-notice')).toBeNull();
  });
});

describe('the bar, when its days prove taken and focus was not on Add range', () => {
  it('leaves focus where it is', async () => {
    await mount();
    const request = held(addTravelDay);
    draftDays();
    pressId('travel-draft-add');
    fetchTravelDays.mockResolvedValue([LONDON, SINGLE, MADE]);
    await settle(() => request.reject(lost()));
    expect(byId('travel-draft-add')).toBeDisabled();
    expect(byId('travel-draft-clear')).not.toHaveFocus();
  });
});
