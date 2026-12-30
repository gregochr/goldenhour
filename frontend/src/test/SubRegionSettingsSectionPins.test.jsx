import { forgetPendingSave } from '../utils/subRegionSave.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  act, cleanup, fireEvent, render, screen, within,
} from '@testing-library/react';
import SubRegionSettingsSection from '../components/subregions/SubRegionSettingsSection.jsx';
import { getSubRegions, saveSubRegions } from '../api/subRegionApi.js';
import { storageKey } from '../utils/swrCache.js';
import { FIRST_CHOICE, FREE_WEEK, LOCKED_ROOM, OPEN, PRO, makeState } from './subRegionFixtures.js';

let mockIsMobile = false;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockIsMobile }));
vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn(), saveSubRegions: vi.fn() }));

const SAVE_WORDS = "Couldn't save your sub-regions. Try again.";
const byId = (id) => screen.getByTestId(id);
const gone = (id) => expect(screen.queryByTestId(id)).toBeNull();
const box = (name) => screen.getByRole('checkbox', { name: new RegExp(name) });
const click = (node) => act(async () => { fireEvent.click(node); });
const press = (id) => click(byId(id));
const refusal = (status, data) => ({ response: { status, data } });
const LOCKED_409 = refusal(409, { code: 'SUB_REGIONS_LOCKED', nextChangeOn: '2026-11-25', error: 'locked' });

const NOT_YET_WORDS = "Your sub-regions haven't changed yet. Try again.";

/** A promise the test settles by hand, so it can look while a request is out. */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

async function draw(state, props = {}) {
  getSubRegions.mockResolvedValueOnce(state);
  const view = render(<SubRegionSettingsSection userRole="LITE_USER" {...props} />);
  await act(async () => {});
  return view;
}

/** Swaps Newcastle for Keswick, which from OPEN needs a confirmation. */
async function swap() {
  await press('sub-regions-open');
  await click(box('Newcastle'));
  await click(screen.getByRole('button', { name: /The Lake District/ }));
  await click(box('Keswick'));
}

/** Opens the picker and adds Berwick, a change that needs no confirmation in the free week. */
async function addBerwick() {
  await press('sub-regions-open');
  await click(box('Berwick'));
}

beforeEach(() => {
  vi.clearAllMocks();
  getSubRegions.mockReset();
  // Several tests leave a save unanswered on purpose; the next one must not wait for it.
  forgetPendingSave();
  mockIsMobile = false;
  localStorage.clear();
});

describe('focus goes back to the opener', () => {
  it('after a save from the inline picker, on the new Change button', async () => {
    await draw(FREE_WEEK);
    await addBerwick();
    saveSubRegions.mockResolvedValue(FREE_WEEK);

    await press('sub-regions-save');

    expect(byId('sub-regions-open')).toHaveFocus();
  });

  it('as soon as a 409 closes the picker, while the fresh read is still out', async () => {
    await draw(FREE_WEEK);
    await addBerwick();
    saveSubRegions.mockRejectedValue(LOCKED_409);
    getSubRegions.mockReturnValueOnce(deferred().promise);

    await press('sub-regions-save');

    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(byId('sub-regions-open')).toHaveFocus();
  });

  it('after the phone sheet is cancelled', async () => {
    mockIsMobile = true;
    await draw(FREE_WEEK);
    await addBerwick();

    await press('sub-regions-cancel');

    gone('bottom-sheet');
    expect(byId('sub-regions-open')).toHaveFocus();
  });

  it('but not after any other failure, which leaves the picker open', async () => {
    await draw(FREE_WEEK);
    await addBerwick();
    saveSubRegions.mockRejectedValue(refusal(500));

    await press('sub-regions-save');

    gone('sub-regions-open');
    expect(box('Berwick')).toBeChecked();
  });
});

