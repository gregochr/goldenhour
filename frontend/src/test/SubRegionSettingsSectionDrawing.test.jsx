import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import SubRegionSettingsSection from '../components/subregions/SubRegionSettingsSection.jsx';
import { getSubRegions, saveSubRegions } from '../api/subRegionApi.js';
import { forgetPendingSave } from '../utils/subRegionSave.js';
import {
  FIRST_CHOICE, FREE_WEEK, LOCKED_FULL, LOCKED_ROOM, OPEN, OVER_LIMIT, PRO, makeState,
} from './subRegionFixtures.js';
import { sectionIsDrawn } from '../utils/subRegionFacts.js';

let mockIsMobile = false;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockIsMobile }));
vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn(), saveSubRegions: vi.fn() }));

const byId = (id) => screen.getByTestId(id);
const gone = (id) => expect(screen.queryByTestId(id)).toBeNull();
const box = (name) => screen.getByRole('checkbox', { name: new RegExp(name) });
const press = (id) => act(async () => { fireEvent.click(byId(id)); });
const tick = (name) => act(async () => { fireEvent.click(box(name)); });
const testIds = (node) => Array.from(node.children, (c) => c.dataset.testid ?? c.tagName);
const tags = (node) => Array.from(node.children, (c) => c.tagName);
const out = () => new Promise(() => {});

async function draw(state) {
  getSubRegions.mockResolvedValueOnce(state);
  const view = render(<SubRegionSettingsSection userRole="LITE_USER" />);
  await act(async () => {});
  return view;
}

/** Draws the state and presses the button that opens its picker. */
async function drawOpen(state, { phone = false } = {}) {
  mockIsMobile = phone;
  const view = await draw(state);
  await press('sub-regions-open');
  return view;
}

/** The section's polite live region. */
const liveRegion = () => byId('sub-regions-section').querySelector(':scope > [aria-live="polite"]');

/** Re-draws after the screen crosses the phone width. */
async function crossTo(view, isMobile) {
  mockIsMobile = isMobile;
  await act(async () => { view.rerender(<SubRegionSettingsSection userRole="LITE_USER" />); });
}

beforeEach(() => {
  vi.clearAllMocks();
  getSubRegions.mockReset();
  // Several tests leave a save unanswered on purpose; the next one must not wait for it.
  forgetPendingSave();
  mockIsMobile = false;
  localStorage.clear();
});

describe('the Pro line', () => {
  it('is a heading and the guide door over one paragraph', async () => {
    await draw(PRO);

    const section = byId('sub-regions-section');
    expect(tags(section)).toEqual(['DIV', 'P']);
    expect(tags(section.firstElementChild)).toEqual(['H3', 'BUTTON']);
    expect(section.querySelector('h3')).not.toHaveAttribute('id');
  });
});

describe('the parts of the section, in order', () => {
  it('header, picks, the live line and the toast, with the toast outside the section', async () => {
    await draw(FREE_WEEK);

    expect(testIds(byId('sub-regions-section'))).toEqual(['DIV', 'sub-regions-picks', 'DIV']);
    expect(document.body.lastElementChild).toBe(byId('sub-region-toast-region'));
  });

  it('header, live line and inline picker while open, with the picks gone', async () => {
    await draw(FREE_WEEK);
    await press('sub-regions-open');

    expect(testIds(byId('sub-regions-section'))).toEqual(['DIV', 'DIV', 'sub-regions-inline']);
  });

  it('draws one row of picks for each region, with its names joined', async () => {
    await draw(LOCKED_FULL);

    const rows = Array.from(byId('sub-regions-picks').children, (row) => [
      row.querySelector('dt').textContent, row.querySelector('dd').textContent,
    ]);
    expect(rows).toEqual([
      ['Northumberland & Tyneside', 'Alnwick & the Coquet Coast, Newcastle & Durham'],
      ['The Lake District', 'Keswick & Borrowdale'],
    ]);
  });

  it('leaves Done as the only header button while a locked picker is open, with no row under it', async () => {
    await draw(LOCKED_FULL);
    await press('sub-regions-open');

    expect(testIds(byId('sub-regions-section').firstElementChild)).toEqual(['DIV', 'sub-regions-close']);
    expect(testIds(byId('sub-regions-inline'))).toEqual(['sub-regions-picker']);
  });

  it('keeps the opener as the same node while the phone sheet is open over it', async () => {
    mockIsMobile = true;
    await draw(FREE_WEEK);
    const opener = byId('sub-regions-open');
    await press('sub-regions-open');

    expect(byId('sub-regions-open')).toBe(opener);
  });
});

describe('the save buttons', () => {
  it('are Cancel then Save, in a row under the picker', async () => {
    await draw(FREE_WEEK);
    await press('sub-regions-open');

    const row = byId('sub-regions-inline').lastElementChild;
    expect(testIds(row)).toEqual(['sub-regions-cancel', 'sub-regions-save']);
    expect(row).toHaveClass('justify-end');
  });

  it('are Save alone for a first choice on a phone', async () => {
    mockIsMobile = true;
    await draw(FIRST_CHOICE);

    expect(testIds(byId('sub-regions-inline').lastElementChild)).toEqual(['sub-regions-save']);
  });
});

