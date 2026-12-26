import { screen, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cursorIso, grid, monthHeading, tap } from './travelCalendarHarness.jsx';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';
import { useIsMobile } from '../hooks/useIsMobile.js';
import * as kit from './travelViewKit.jsx';

const {
  LONDON, MADE, SINGLE, addTravelDay, allById, byId, comeBack, deleteTravelDay, escape, fetchTravelDays, fillAdd,
  held, leave, mount, openRow, pinViewWorld, pressId, settle, updateTravelDay,
} = kit;

vi.mock('../api/travelDayApi', () => import('./travelDayApiStub.js'));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn() }));

// Where focus goes, which month shows, and what the panel is called, on each way in and out.

pinViewWorld();
beforeEach(() => {
  useIsSplitLayout.mockReturnValue(true);
  useIsMobile.mockReturnValue(false);
});

const DEC = { id: 4, startDate: '2026-12-07', endDate: '2026-12-09', note: null };
const goTo = (hash) => act(async () => { window.location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')); });
const onDay = async (iso) => {
  await waitFor(() => expect(grid()).toHaveFocus());
  expect(cursorIso()).toBe(iso);
};

describe('closing a panel a calendar day opened', () => {
  it.each([
    ['×', () => pressId('travel-panel-close')],
    ['Escape', () => escape()],
    ['the scrim', () => pressId('travel-split-scrim')],
    ['Back to the bare tab', () => goTo('#manage/traveldays')],
  ])('puts focus back on that day after %s', async (_, way) => {
    await mount();
    tap('2026-11-05');
    await way();
    await onDay('2026-11-05');
  });

  it('keeps that day after Back or Forward shows another range in the meantime', async () => {
    await mount();
    tap('2026-11-05');
    await goTo('#manage/traveldays/2');
    escape();
    await onDay('2026-11-05');
  });

  it('keeps that day after a removal closes the panel', async () => {
    await mount();
    deleteTravelDay.mockResolvedValue();
    fetchTravelDays.mockResolvedValue([SINGLE]);
    tap('2026-11-05');
    await settle(() => pressId('travel-day-delete-1'));
    await onDay('2026-11-05');
  });

  it('keeps that day through the editor and out again', async () => {
    await mount();
    tap('2026-11-05');
    pressId('travel-panel-edit');
    escape();
    escape();
    await onDay('2026-11-05');
  });

  it('returns to it again on a second open and close', async () => {
    await mount();
    tap('2026-11-05');
    escape();
    await onDay('2026-11-05');
    tap('2026-11-10');
    escape();
    await onDay('2026-11-10');
  });

  it.each([
    ['a row is opened', () => openRow(2)],
    ['Add is opened', () => pressId('travel-day-add-open')],
  ])('forgets the day when %s', async (_, way) => {
    await mount();
    tap('2026-11-05');
    way();
    escape();
    expect(screen.queryByTestId('travel-panel')).not.toBeInTheDocument();
    expect(grid()).not.toHaveFocus();
  });

  it('does not move focus to the calendar when a row opened the panel', async () => {
    await mount();
    openRow(1);
    pressId('travel-panel-close');
    await waitFor(() => expect(byId('travel-days-row-1')).toHaveFocus());
    expect(grid()).not.toHaveFocus();
  });
});

describe('the month shown', () => {
  it('follows Back and Forward to a range in another month, and again after a cell press', async () => {
    await mount([LONDON, DEC]);
    await goTo('#manage/traveldays/4');
    expect(monthHeading()).toBe('December 2026');
    pressId('travel-calendar-prev');
    tap('2026-11-05');
    expect(monthHeading()).toBe('November 2026');
    await goTo('#manage/traveldays/4');
    expect(monthHeading()).toBe('December 2026');
    pressId('travel-calendar-prev');
    await goTo('#manage/traveldays/1');
    expect(monthHeading()).toBe('November 2026');
  });

  it('moves again on Back to a range a cell first opened', async () => {
    await mount([LONDON, DEC]);
    tap('2026-11-05');
    await goTo('#manage/traveldays/4');
    await goTo('#manage/traveldays/1');
    expect(monthHeading()).toBe('November 2026');
    pressId('travel-calendar-next');
    await goTo('#manage/traveldays/4');
    pressId('travel-calendar-prev');
    pressId('travel-calendar-prev');
    await goTo('#manage/traveldays/1');
    expect(monthHeading()).toBe('November 2026');
  });

  it('is left alone by a press on the range already open', async () => {
    await mount([LONDON, DEC]);
    tap('2026-11-05');
    tap('2026-11-04');
    pressId('travel-calendar-next');
    await goTo('#manage/traveldays/4');
    await goTo('#manage/traveldays/1');
    expect(monthHeading()).toBe('November 2026');
  });

  it('comes back to the open range when its row is pressed again', async () => {
    await mount();
    openRow(1);
    pressId('travel-calendar-next');
    openRow(1);
    expect(monthHeading()).toBe('November 2026');
  });

  it('follows a new range from the Add panel', async () => {
    await mount();
    addTravelDay.mockResolvedValue(DEC);
    fetchTravelDays.mockResolvedValue([LONDON, SINGLE, DEC]);
    pressId('travel-day-add-open');
    fillAdd(DEC);
    await settle(() => pressId('travel-day-add'));
    expect(monthHeading()).toBe('December 2026');
  });
});

describe('what the panel is called', () => {
  const panel = () => byId('travel-split-panel');

  it.each([
    ['desktop', false], ['phone', true],
  ])('names a range, its editor and Add on a %s', async (_, mobile) => {
    useIsMobile.mockReturnValue(mobile);
    await mount();
    openRow(1);
    expect(panel()).toHaveAttribute('aria-label', 'Wed 4 Nov → Fri 6 Nov range');
    if (mobile) expect(byId('travel-split-back')).toHaveAccessibleName('Back to Travel days');
    pressId('travel-panel-edit');
    if (mobile) {
      expect(byId('travel-split-back')).toHaveAccessibleName('Back to Wed 4 Nov → Fri 6 Nov');
      pressId('travel-split-back');
      expect(screen.queryByTestId('travel-edit-form')).not.toBeInTheDocument();
      pressId('travel-split-back');
      expect(screen.queryByTestId('travel-split-panel')).not.toBeInTheDocument();
    } else {
      pressId('travel-edit-cancel');
    }
  });

  it('names Add, and keeps its back label', async () => {
    useIsMobile.mockReturnValue(true);
    await mount();
    pressId('travel-day-add-open');
    expect(panel()).toHaveAttribute('aria-label', 'Add travel days');
    expect(byId('travel-split-back')).toHaveAccessibleName('Back to Travel days');
  });

  it('moves focus to the title on open, on entering the editor, on leaving it and between Add forms', async () => {
    await mount();
    openRow(1);
    await waitFor(() => expect(byId('travel-panel-title')).toHaveFocus());
    pressId('travel-panel-edit');
    await waitFor(() => expect(byId('travel-panel-title')).toHaveFocus());
    pressId('travel-edit-cancel');
    await waitFor(() => expect(byId('travel-panel-title')).toHaveFocus());
    pressId('travel-day-add-open');
    await waitFor(() => expect(byId('travel-panel-title')).toHaveFocus());
    byId('travel-day-start').focus();
    pressId('travel-day-add-open');
    await waitFor(() => expect(byId('travel-panel-title')).toHaveFocus());
  });

  it('keeps the Add fields when the same form is filled again by the calendar', async () => {
    await mount();
    pressId('travel-day-add-open');
    byId('travel-day-note').focus();
    const note = byId('travel-day-note');
    tap('2026-11-24');
    tap('2026-11-25');
    expect(byId('travel-day-note')).toBe(note);
    expect(byId('travel-day-start').value).toBe('2026-11-24');
    expect(byId('travel-day-end').value).toBe('2026-11-25');
  });
});

/** Sends the Add panel's range, leaves the tab, and comes back before it answers. */
async function addOutAndBack() {
    const view = await mount();
    const request = held(addTravelDay);
    pressId('travel-day-add-open');
    fillAdd();
    pressId('travel-day-add');
    leave(view);
    await comeBack([LONDON, SINGLE]);
  return request;
}

describe('answers out of order, and after leaving', () => {
  it('keeps the newer read when the first load answers last', async () => {
    const first = held(fetchTravelDays);
    const second = held(fetchTravelDays);
    const view = mount();
    await settle(() => second.resolve([LONDON, SINGLE]));
    await view;
    await settle(() => first.resolve([LONDON]));
    expect(byId('travel-days-row-2')).toBeInTheDocument();
  });

  it('opens nothing and says nothing when a refused Add answers after the reader has left and come back', async () => {
    const request = await addOutAndBack();
    await settle(() => request.reject(new Error('down')));
    expect(allById('travel-notice')).toEqual(['Wed 18 Nov → Thu 19 Nov was not added: Failed to add travel range']);
    expect(window.location.hash).toBe('#manage/traveldays');
  });

  it('holds the Add button while an earlier view\'s add is out, then lets go once it has been read', async () => {
    const request = await addOutAndBack();
    pressId('travel-day-add-open');
    expect(byId('travel-day-add')).toHaveAttribute('aria-disabled', 'true');
    fetchTravelDays.mockResolvedValue([LONDON, SINGLE, MADE]);
    await settle(() => request.resolve(MADE));
    expect(byId('travel-day-add')).not.toHaveAttribute('aria-disabled');
    expect(window.location.hash).toBe('#manage/traveldays');
  });

  it('holds Remove while an earlier view\'s removal is out', async () => {
    const view = await mount();
    const request = held(deleteTravelDay);
    openRow(1);
    pressId('travel-day-delete-1');
    leave(view);
    await comeBack([LONDON, SINGLE]);
    openRow(1);
    expect(byId('travel-day-delete-1')).toHaveAttribute('aria-disabled', 'true');
    await settle(() => request.reject(new Error('down')));
    expect(byId('travel-day-delete-1')).not.toHaveAttribute('aria-disabled');
  });

  it('holds Save while an earlier view\'s save is out', async () => {
    const view = await mount();
    const request = held(updateTravelDay);
    openRow(1);
    pressId('travel-panel-edit');
    pressId('travel-edit-save');
    leave(view);
    await comeBack([LONDON, SINGLE]);
    openRow(1);
    pressId('travel-panel-edit');
    expect(byId('travel-edit-save')).toHaveAttribute('aria-disabled', 'true');
    await settle(() => request.resolve({}));
    expect(byId('travel-edit-save')).not.toHaveAttribute('aria-disabled');
  });
});

describe('the edges of the read back, the month and the notices', () => {
  const inPanel = () => [...byId('travel-split-panel').querySelectorAll('[data-testid="travel-notice"]')];

  /** A save of London sent by an earlier view, then this one opened. */
  async function earlierSave() {
    const view = await mount();
    const request = held(updateTravelDay);
    openRow(1);
    pressId('travel-panel-edit');
    pressId('travel-edit-save');
    leave(view);
    await comeBack([LONDON, SINGLE]);
    return request;
  }

  it('keeps Save held after that save answers, until the list has been read again', async () => {
    const request = await earlierSave();
    const read = held(fetchTravelDays);
    await settle(() => request.resolve({}));
    openRow(1);
    pressId('travel-panel-edit');
    expect(byId('travel-edit-save')).toHaveAttribute('aria-disabled', 'true');
    await settle(() => read.resolve([LONDON, SINGLE]));
    expect(byId('travel-edit-save')).not.toHaveAttribute('aria-disabled');
  });

  it.each([
    ['before that save answers', 0], ['while the list is being read again', 1],
  ])('reads nothing more, and moves nothing, for a view left %s', async (_, during) => {
    const view = await mount();
    const request = held(updateTravelDay);
    openRow(1);
    pressId('travel-panel-edit');
    pressId('travel-edit-save');
    leave(view);
    const second = await comeBack([LONDON, SINGLE]);
    const read = held(fetchTravelDays);
    const before = fetchTravelDays.mock.calls.length;
    if (during) await settle(() => request.resolve({}));
    leave(second);
    if (!during) await settle(() => request.resolve({}));
    await settle(() => read.resolve([LONDON]));
    // One read is the first view's own, for the save it sent.
    expect(fetchTravelDays).toHaveBeenCalledTimes(before + 1 + during);
    expect(window.location.hash).toBe('#manage/models');
  });

  it('holds only that range', async () => {
    await earlierSave();
    openRow(2);
    pressId('travel-panel-edit');
    expect(byId('travel-edit-save')).not.toHaveAttribute('aria-disabled');
  });

  it('goes to the month a range starts in, not the one it ends in', async () => {
    const across = { id: 5, startDate: '2026-11-28', endDate: '2026-12-02', note: null };
    await mount([LONDON, across]);
    pressId('travel-calendar-next');
    openRow(5);
    await goTo('#manage/traveldays');
    pressId('travel-calendar-next');
    await goTo('#manage/traveldays/5');
    expect(monthHeading()).toBe('November 2026');
  });

  it('forgets the day once focus has been put back on it', async () => {
    await mount();
    tap('2026-11-05');
    escape();
    await onDay('2026-11-05');
    byId('travel-day-add-open').focus();
    await goTo('#manage/traveldays/2');
    escape();
    expect(screen.queryByTestId('travel-panel')).not.toBeInTheDocument();
    expect(grid()).not.toHaveFocus();
  });

  /** London's removal refused while the single day's panel is open. */
  async function refusedRemoval() {
    await mount();
    const request = held(deleteTravelDay);
    openRow(1);
    pressId('travel-day-delete-1');
    openRow(2);
    await settle(() => request.reject(new Error('down')));
  }

  it('leaves a refusal in the list at the split width', async () => {
    await refusedRemoval();
    expect(allById('travel-notice')).toHaveLength(1);
    expect(inPanel()).toEqual([]);
  });

  it('says it before the panel where the panel covers the list', async () => {
    useIsSplitLayout.mockReturnValue(false);
    await refusedRemoval();
    const [notice] = inPanel();
    expect(notice.compareDocumentPosition(byId('travel-panel')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('says the bar\'s refusal before the others where the panel covers the list', async () => {
    useIsSplitLayout.mockReturnValue(false);
    await mount();
    addTravelDay.mockRejectedValue(new Error('down'));
    deleteTravelDay.mockRejectedValue(new Error('down'));
    tap('2026-11-18');
    tap('2026-11-19');
    await settle(() => pressId('travel-draft-add'));
    openRow(1);
    await settle(() => pressId('travel-day-delete-1'));
    openRow(2);
    expect(inPanel().map((node) => node.textContent))
      .toEqual(['Failed to add travel range', kit.LONDON_REFUSED]);
  });

  it('does not say the bar\'s refusal over an Add panel opened after it', async () => {
    useIsSplitLayout.mockReturnValue(false);
    await mount();
    addTravelDay.mockRejectedValue(new Error('down'));
    tap('2026-11-18');
    tap('2026-11-19');
    await settle(() => pressId('travel-draft-add'));
    pressId('travel-day-add-open');
    expect(allById('travel-notice')).toEqual([]);
  });
});