describe('the save path', () => {
  it('sends one PUT while busy, and says Saving on a button that stays in place', async () => {
    await draw(FREE_WEEK);
    await addBerwick();
    const put = deferred();
    saveSubRegions.mockReturnValue(put.promise);
    const button = byId('sub-regions-save');

    await click(button);

    expect(byId('sub-regions-save')).toBe(button);
    expect(button).toHaveTextContent('Saving…');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await click(button);
    expect(saveSubRegions).toHaveBeenCalledTimes(1);
    await act(async () => put.resolve(FREE_WEEK));
    expect(saveSubRegions).toHaveBeenCalledTimes(1);
  });

  it('is usable again after a failure, and the old error goes while the next save is out', async () => {
    await draw(FREE_WEEK);
    await addBerwick();
    saveSubRegions.mockRejectedValueOnce(refusal(500));
    // A 500 is no clear answer, so the picks are read back: nothing was saved.
    getSubRegions.mockResolvedValueOnce(FREE_WEEK);
    await press('sub-regions-save');
    expect(byId('sub-regions-error')).toHaveTextContent(SAVE_WORDS);
    expect(byId('sub-regions-save')).not.toHaveAttribute('aria-disabled');
    saveSubRegions.mockReturnValueOnce(deferred().promise);

    await press('sub-regions-save');

    gone('sub-regions-error');
    expect(saveSubRegions).toHaveBeenCalledTimes(2);
  });

  it('drops the error on Cancel', async () => {
    await draw(FREE_WEEK);
    await addBerwick();
    saveSubRegions.mockRejectedValue(refusal(500));
    await press('sub-regions-save');

    await press('sub-regions-cancel');

    gone('sub-regions-error');
  });

  it('clears the old error when the picker is opened again', async () => {
    await draw(FREE_WEEK);
    await addBerwick();
    saveSubRegions.mockRejectedValue(refusal(409, { error: 'Changed elsewhere' }));
    getSubRegions.mockRejectedValueOnce(new Error('offline'));
    await press('sub-regions-save');
    expect(byId('sub-regions-error')).toHaveTextContent('Changed elsewhere');

    await press('sub-regions-open');

    gone('sub-regions-error');
  });

  // A concurrent change (another tab, an admin) used to throw away what the reader had just ticked.
  const collide = async (state, fresh, change) => {
    await draw(state);
    await change();
    saveSubRegions.mockRejectedValue(refusal(409, { error: 'Changed elsewhere' }));
    getSubRegions.mockReturnValueOnce(fresh);
    await press('sub-regions-save');
  };

  it('keeps the reader\'s picks after a 409 that is not the lock, and says to save again', async () => {
    await collide(FREE_WEEK, Promise.resolve(FREE_WEEK), addBerwick);

    expect(byId('sub-regions-error'))
      .toHaveTextContent('Your sub-regions were changed elsewhere. Check your picks and save again.');
    expect(box('Berwick')).toBeChecked();
  });

  it.each([
    ['the picks no longer fit the limit', FREE_WEEK, makeState({ limit: 1 }), addBerwick],
    ['the other save made the same picks', FREE_WEEK, makeState({ picks: [12, 13, 10] }), addBerwick],
    ['it was a first choice', FIRST_CHOICE, FREE_WEEK, async () => {}],
  ])('closes on the server sentence, focus on Change, when %s', async (_why, state, fresh, change) => {
    await collide(state, Promise.resolve(fresh), change);

    expect(byId('sub-regions-error')).toHaveTextContent('Changed elsewhere');
    expect(byId('sub-regions-open')).toHaveFocus();
  });

  it('holds the controls while the picks are read after a 409', async () => {
    const read = deferred();
    await collide(FREE_WEEK, read.promise, addBerwick);

    expect(byId('sub-regions-save')).toHaveAttribute('aria-disabled', 'true');

    await act(async () => read.resolve(FREE_WEEK));
    expect(byId('sub-regions-save')).not.toHaveAttribute('aria-disabled');
  });

  it('keeps the toast timer running through a re-render', async () => {
    await draw(FREE_WEEK);
    await addBerwick();
    saveSubRegions.mockResolvedValue(FREE_WEEK);
    vi.useFakeTimers();
    try {
      await press('sub-regions-save');
      await act(async () => { vi.advanceTimersByTime(3000); });
      await press('sub-regions-open');

      await act(async () => { vi.advanceTimersByTime(2000); });

      gone('sub-region-toast');
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds what the server answered, not what was sent, the next time the picker opens', async () => {
    await draw(FREE_WEEK);
    await addBerwick();
    saveSubRegions.mockResolvedValue(makeState({ picks: [20], status: 'FREE_UNTIL', freeUntil: '2026-11-02' }));
    await press('sub-regions-save');

    await press('sub-regions-open');

    expect(box('Keswick')).toBeChecked();
    expect(byId('sub-regions-save')).toBeDisabled();
  });

  it('a first choice saves, toasts and tells the app, with no Cancel before and focus on Change after', async () => {
    const onSaved = vi.fn();
    await draw(FIRST_CHOICE, { onSaved });
    saveSubRegions.mockResolvedValue(FREE_WEEK);

    await press('sub-regions-save');

    expect(saveSubRegions).toHaveBeenCalledWith([12, 13, 20]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(byId('sub-region-toast')).toBeInTheDocument();
    expect(byId('sub-regions-open')).toHaveFocus();
  });

  it.each([
    ['a 409 that leaves the reader\'s picks to save asks for another press, not a reload',
      refusal(409, { error: 'Changed elsewhere' }), OPEN,
      'Your sub-regions were changed elsewhere. Check your picks and save again.'],
    ['a lock with no date shows the server sentence', refusal(409, { code: 'SUB_REGIONS_LOCKED', error: 'locked' }),
      OPEN, 'locked'],
    ['a lock whose fresh read fails says the day itself', LOCKED_409, null,
      'You can next change these on 25 November.'],
  ])('%s', async (_name, error, answer, words) => {
    await draw(OPEN);
    await swap();
    await press('sub-regions-save');
    saveSubRegions.mockRejectedValue(error);
    if (answer) getSubRegions.mockResolvedValueOnce(answer);
    else getSubRegions.mockRejectedValueOnce(new Error('offline'));

    await press('sub-region-confirm-save');

    gone('sub-region-confirm');
    expect(byId('sub-regions-error')).toHaveTextContent(words);
    expect(getSubRegions).toHaveBeenCalledTimes(2);
  });

  it('a lock whose fresh read answers leaves only the status line, and the draft is the fresh picks', async () => {
    await draw(OPEN);
    await swap();
    await press('sub-regions-save');
    saveSubRegions.mockRejectedValue(LOCKED_409);
    getSubRegions.mockResolvedValueOnce(LOCKED_ROOM);

    await press('sub-region-confirm-save');

    gone('sub-regions-error');
    await press('sub-regions-open');
    expect(box('Alnwick')).toBeChecked();
    expect(box('Newcastle')).toBeChecked();
  });

  it('puts the fresh picks into a picker reopened while that read was out', async () => {
    await draw(FREE_WEEK);
    await addBerwick();
    saveSubRegions.mockRejectedValue(LOCKED_409);
    const read = deferred();
    getSubRegions.mockReturnValueOnce(read.promise);
    await press('sub-regions-save');
    await press('sub-regions-open');
    expect(box('Alnwick')).toBeChecked();

    await act(async () => read.resolve(makeState({ picks: [20], status: 'LOCKED', nextChangeOn: '2026-11-25' })));

    expect(box('Alnwick')).not.toBeChecked();
    expect(byId('sub-regions-save')).toBeDisabled();
  });
});

describe('the limit and the confirmation', () => {
  it('keeps Save disabled when the same picks are ticked again in another order', async () => {
    await draw(FREE_WEEK);
    await press('sub-regions-open');
    await click(box('Alnwick'));
    await click(box('Alnwick'));

    expect(byId('sub-regions-save')).toBeDisabled();
  });

  it('asks before a removal alone', async () => {
    await draw(OPEN);
    await press('sub-regions-open');
    await click(box('Newcastle'));

    await press('sub-regions-save');

    expect(saveSubRegions).not.toHaveBeenCalled();
    expect(within(byId('sub-region-confirm-changes')).queryByText('Adding')).toBeNull();
    expect(byId('sub-region-confirm-changes')).toHaveTextContent('Newcastle & Durham');
  });

  it('draws the confirmation outside the section, and Escape closes it keeping the edit', async () => {
    const { container } = await draw(OPEN);
    await swap();
    await press('sub-regions-save');
    expect(container.contains(byId('sub-regions-confirm-modal'))).toBe(false);

    await act(async () => { fireEvent.keyDown(document.activeElement, { key: 'Escape' }); });

    gone('sub-regions-confirm-modal');
    expect(box('Keswick')).toBeChecked();
    expect(saveSubRegions).not.toHaveBeenCalled();
  });

  it('stays up saying Saving while the PUT is out, and sends one', async () => {
    await draw(OPEN);
    await swap();
    await press('sub-regions-save');
    saveSubRegions.mockReturnValue(deferred().promise);

    await press('sub-region-confirm-save');
    await press('sub-region-confirm-save');

    expect(byId('sub-region-confirm-save')).toHaveTextContent('Saving…');
    expect(saveSubRegions).toHaveBeenCalledTimes(1);
  });

  it('closes on any other failure, keeping the edit and saying so', async () => {
    await draw(OPEN);
    await swap();
    await press('sub-regions-save');
    saveSubRegions.mockRejectedValue(refusal(500));
    // A 500 is no clear answer, so the picks are read back: nothing was saved.
    getSubRegions.mockResolvedValueOnce(OPEN);

    await press('sub-region-confirm-save');

    gone('sub-region-confirm');
    expect(byId('sub-regions-error')).toHaveTextContent(SAVE_WORDS);
    expect(box('Keswick')).toBeChecked();
  });
});

describe('opened for this section (autoOpen)', () => {
  const original = Element.prototype.scrollIntoView;
  let scrolled;
  beforeEach(() => {
    scrolled = [];
    Element.prototype.scrollIntoView = function scrollIntoView(options) { scrolled.push([this, options]); };
  });
  afterEach(() => { Element.prototype.scrollIntoView = original; });

  it('scrolls the section up once and opens the picker on the held picks; closing is not undone', async () => {
    await draw(FREE_WEEK, { autoOpen: true });

    expect(scrolled).toEqual([[byId('sub-regions-section'), { block: 'start' }]]);
    expect(box('Alnwick')).toBeChecked();
    expect(byId('sub-regions-save')).toBeDisabled();
    await press('sub-regions-cancel');
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(scrolled).toHaveLength(1);
  });

  it('leaves a first choice on the server suggestions', async () => {
    await draw(FIRST_CHOICE, { autoOpen: true });

    expect(box('Alnwick')).toBeChecked();
    expect(byId('sub-regions-save')).toBeEnabled();
    expect(scrolled).toHaveLength(1);
  });

  it('opens nothing for a Pro reader', async () => {
    await draw(PRO, { autoOpen: true });

    expect(screen.queryByTestId('sub-regions-cancel')).toBeNull();
    expect(scrolled).toHaveLength(0);
  });
});

describe('telling Settings it is stacked', () => {
  it('says false again when the section goes away with the phone sheet open', async () => {
    mockIsMobile = true;
    const onStackedChange = vi.fn();
    const { unmount } = await draw(FREE_WEEK, { onStackedChange });
    await press('sub-regions-open');
    expect(onStackedChange).toHaveBeenLastCalledWith(true);

    unmount();

    expect(onStackedChange).toHaveBeenLastCalledWith(false);
  });

  it('does not flap when only the callback changes', async () => {
    mockIsMobile = true;
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = await draw(FREE_WEEK, { onStackedChange: first });
    await press('sub-regions-open');
    first.mockClear();

    rerender(<SubRegionSettingsSection userRole="LITE_USER" onStackedChange={second} />);

    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
  });

  // The app hands this a state setter, which never changes. The component's contract is still that the
  // newest callback is the one told, including when it arrives in the render that opens a dialog.
  it('tells the callback that arrived in the same render as the sheet', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = await draw(FREE_WEEK, { onStackedChange: first });
    await press('sub-regions-open');
    first.mockClear();
    mockIsMobile = true;

    rerender(<SubRegionSettingsSection userRole="LITE_USER" onStackedChange={second} />);

    expect(second.mock.calls).toEqual([[true]]);
    expect(first.mock.calls).toEqual([[false]]);
  });
});

/** Draws an OPEN reader's swap with the confirmation up. */
async function confirmation({ phone = false, props = {} } = {}) {
  mockIsMobile = phone;
  const view = await draw(OPEN, props);
  await swap();
  await press('sub-regions-save');
  return view;
}

/** The phone sheet's Escape, pressed wherever focus is. */
const escape = () => act(async () => { fireEvent.keyDown(document.activeElement, { key: 'Escape' }); });

const heading = () => screen.getByRole('heading', { name: 'Your sub-regions' });

describe('focus after a control goes', () => {
  it.each([['Change', FREE_WEEK], ['View', LOCKED_ROOM]])(
    'opening the inline picker with %s lands on the heading', async (_label, state) => {
      await draw(state);

      await press('sub-regions-open');

      expect(heading()).toHaveFocus();
    },
  );

  it('the phone confirmation takes focus on its title', async () => {
    await confirmation({ phone: true });

    expect(byId('sub-region-confirm-title')).toHaveFocus();
  });

  it('Keep editing on a phone goes back to Save', async () => {
    await confirmation({ phone: true });

    await press('sub-region-confirm-keep');

    expect(byId('sub-regions-save')).toHaveFocus();
  });

  it('a failed save on a phone goes back to Save', async () => {
    await confirmation({ phone: true });
    saveSubRegions.mockRejectedValue(refusal(400));

    await press('sub-region-confirm-save');

    expect(byId('sub-regions-save')).toHaveFocus();
  });
});

describe('Escape on the phone confirmation', () => {
  it('steps back to the picker with the edit kept', async () => {
    await confirmation({ phone: true });

    await escape();

    gone('sub-region-confirm');
    expect(box('Keswick')).toBeChecked();
    expect(box('Newcastle')).not.toBeChecked();
  });
});

describe('while the save is out', () => {
  /** Sends the confirmed swap and leaves it unanswered. */
  async function sendSwap(options) {
    const put = deferred();
    saveSubRegions.mockReturnValue(put.promise);
    await confirmation(options);
    await press('sub-region-confirm-save');
    return put;
  }

  it.each([
    ['Keep editing', () => press('sub-region-confirm-keep')],
    ['Escape', escape],
    ['the backdrop', () => press('sub-regions-confirm-modal-backdrop')],
  ])('%s does not dismiss the desktop confirmation', async (_name, dismiss) => {
    await sendSwap();

    await dismiss();

    expect(byId('sub-region-confirm-save')).toHaveTextContent('Saving…');
    expect(byId('sub-region-confirm-keep')).toHaveAttribute('aria-disabled', 'true');
  });

  it.each([['desktop', false], ['phone', true]])('Cancel is held on %s, and a tick is ignored', async (_w, phone) => {
    mockIsMobile = phone;
    await draw(FREE_WEEK);
    await addBerwick();
    saveSubRegions.mockReturnValue(deferred().promise);
    await press('sub-regions-save');

    await press('sub-regions-cancel');
    await click(box('Alnwick'));

    expect(byId('sub-regions-cancel')).toHaveAttribute('aria-disabled', 'true');
    expect(box('Alnwick')).toBeChecked();
  });

  it('closing the phone sheet holds the button that would start a new edit, until the save lands', async () => {
    const put = await sendSwap({ phone: true });

    await press('bottom-sheet-close');
    await press('sub-regions-open');

    gone('bottom-sheet');
    expect(byId('sub-regions-open')).toHaveAttribute('aria-disabled', 'true');
    await act(async () => put.resolve(FREE_WEEK));
    expect(byId('sub-regions-open')).not.toHaveAttribute('aria-disabled');
  });

  it('a window opened again waits for it, then shows what the server holds', async () => {
    const put = await sendSwap();
    cleanup();
    getSubRegions.mockResolvedValueOnce(LOCKED_ROOM);
    render(<SubRegionSettingsSection userRole="LITE_USER" />);
    await act(async () => {});
    expect(getSubRegions).toHaveBeenCalledTimes(1);

    await act(async () => put.resolve(LOCKED_ROOM));

    expect(getSubRegions).toHaveBeenCalledTimes(2);
    expect(byId('sub-regions-status-line')).toHaveTextContent('25 November');
  });
});

describe('a save whose answer is lost', () => {
  const SAVED = makeState({ picks: [12, 20], status: 'LOCKED', nextChangeOn: '2026-11-25' });
  const ELSEWHERE = makeState({ picks: [10], status: 'LOCKED', nextChangeOn: '2026-11-25' });

  /** Confirms the swap (to 12 and 20), loses the answer, and answers the read that follows. */
  async function lose(read, props = {}) {
    await confirmation({ props });
    saveSubRegions.mockRejectedValue(new Error('Network Error'));
    if (read) getSubRegions.mockResolvedValueOnce(read);
    else getSubRegions.mockRejectedValueOnce(new Error('offline'));
    await press('sub-region-confirm-save');
  }

  it('that did save says so, shows the lock, drops the caches and tells the app', async () => {
    const onSaved = vi.fn();
    localStorage.setItem(storageKey('briefing'), '{}');

    await lose(SAVED, { onSaved });

    expect(byId('sub-region-toast')).toHaveTextContent('Sub-regions saved.');
    expect(byId('sub-regions-status-line')).toHaveTextContent('25 November');
    gone('sub-regions-error');
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(storageKey('briefing'))).toBeNull();
  });

  it('that did not save says so and keeps the edit', async () => {
    await lose(OPEN);

    expect(byId('sub-regions-error')).toHaveTextContent(NOT_YET_WORDS);
    expect(box('Keswick')).toBeChecked();
    expect(box('Newcastle')).not.toBeChecked();
  });

  it('over picks changed elsewhere shows what the server holds', async () => {
    await lose(ELSEWHERE);

    expect(box('Berwick')).toBeChecked();
    expect(box('Keswick')).not.toBeChecked();
  });

  it('that cannot be read back does not claim it failed', async () => {
    await lose(null);

    expect(byId('sub-regions-error')).toHaveTextContent("We couldn't check whether your sub-regions saved.");
  });

  it('is not read back after a clear refusal', async () => {
    await confirmation();
    saveSubRegions.mockRejectedValue(refusal(400));

    await press('sub-region-confirm-save');

    expect(getSubRegions).toHaveBeenCalledTimes(1);
  });
});