describe('the two inline slots', () => {
  it('give a first choice a new picker across the phone width, holding the same draft', async () => {
    const view = await draw(FIRST_CHOICE);
    await tick('Newcastle');
    const picker = byId('sub-regions-picker');

    await crossTo(view, true);

    expect(byId('sub-regions-picker')).not.toBe(picker);
    expect(box('Newcastle')).not.toBeChecked();
  });

  it('keep the picker node while the save is out', async () => {
    await draw(FIRST_CHOICE);
    saveSubRegions.mockReturnValue(out());
    const picker = byId('sub-regions-picker');

    await press('sub-regions-save');

    expect(byId('sub-regions-picker')).toBe(picker);
  });
});

describe('the phone sheet', () => {
  const askToConfirm = async () => {
    mockIsMobile = true;
    await draw(OPEN);
    await press('sub-regions-open');
    await tick('Newcastle');
  };

  it('pins the count in its header, not in the picker', async () => {
    await askToConfirm();

    expect(byId('bottom-sheet-header')).toContainElement(byId('sub-regions-sheet-count'));
    gone('sub-regions-picker-count');
  });

  it('is the same sheet through the confirmation and Keep editing', async () => {
    await askToConfirm();
    const sheet = byId('bottom-sheet');

    await press('sub-regions-save');
    expect(byId('bottom-sheet')).toBe(sheet);
    gone('sub-regions-sheet-header');
    await press('sub-region-confirm-keep');

    expect(byId('bottom-sheet')).toBe(sheet);
    expect(byId('sub-regions-sheet-footer')).toBeInTheDocument();
  });

  it('shows a refusal in the sheet, above the picker, and not in the section', async () => {
    await askToConfirm();
    saveSubRegions.mockRejectedValue({ response: { status: 500 } });
    await press('sub-regions-save');

    await press('sub-region-confirm-save');

    expect(testIds(byId('sub-regions-sheet'))).toEqual(['DIV', 'sub-regions-picker']);
    expect(byId('sub-regions-sheet').firstElementChild).toHaveAttribute('role', 'alert');
    gone('sub-regions-error');
  });
});

describe('the desktop confirmation', () => {
  it('is a dialog on the body with side-by-side buttons', async () => {
    await draw(OPEN);
    await press('sub-regions-open');
    await tick('Newcastle');

    await press('sub-regions-save');

    expect(byId('sub-regions-confirm-modal').closest('body > *')).not.toContainElement(byId('sub-regions-section'));
    expect(byId('sub-region-confirm-save').parentElement).toHaveClass('justify-end');
    expect(byId('sub-region-confirm-changes')).toHaveTextContent('Newcastle & Durham');
  });
});

describe('the section error', () => {
  it('is an alert with its own top margin, after the live line', async () => {
    await draw(FREE_WEEK);
    await press('sub-regions-open');
    await tick('Berwick');
    saveSubRegions.mockRejectedValue({ response: { status: 500 } });

    await press('sub-regions-save');

    const alert = byId('sub-regions-error').closest('[role="alert"]');
    expect(alert).toHaveClass('mt-2');
    expect(alert.previousElementSibling).toHaveAttribute('aria-live', 'polite');
  });
});

describe('the phone sheet parts', () => {
  it('says Saving on a footer button marked busy while the PUT is out', async () => {
    await drawOpen(FREE_WEEK, { phone: true });
    await tick('Berwick');
    saveSubRegions.mockReturnValue(out());

    await press('sub-regions-save');

    expect(byId('sub-regions-save')).toHaveTextContent('Saving…');
    expect(byId('sub-regions-save')).toHaveAttribute('aria-disabled', 'true');
  });

  it('counts the draft, not the held picks, in its header', async () => {
    await drawOpen(FREE_WEEK, { phone: true });

    await tick('Alnwick');

    expect(byId('sub-regions-sheet-count')).toHaveTextContent(/^1 of 3 chosen$/);
  });

  it('counts without the limit and offers one Done while read-only', async () => {
    await drawOpen(LOCKED_FULL, { phone: true });

    expect(byId('sub-regions-sheet-count')).toHaveTextContent(/^3 chosen$/);
    expect(screen.getAllByTestId('sub-regions-close')).toHaveLength(1);
  });
});

describe('Done on desktop', () => {
  it('is not offered while the picker can be edited', async () => {
    await drawOpen(FREE_WEEK);

    gone('sub-regions-close');
  });
});

describe('over a lowered limit', () => {
  it('still refuses an add once enough has been removed', async () => {
    await drawOpen(OVER_LIMIT);
    await tick('Alnwick');
    await tick('Newcastle');

    await tick('Berwick');

    expect(box('Berwick')).not.toBeChecked();
  });
});

describe('the live region', () => {
  it('is the same node when the line changes on opening', async () => {
    await draw(LOCKED_ROOM);
    const region = liveRegion();

    await press('sub-regions-open');

    expect(liveRegion()).toBe(region);
  });

  it('stays, empty and the same, when there is no line', async () => {
    await draw(makeState({ picks: [12, 13, 20], status: 'LOCKED' }));
    const region = liveRegion();
    expect(region).toBeEmptyDOMElement();

    await press('sub-regions-open');

    expect(liveRegion()).toBe(region);
  });
});

describe('whether there is a section', () => {
  it('is no for an Admin, whatever state is held', () => {
    expect(sectionIsDrawn('ADMIN', FREE_WEEK)).toBe(false);
  });
});
