import { screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { tap } from './travelCalendarHarness.jsx';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';
import {
  LONDON, LONDON_REFUSED, MADE, SINGLE, TAKEN, addTravelDay, allById, byId, deleteTravelDay, draftDays,
  escape, fetchTravelDays, fillAdd, held, leave, mount, openRow, pinViewWorld, pressId, settle,
  updateTravelDay,
} from './travelViewKit.jsx';

vi.mock('../api/travelDayApi', () => import('./travelDayApiStub.js'));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));

// Answers that arrive after the reader has moved on, and what the screen does while one is out.

/** Presses Remove on London and moves to the single day before the answer. */
async function removeLondonThenOpenSingle() {
  await mount();
  const request = held(deleteTravelDay);
  openRow(1);
  pressId('travel-day-delete-1');
  openRow(2);
  return request;
}

/** Sends the draft bar's add, then opens the Add panel over it. */
async function sendDraftThenOpenAdd() {
  await mount();
  const request = held(addTravelDay);
  draftDays();
  pressId('travel-draft-add');
  pressId('travel-day-add-open');
  return request;
}

const inPanel = () => [...byId('travel-split-panel').querySelectorAll('[data-testid="travel-notice"]')]
  .map((node) => node.textContent);

pinViewWorld();
beforeEach(() => useIsSplitLayout.mockReturnValue(true));

describe('an answer after the reader has left', () => {
  it.each([
    ['the Add panel', () => { pressId('travel-day-add-open'); fillAdd(); pressId('travel-day-add'); }],
    ['the draft bar', () => { draftDays(); pressId('travel-draft-add'); }],
  ])('does not pull them back when %s added a range', async (_, add) => {
    const view = await mount();
    const request = held(addTravelDay);
    add();
    leave(view);
    await settle(() => request.resolve(MADE));
    expect(window.location.hash).toBe('#manage/models');
  });

  it('does not rewrite their address when a range was removed', async () => {
    const view = await mount();
    const request = held(deleteTravelDay);
    openRow(1);
    pressId('travel-day-delete-1');
    leave(view);
    await settle(() => request.resolve());
    expect(window.location.hash).toBe('#manage/models');
  });

  it('still opens the new range for a reader who stayed, under StrictMode', async () => {
    await mount();
    addTravelDay.mockResolvedValue(MADE);
    pressId('travel-day-add-open');
    fillAdd();
    fetchTravelDays.mockResolvedValue([LONDON, SINGLE, MADE]);
    await settle(() => pressId('travel-day-add'));
    expect(window.location.hash).toBe('#manage/traveldays/10');
  });
});

describe('a removal still out when another range is opened', () => {
  it('says which range was refused, in its own panel once it is open again, and drops that on the next try', async () => {
    const request = await removeLondonThenOpenSingle();
    await settle(() => request.reject(new Error('down')));
    expect(allById('travel-notice')).toEqual([LONDON_REFUSED]);
    openRow(1);
    expect(byId('travel-remove-error')).toHaveTextContent('Failed to remove travel range');
    expect(allById('travel-notice')).toEqual([]);
    expect(byId('travel-day-delete-1')).not.toHaveAttribute('aria-disabled');
    held(deleteTravelDay);
    pressId('travel-day-delete-1');
    expect(screen.queryByTestId('travel-remove-error')).not.toBeInTheDocument();
    openRow(2);
    expect(allById('travel-notice')).toEqual([]);
  });

  it('lets the other range be closed at once', async () => {
    await removeLondonThenOpenSingle();
    escape();
    expect(screen.queryByTestId('travel-panel')).not.toBeInTheDocument();
  });

  it('shows Remove as busy on going back, and sends nothing more', async () => {
    await removeLondonThenOpenSingle();
    openRow(1);
    const button = byId('travel-day-delete-1');
    expect(button).toHaveTextContent('Removing…');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(deleteTravelDay).toHaveBeenCalledTimes(1);
  });

  it('leaves the other range\'s own save guarded when it answers', async () => {
    const request = await removeLondonThenOpenSingle();
    held(updateTravelDay);
    pressId('travel-panel-edit');
    pressId('travel-edit-save');
    await settle(() => request.resolve());
    escape();
    expect(byId('travel-edit-form')).toBeInTheDocument();
  });
});