describe('past UK midnight', () => {
  const TOMORROW = { ...OPEN, nextChangeOnIfSavedToday: '2026-11-26' };
  const title = () => byId('sub-region-confirm-title');
  // 26 October is GMT by then, so UK midnight is 00:00 UTC.
  const toMidnight = () => vi.setSystemTime(new Date('2026-10-27T00:00:10Z'));

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-26T23:59:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('a confirmation left open takes the new day’s date', async () => {
    await confirmation();
    getSubRegions.mockResolvedValueOnce(TOMORROW);

    await act(async () => { await vi.advanceTimersByTimeAsync(90000); });

    expect(title()).toHaveTextContent('26 November');
  });

  it('Save and lock on yesterday’s date shows today’s and saves nothing until pressed again', async () => {
    await confirmation();
    toMidnight();
    getSubRegions.mockResolvedValueOnce(TOMORROW);

    await press('sub-region-confirm-save');

    expect(saveSubRegions).not.toHaveBeenCalled();
    expect(title()).toHaveTextContent('26 November');
    saveSubRegions.mockResolvedValue(FREE_WEEK);
    await press('sub-region-confirm-save');
    expect(saveSubRegions).toHaveBeenCalledTimes(1);
  });

  it('Save reads today’s state before asking, and keeps the edit', async () => {
    await draw(OPEN);
    await swap();
    toMidnight();
    getSubRegions.mockResolvedValueOnce(TOMORROW);

    await press('sub-regions-save');

    expect(title()).toHaveTextContent('26 November');
    expect(byId('sub-region-confirm-changes')).toHaveTextContent('Keswick');
  });

  it.each([['desktop', false], ['phone', true]])('moves focus to the new date on %s', async (_width, phone) => {
    await confirmation({ phone });
    byId('sub-region-confirm-save').focus();
    toMidnight();
    getSubRegions.mockResolvedValueOnce(TOMORROW);

    await press('sub-region-confirm-save');

    expect(byId('sub-region-confirm-title')).toHaveFocus();
  });

  it('starts one read at a time however long it takes', async () => {
    await confirmation();
    slowRead();

    await later(180000);

    expect(getSubRegions).toHaveBeenCalledTimes(2);
  });

  it('is not watched while the save is out', async () => {
    await confirmation();
    saveSubRegions.mockReturnValue(deferred().promise);
    await press('sub-region-confirm-save');

    await later(180000);

    expect(getSubRegions).toHaveBeenCalledTimes(1);
  });

  it('is read as soon as a hidden tab comes back', async () => {
    await confirmation();
    toMidnight();
    getSubRegions.mockResolvedValueOnce(TOMORROW);

    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });

    expect(byId('sub-region-confirm-title')).toHaveTextContent('26 November');
  });

  it('is closed when the new day no longer asks for one', async () => {
    await confirmation();
    getSubRegions.mockResolvedValueOnce(LOCKED_ROOM);

    await later(90000);

    gone('sub-region-confirm');
  });

  it('judges a read it shares with the watch by the edit as it is now', async () => {
    await confirmation();
    toMidnight();
    const read = slowRead();
    await later(30000);
    await press('sub-region-confirm-keep');
    // Newcastle back: what was a swap is now only an addition, which needs no confirmation.
    await click(box('Newcastle'));
    saveSubRegions.mockResolvedValue(TOMORROW);
    await press('sub-regions-save');

    await act(async () => read.resolve(TOMORROW));

    gone('sub-region-confirm');
    expect(saveSubRegions).toHaveBeenCalledTimes(1);
  });

  it('counts a state from the day it was asked for, not the day it arrived', async () => {
    const first = deferred();
    getSubRegions.mockReturnValueOnce(first.promise);
    render(<SubRegionSettingsSection userRole="LITE_USER" />);
    toMidnight();
    await act(async () => first.resolve(OPEN));
    await swap();
    getSubRegions.mockResolvedValueOnce(TOMORROW);

    await press('sub-regions-save');

    expect(getSubRegions).toHaveBeenCalledTimes(2);
  });

  it('counts a saved answer as today’s, so the next press does not read again', async () => {
    await draw(FREE_WEEK);
    await addBerwick();
    saveSubRegions.mockResolvedValue(FREE_WEEK);
    await press('sub-regions-save');
    await addBerwick();

    await press('sub-regions-save');

    expect(saveSubRegions).toHaveBeenCalledTimes(2);
    expect(getSubRegions).toHaveBeenCalledTimes(1);
  });
});

