import { screen, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { barText, draftedDays, tap } from './travelCalendarHarness.jsx';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';
import {
  LONDON, MADE, SINGLE, addTravelDay, byId, deleteTravelDay, draftDays, escape, fetchTravelDays, held, leave,
  comeBack, fillAdd, mount, openRow, pinViewWorld, pressId, settle,
} from './travelViewKit.jsx';

vi.mock('../api/travelDayApi', () => import('./travelDayApiStub.js'));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));

// Whether a calendar draft is kept or dropped on each way into and out of the panel.

pinViewWorld();
beforeEach(() => useIsSplitLayout.mockReturnValue(true));

const BAR = 'Wed 18 Nov → Thu 19 Nov · 2 days';
const goTo = (hash) => act(async () => { window.location.hash = hash; window.dispatchEvent(new HashChangeEvent('hashchange')); });
const from = () => byId('travel-day-start').value;
const to = () => byId('travel-day-end').value;

describe('a draft in the bar, with no Add panel', () => {
  it.each([
    ['a row is opened', () => openRow(2), '#manage/traveldays/2'],
    ['an away day is pressed', () => tap('2026-11-10'), '#manage/traveldays/2'],
    ['Back or Forward names a range', () => goTo('#manage/traveldays/1'), '#manage/traveldays/1'],
    ['Back names the bare tab', () => goTo('#manage/traveldays'), '#manage/traveldays'],
    ['a range panel is closed', () => { openRow(2); pressId('travel-panel-close'); }, '#manage/traveldays'],
    ['Escape closes a range panel', () => { openRow(2); escape(); }, '#manage/traveldays'],
  ])('is kept when %s', async (_, way, hash) => {
    await mount();
    draftDays();
    await way();
    expect(barText()).toBe(BAR);
    expect(window.location.hash).toBe(hash);
  });

  it('is kept when another range is removed', async () => {
    await mount();
    draftDays();
    deleteTravelDay.mockResolvedValue();
    fetchTravelDays.mockResolvedValue([LONDON]);
    openRow(2);
    await settle(() => pressId('travel-day-delete-2'));
    expect(barText()).toBe(BAR);
    expect(window.location.hash).toBe('#manage/traveldays');
  });

  it('is consumed into From and To by Add range, from a bare tab or from an open range', async () => {
    await mount();
    draftDays();
    openRow(2);
    pressId('travel-day-add-open');
    expect([from(), to()]).toEqual(['2026-11-18', '2026-11-19']);
    expect(barText()).toBeNull();
    expect(window.location.hash).toBe('#manage/traveldays');
    pressId('travel-add-cancel');
    expect(barText()).toBeNull();
    expect(draftedDays()).toEqual([]);
  });

  it('is gone after leaving for another tab and coming back', async () => {
    const view = await mount();
    draftDays();
    leave(view);
    await comeBack([LONDON, SINGLE]);
    expect(barText()).toBeNull();
    expect(draftedDays()).toEqual([]);
  });
});

/** Opens Add, then taps one free day: a draft of the panel's own, painted and with no bar. */
async function panelDraft() {
  await mount();
  pressId('travel-day-add-open');
  tap('2026-11-24');
  expect(draftedDays()).toEqual(['2026-11-24']);
  expect(barText()).toBeNull();
}

describe('a draft made while Add is open', () => {
  it.each([
    ['a row is opened', () => openRow(2), '#manage/traveldays/2'],
    ['an away day is pressed', () => tap('2026-11-10'), '#manage/traveldays/2'],
    ['Back or Forward names a range', () => goTo('#manage/traveldays/1'), '#manage/traveldays/1'],
    ['the panel is closed with ×', () => pressId('travel-panel-close'), '#manage/traveldays'],
    ['Cancel is pressed', () => pressId('travel-add-cancel'), '#manage/traveldays'],
    ['Escape is pressed', () => escape(), '#manage/traveldays'],
    ['the scrim is pressed', () => pressId('travel-split-scrim'), '#manage/traveldays'],
  ])('is dropped when %s', async (_, way, hash) => {
    await panelDraft();
    await way();
    expect(draftedDays()).toEqual([]);
    expect(barText()).toBeNull();
    expect(window.location.hash).toBe(hash);
  });

  it('is kept, and the panel too, when Back names the bare tab', async () => {
    await panelDraft();
    await goTo('#manage/traveldays');
    expect(draftedDays()).toEqual(['2026-11-24']);
    expect(byId('travel-add-panel')).toBeInTheDocument();
  });

  it('seeds the next Add form when Add range is pressed again', async () => {
    await panelDraft();
    pressId('travel-day-add-open');
    expect([from(), to()]).toEqual(['2026-11-24', '']);
    expect(draftedDays()).toEqual([]);
  });

  it('is gone once the reader has left the tab and come back', async () => {
    const view = await mount();
    pressId('travel-day-add-open');
    tap('2026-11-24');
    leave(view);
    await comeBack([LONDON, SINGLE]);
    expect(draftedDays()).toEqual([]);
    expect(screen.queryByTestId('travel-add-panel')).not.toBeInTheDocument();
  });

  it('gives way to the new range when the Add succeeds', async () => {
    await panelDraft();
    fillAdd({ startDate: '2026-11-24', endDate: '2026-11-25' });
    addTravelDay.mockResolvedValue(MADE);
    fetchTravelDays.mockResolvedValue([LONDON, SINGLE, MADE]);
    await settle(() => pressId('travel-day-add'));
    expect(draftedDays()).toEqual([]);
    expect(window.location.hash).toBe('#manage/traveldays/10');
  });

  it('stays when the Add is refused', async () => {
    await panelDraft();
    fillAdd({ startDate: '2026-11-24', endDate: '2026-11-25' });
    addTravelDay.mockRejectedValue(new Error('down'));
    await settle(() => pressId('travel-day-add'));
    expect(draftedDays()).toEqual(['2026-11-24']);
    expect(byId('travel-add-error')).toHaveTextContent('Failed to add travel range');
    expect([from(), to()]).toEqual(['2026-11-24', '2026-11-25']);
  });
});