describe('where a refusal is said', () => {
  it('announces the banner', async () => {
    const request = await removeLondonThenOpenSingle();
    await settle(() => request.reject(new Error('down')));
    expect(byId('travel-notice').closest('[role="alert"]')).not.toBeNull();
  });

  it('says it above the panel where the panel covers the list, once', async () => {
    useIsSplitLayout.mockReturnValue(false);
    const request = await removeLondonThenOpenSingle();
    await settle(() => request.reject(new Error('down')));
    expect(inPanel()).toEqual([LONDON_REFUSED]);
    expect(allById('travel-notice')).toEqual([LONDON_REFUSED]);
  });

  it('keeps both of two refusals', async () => {
    const first = await removeLondonThenOpenSingle();
    const second = held(deleteTravelDay);
    pressId('travel-day-delete-2');
    escape();
    pressId('travel-day-add-open');
    await settle(() => first.reject(new Error('down')));
    await settle(() => second.reject(new Error('down')));
    expect(allById('travel-notice')).toEqual([LONDON_REFUSED, 'Failed to remove travel range: Tue 10 Nov']);
  });

  it('writes the range as it is now, and nothing once it has gone', async () => {
    const request = await removeLondonThenOpenSingle();
    await settle(() => request.reject(new Error('down')));
    fetchTravelDays.mockResolvedValue([{ ...LONDON, endDate: '2026-11-07' }, SINGLE]);
    updateTravelDay.mockResolvedValue({});
    pressId('travel-panel-edit');
    await settle(() => pressId('travel-edit-save'));
    expect(allById('travel-notice')).toEqual(['Failed to remove travel range: Wed 4 Nov → Sat 7 Nov']);
    fetchTravelDays.mockResolvedValue([SINGLE]);
    pressId('travel-panel-edit');
    await settle(() => pressId('travel-edit-save'));
    expect(allById('travel-notice')).toEqual([]);
  });
});

describe('one removal and another', () => {
  it('leaves the other range\'s Remove and Edit alone', async () => {
    await removeLondonThenOpenSingle();
    expect(byId('travel-day-delete-2')).not.toHaveAttribute('aria-disabled');
    expect(byId('travel-panel-edit')).not.toHaveAttribute('aria-disabled');
  });

  it('keeps the second busy after the first has answered', async () => {
    const first = await removeLondonThenOpenSingle();
    held(deleteTravelDay);
    pressId('travel-day-delete-2');
    escape();
    await settle(() => first.reject(new Error('down')));
    openRow(2);
    expect(byId('travel-day-delete-2')).toHaveAttribute('aria-disabled', 'true');
  });

  it('will not edit a range that is being removed', async () => {
    await removeLondonThenOpenSingle();
    openRow(1);
    expect(byId('travel-panel-edit')).toHaveAttribute('aria-disabled', 'true');
    pressId('travel-panel-edit');
    expect(screen.queryByTestId('travel-edit-form')).not.toBeInTheDocument();
  });
});