/** A read the test answers by hand. */
function slowRead() {
  const read = deferred();
  getSubRegions.mockReturnValueOnce(read.promise);
  return read;
}

const later = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe('a press that has to read first', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-26T23:59:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  /** An add in the free week, saved after midnight: no confirmation, so the read is all that is in the way. */
  async function pressSaveTomorrow({ phone = false } = {}) {
    mockIsMobile = phone;
    const view = await draw(FREE_WEEK);
    await addBerwick();
    vi.setSystemTime(new Date('2026-10-27T00:00:10Z'));
    const read = slowRead();
    saveSubRegions.mockResolvedValue(FREE_WEEK);
    await press('sub-regions-save');
    return { read, view };
  }

  it('holds Cancel and the ticks, says Saving, and then saves what was pressed', async () => {
    const { read } = await pressSaveTomorrow();

    expect(byId('sub-regions-save')).toHaveTextContent('Saving…');
    await press('sub-regions-cancel');
    await click(box('Alnwick'));
    expect(box('Alnwick')).toBeChecked();
    await act(async () => read.resolve(FREE_WEEK));

    expect(saveSubRegions.mock.calls).toEqual([[[12, 13, 10]]]);
  });

  it('sends one PUT for two presses', async () => {
    const { read } = await pressSaveTomorrow();

    await press('sub-regions-save');
    await act(async () => read.resolve(FREE_WEEK));

    expect(saveSubRegions).toHaveBeenCalledTimes(1);
  });

  it('is dropped when the phone sheet is closed meanwhile', async () => {
    const { read } = await pressSaveTomorrow({ phone: true });

    await press('bottom-sheet-close');
    await act(async () => read.resolve(FREE_WEEK));

    expect(saveSubRegions).not.toHaveBeenCalled();
    gone('sub-region-toast');
    gone('sub-regions-error');
  });

  it('is dropped without a word when the sheet closes under Save and lock', async () => {
    await confirmation({ phone: true });
    vi.setSystemTime(new Date('2026-10-27T00:00:10Z'));
    const read = slowRead();
    await press('sub-region-confirm-save');

    await press('bottom-sheet-close');
    await act(async () => read.resolve(OPEN));

    gone('sub-regions-error');
    expect(saveSubRegions).not.toHaveBeenCalled();
  });

  it('gives up after four seconds, keeps the edit, and takes the answer when it comes', async () => {
    const { read } = await pressSaveTomorrow();
    await later(3999);
    expect(byId('sub-regions-save')).toHaveTextContent('Saving…');

    await later(1);
    expect(byId('sub-regions-error')).toHaveTextContent(SAVE_WORDS);
    expect(box('Berwick')).toBeChecked();
    await act(async () => read.resolve(FREE_WEEK));
    await press('sub-regions-save');

    expect(saveSubRegions.mock.calls).toEqual([[[12, 13, 10]]]);
    expect(getSubRegions).toHaveBeenCalledTimes(2);
  });

  it('is read for again on the next night', async () => {
    const { read } = await pressSaveTomorrow();
    saveSubRegions.mockRejectedValue(refusal(400));
    await act(async () => read.resolve(FREE_WEEK));
    vi.setSystemTime(new Date('2026-10-28T00:00:10Z'));
    getSubRegions.mockResolvedValueOnce(FREE_WEEK);

    await press('sub-regions-save');

    expect(getSubRegions).toHaveBeenCalledTimes(3);
  });

  it('is dropped when Settings goes meanwhile', async () => {
    const { read, view } = await pressSaveTomorrow();

    view.unmount();
    await act(async () => read.resolve(FREE_WEEK));

    expect(saveSubRegions).not.toHaveBeenCalled();
  });

  it('that cannot be made says so on Save and sends nothing', async () => {
    const { read } = await pressSaveTomorrow();

    await act(async () => read.reject(new Error('offline')));

    expect(byId('sub-regions-error')).toHaveTextContent(SAVE_WORDS);
    expect(saveSubRegions).not.toHaveBeenCalled();
  });

  it('that cannot be made closes the confirmation on Save and lock, and sends nothing', async () => {
    await confirmation();
    vi.setSystemTime(new Date('2026-10-27T00:00:10Z'));
    getSubRegions.mockRejectedValueOnce(new Error('offline'));

    await press('sub-region-confirm-save');

    gone('sub-region-confirm');
    expect(byId('sub-regions-error')).toHaveTextContent(SAVE_WORDS);
    expect(saveSubRegions).not.toHaveBeenCalled();
  });
});