describe('the draft the bar has posted', () => {
  /** Posts the bar's draft and opens Add over it. */
  async function sent() {
    await mount();
    const request = held(addTravelDay);
    draftDays();
    pressId('travel-draft-add');
    pressId('travel-day-add-open');
    return request;
  }

  it.each([
    ['a row is opened', () => openRow(2)],
    ['an away day is pressed', () => tap('2026-11-10')],
    ['Back or Forward names a range', () => goTo('#manage/traveldays/1')],
    ['Cancel is pressed', () => pressId('travel-add-cancel')],
    ['Escape is pressed', () => escape()],
  ])('is kept in the bar when %s', async (_, way) => {
    await sent();
    await way();
    expect(barText()).toBe(BAR);
  });

  it('is kept while the panel is open, and the panel starts empty', async () => {
    await sent();
    expect([from(), to()]).toEqual(['', '']);
    expect(draftedDays()).toEqual(['2026-11-18', '2026-11-19']);
  });

  it.each([
    ['nothing was open', async () => {}, '#manage/traveldays/10'],
    ['a range was opened meanwhile', async () => openRow(2), '#manage/traveldays/2'],
    ['Add was opened meanwhile', async () => pressId('travel-day-add-open'), '#manage/traveldays'],
    ['a range was opened and closed', async () => { openRow(2); escape(); }, '#manage/traveldays/10'],
  ])('opens the new range on its month only if %s', async (_, meanwhile, hash) => {
    await mount();
    const request = held(addTravelDay);
    draftDays();
    pressId('travel-draft-add');
    pressId('travel-calendar-next');
    await meanwhile();
    fetchTravelDays.mockResolvedValue([LONDON, SINGLE, MADE]);
    await settle(() => request.resolve(MADE));
    expect(window.location.hash).toBe(hash);
    expect(barText()).toBeNull();
  });

  it('moves the month to the new range it opens', async () => {
    await mount();
    const request = held(addTravelDay);
    draftDays();
    pressId('travel-draft-add');
    pressId('travel-calendar-next');
    fetchTravelDays.mockResolvedValue([LONDON, SINGLE, MADE]);
    await settle(() => request.resolve(MADE));
    expect(byId('travel-calendar-month')).toHaveTextContent('November 2026');
  });

  it('says Adding and holds while out, then lets go', async () => {
    await mount();
    const request = held(addTravelDay);
    draftDays();
    pressId('travel-draft-add');
    expect(byId('travel-draft-add')).toHaveAttribute('aria-disabled', 'true');
    await settle(() => request.reject(new Error('down')));
    expect(byId('travel-draft-add')).not.toHaveAttribute('aria-disabled');
    expect(byId('travel-draft-error')).toHaveTextContent('Failed to add travel range');
  });
});

describe('requests and their order', () => {
  it('reads, writes once, then reads once more', async () => {
    const log = [];
    await mount();
    log.push(['mounted', fetchTravelDays.mock.calls.length]);
    fetchTravelDays.mockImplementation(async () => { log.push(['read']); return [LONDON, SINGLE]; });
    deleteTravelDay.mockImplementation(async (id) => { log.push(['delete', id]); });
    addTravelDay.mockImplementation(async () => { log.push(['add']); return MADE; });
    openRow(1);
    await settle(() => pressId('travel-day-delete-1'));
    draftDays();
    await settle(() => pressId('travel-draft-add'));
    expect(log).toEqual([['mounted', 2], ['delete', 1], ['read'], ['add'], ['read']]);
    expect(fetchTravelDays.mock.calls.every(([options]) => options.includePast === true)).toBe(true);
  });

  it('reads once per save and keeps Save held until that read ends', async () => {
    await mount();
    const read = held(fetchTravelDays);
    const { updateTravelDay } = await import('../api/travelDayApi');
    updateTravelDay.mockResolvedValue({});
    openRow(1);
    pressId('travel-panel-edit');
    await settle(() => pressId('travel-edit-save'));
    pressId('travel-panel-edit');
    expect(byId('travel-edit-save')).toHaveAttribute('aria-disabled', 'true');
    openRow(2);
    pressId('travel-panel-edit');
    expect(byId('travel-edit-save')).not.toHaveAttribute('aria-disabled');
    await settle(() => read.resolve([LONDON, SINGLE]));
    openRow(1);
    pressId('travel-panel-edit');
    expect(byId('travel-edit-save')).not.toHaveAttribute('aria-disabled');
    await waitFor(() => expect(updateTravelDay).toHaveBeenCalledTimes(1));
  });
});
