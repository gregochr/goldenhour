import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import SubRegionSettingsSection from '../components/subregions/SubRegionSettingsSection.jsx';
import { getSubRegions, saveSubRegions } from '../api/subRegionApi.js';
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
    getSubRegions.mockResolvedValueOnce(FREE_WEEK);
    await press('sub-regions-save');
    expect(byId('sub-regions-error')).toHaveTextContent('Changed elsewhere');

    await press('sub-regions-open');

    gone('sub-regions-error');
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

  it('a first choice saves, toasts and tells the app, with no Cancel before or focus move after', async () => {
    const onSaved = vi.fn();
    await draw(FIRST_CHOICE, { onSaved });
    saveSubRegions.mockResolvedValue(FREE_WEEK);

    await press('sub-regions-save');

    expect(saveSubRegions).toHaveBeenCalledWith([12, 13, 20]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(byId('sub-region-toast')).toBeInTheDocument();
    expect(byId('sub-regions-open')).not.toHaveFocus();
  });

  it.each([
    ['a 409 that is not the lock shows the server sentence', refusal(409, { error: 'Changed elsewhere' }), OPEN,
      'Changed elsewhere'],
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