describe('an answer that is no refusal', () => {
  const SAVED = makeState({ picks: [12, 20], status: 'LOCKED', nextChangeOn: '2026-11-25' });

  /** Confirms the swap, answers the PUT with {@code status} and leaves the read-back to the caller. */
  async function answerWith(status, { phone = false } = {}) {
    await confirmation({ phone });
    saveSubRegions.mockRejectedValue(refusal(status));
    const read = slowRead();
    await press('sub-region-confirm-save');
    return read;
  }

  it.each([408, 500, 504])('a %i that did save says so', async (status) => {
    const read = await answerWith(status);

    await act(async () => read.resolve(SAVED));

    expect(byId('sub-region-toast')).toHaveTextContent('Sub-regions saved.');
    gone('sub-regions-error');
  });

  it.each([[408, NOT_YET_WORDS], [504, NOT_YET_WORDS], [500, SAVE_WORDS]])(
    'a %i over unchanged picks says "%s"', async (status, words) => {
      const read = await answerWith(status);

      await act(async () => read.resolve(OPEN));

      expect(byId('sub-regions-error')).toHaveTextContent(words);
    },
  );

  it('keeps the confirmation held while the picks are read back', async () => {
    await answerWith(504);

    await press('sub-region-confirm-keep');

    expect(byId('sub-region-confirm-save')).toHaveTextContent('Saving…');
  });

  it('on a phone, over picks changed elsewhere, leaves focus on the sheet when Save cannot take it', async () => {
    const read = await answerWith(504, { phone: true });

    await act(async () => read.resolve(makeState({ picks: [10], status: 'OPEN' })));

    expect(byId('sub-regions-save')).toBeDisabled();
    expect(byId('bottom-sheet')).toHaveFocus();
  });
});