describe('the draft bar refused after the Add panel was opened', () => {
  it.each([true, false])('says why in the panel (split %s), then beside the kept dates', async (split) => {
    useIsSplitLayout.mockReturnValue(split);
    const request = await sendDraftThenOpenAdd();
    await settle(() => request.reject(TAKEN));
    expect(byId('travel-add-refused')).toHaveTextContent('Those days are taken.');
    expect(allById('travel-notice')).toEqual([]);
    pressId('travel-add-cancel');
    expect(allById('travel-notice')).toEqual(['Those days are taken.']);
    expect(byId('travel-draft-text')).toHaveTextContent('Wed 18 Nov → Thu 19 Nov · 2 days');
  });

  /** Refused with the panel open, then closed: the banner is showing. */
  async function refusedAndClosed() {
    const request = await sendDraftThenOpenAdd();
    await settle(() => request.reject(TAKEN));
    pressId('travel-add-cancel');
  }

  it.each([
    ['Add is opened', () => { pressId('travel-day-add-open'); pressId('travel-add-cancel'); }],
    ['a new draft is started', () => tap('2026-11-24')],
    ['the bar tries again', () => { held(addTravelDay); pressId('travel-draft-add'); }],
  ])('drops the banner when %s', async (_, act) => {
    await refusedAndClosed();
    act();
    expect(allById('travel-notice')).toEqual([]);
  });

  it('still says why under the bar when the panel\'s own add succeeded first', async () => {
    const request = await sendDraftThenOpenAdd();
    const other = { id: 11, startDate: '2026-11-24', endDate: '2026-11-25', note: null };
    fillAdd(other);
    addTravelDay.mockResolvedValue(other);
    fetchTravelDays.mockResolvedValue([LONDON, SINGLE, other]);
    await settle(() => pressId('travel-day-add'));
    await settle(() => request.reject(TAKEN));
    expect(byId('travel-draft-error')).toHaveTextContent('Those days are taken.');
    expect(byId('travel-draft-text')).toHaveTextContent('Wed 18 Nov → Thu 19 Nov · 2 days');
  });

  it.each([
    ['closes', () => pressId('travel-add-cancel')],
    ['gives way to a range', () => openRow(2)],
  ])('drops a draft of the Add panel\'s own when it %s', async (_, act) => {
    await mount();
    pressId('travel-day-add-open');
    tap('2026-11-24');
    act();
    escape();
    expect(screen.queryByTestId('travel-draft-bar')).not.toBeInTheDocument();
  });
});

describe('focus and size while busy', () => {
  it('keeps Remove one width as its words change', async () => {
    await mount();
    openRow(1);
    expect(byId('travel-day-delete-1')).toHaveClass('min-w-[6.75rem]');
  });

  it('keeps the draft bar\'s Add range focusable while it is out, sending once, and after a refusal', async () => {
    await mount();
    const request = held(addTravelDay);
    draftDays();
    const button = byId('travel-draft-add');
    button.focus();
    fireEvent.click(button);
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(button);
    expect(addTravelDay).toHaveBeenCalledTimes(1);
    await settle(() => request.reject(new Error('down')));
    expect(button).toHaveFocus();
    expect(button).not.toHaveAttribute('aria-disabled');
  });

  it('moves focus to the list heading once the removed range has left the list', async () => {
    await mount();
    deleteTravelDay.mockResolvedValue();
    openRow(1);
    byId('travel-day-delete-1').focus();
    const reload = held(fetchTravelDays);
    await settle(() => pressId('travel-day-delete-1'));
    await settle(() => reload.resolve([SINGLE]));
    expect(screen.queryByTestId('travel-days-row-1')).not.toBeInTheDocument();
    expect(byId('travel-heading')).toHaveFocus();
  });
});

describe('dismissing a refusal', () => {
  const dismiss = () => screen.getByRole('button', { name: /^Dismiss the message about / });

  it.each([
    ['a removal left behind', true, async () => {
      const request = await removeLondonThenOpenSingle();
      await settle(() => request.reject(new Error('down')));
    }],
    ['an add from the panel left behind', true, async () => {
      await mount();
      const request = held(addTravelDay);
      pressId('travel-day-add-open');
      fillAdd();
      pressId('travel-day-add');
      openRow(2);
      await settle(() => request.reject(new Error('down')));
    }],
    ['the draft bar\'s, refused under an Add form since closed', true, async () => {
      const request = await sendDraftThenOpenAdd();
      await settle(() => request.reject(new Error('down')));
      escape();
    }],
    ['the draft bar\'s own, under the panel', false, async () => {
      await mount();
      addTravelDay.mockRejectedValue(new Error('down'));
      draftDays();
      await settle(() => pressId('travel-draft-add'));
      openRow(1);
    }],
  ])('drops %s for good', async (_, split, arrange) => {
    useIsSplitLayout.mockReturnValue(split);
    await arrange();
    expect(allById('travel-notice')).toHaveLength(1);
    fireEvent.click(dismiss());
    expect(allById('travel-notice')).toEqual([]);
    openRow(1);
    expect(screen.queryByTestId('travel-remove-error')).not.toBeInTheDocument();
    escape();
    expect(allById('travel-notice')).toEqual([]);
  });
});