describe('opening on a phone', () => {
  it('leaves focus to the sheet and never asks the heading behind it to take it', async () => {
    mockIsMobile = true;
    await draw(FREE_WEEK);
    // The sheet would take focus back, so only the call itself shows.
    const focus = vi.spyOn(document.getElementById('sub-regions-heading'), 'focus');

    await press('sub-regions-open');

    expect(focus).not.toHaveBeenCalled();
  });
});

describe('a window opened while a save is still unanswered', () => {
  const NOW_HELD = makeState({ picks: [20], status: 'FREE_UNTIL', freeUntil: '2026-11-02' });

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** Leaves a save out, closes the window and opens another, which has {@code answers} to read. */
  async function reopen(...answers) {
    await draw(FREE_WEEK);
    await addBerwick();
    const put = deferred();
    saveSubRegions.mockReturnValue(put.promise);
    await press('sub-regions-save');
    cleanup();
    answers.forEach((answer) => getSubRegions.mockReturnValueOnce(answer));
    render(<SubRegionSettingsSection userRole="LITE_USER" />);
    await act(async () => {});
    return put;
  }

  it('waits five seconds, then draws what the server holds, and keeps an edit begun since', async () => {
    const put = await reopen(Promise.resolve(FREE_WEEK), Promise.resolve(FREE_WEEK));
    await later(4999);
    gone('sub-regions-section');
    await later(1);
    await addBerwick();

    await act(async () => put.resolve(FREE_WEEK));

    expect(getSubRegions).toHaveBeenCalledTimes(3);
    expect(box('Berwick')).toBeChecked();
  });

  it('drops a read that was out when a newer save answered', async () => {
    const stale = deferred();
    const first = await reopen(Promise.resolve(FREE_WEEK), stale.promise);
    await later(5000);
    await addBerwick();
    saveSubRegions.mockResolvedValue(NOW_HELD);
    await act(async () => first.resolve(FREE_WEEK));
    await press('sub-regions-save');

    await act(async () => stale.resolve(FREE_WEEK));
    await press('sub-regions-open');

    expect(box('Keswick')).toBeChecked();
  });

  it('never gives way to the read it began before the save answered', async () => {
    const early = deferred();
    const put = await reopen(early.promise, Promise.resolve(NOW_HELD));
    await later(5000);
    await act(async () => put.resolve(FREE_WEEK));

    await act(async () => early.resolve(FREE_WEEK));
    await press('sub-regions-open');

    expect(box('Keswick')).toBeChecked();
  });
});
