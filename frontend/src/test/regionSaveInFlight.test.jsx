/**
 * A region form's save that outlives it, its message and where focus stays: a late refusal is said with the region's
 * name, and Save keeps focus while it is out.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import RegionManagementView from '../components/RegionManagementView.jsx';
import { deferred } from './locationHookKit.js';
import { forgetPlaceWrites } from '../utils/placeWrites.js';
import { READ_LIMIT_MS } from '../utils/readInTime.js';

vi.mock('../api/regionApi.js', () => ({
  fetchRegions: vi.fn(), addRegion: vi.fn(), updateRegion: vi.fn(), setRegionEnabled: vi.fn(), setRegionBase: vi.fn(),
}));
vi.mock('../api/forecastApi.js', () => ({ fetchLocations: vi.fn(() => Promise.resolve([])) }));
vi.mock('../api/areaApi.js', () => ({ fetchAreas: vi.fn(() => Promise.resolve([])) }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn(() => false) }));

import { fetchRegions, addRegion, updateRegion, setRegionBase } from '../api/regionApi.js';

const REGIONS = [
  { id: 1, name: 'Alpha', enabled: true, createdAt: '2026-01-15T10:00:00' },
  { id: 2, name: 'Beta', enabled: true, createdAt: '2026-02-15T10:00:00' },
];
const REFUSAL = { response: { status: 400, data: { error: 'No.' } } };

let save;
let scrolled;

beforeEach(() => {
  vi.clearAllMocks();
  scrolled = vi.fn();
  window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() { scrolled(this.dataset.testid); };
  save = deferred();
  [addRegion, updateRegion, setRegionBase].forEach((call) => call.mockReturnValue(save.promise));
  fetchRegions.mockImplementation(async () => REGIONS.map((r) => ({ ...r })));
});
afterEach(() => {
  delete window.HTMLElement.prototype.scrollIntoView;
  window.history.replaceState(null, '', '/');
});

const byId = (id) => screen.getByTestId(id);
const press = (id) => fireEvent.click(byId(id));
const type = (id, value) => fireEvent.change(byId(id), { target: { value } });
const rowOf = (name) => screen.getByRole('button', { name: new RegExp(`^${name}, `) });
const refuse = async () => { await act(async () => { save.reject(REFUSAL); await save.promise.catch(() => {}); }); };
const notices = () => screen.queryAllByTestId('place-notice').map((node) => node.textContent);

/** Each form, filled in and saved. */
const FORMS = {
  add: () => {
    press('add-region-btn');
    type('region-name-input', 'Gamma');
  },
  rename: () => {
    fireEvent.click(rowOf('Alpha'));
    press('rename-region-1');
    type('region-name-input', 'Alpha Two');
  },
  base: () => {
    fireEvent.click(rowOf('Alpha'));
    press('edit-region-base-1');
    type('region-base-name-input', 'Keswick');
    type('region-base-lat-input', '54.6');
    type('region-base-lon-input', '-3.1');
  },
};

async function saveForm(form) {
  window.history.replaceState(null, '', '/');
  const utils = render(<RegionManagementView />);
  await screen.findByRole('heading', { name: /^Regions/ });
  FORMS[form]();
  press('save-region-btn');
  return utils;
}

describe('a region save that outlives its form', () => {
  it.each([
    ['add', 'Gamma was not added: No.'],
    ['rename', 'Changes to Alpha were not saved: No.'],
    ['base', 'Changes to Alpha were not saved: No.'],
  ])('says a refused %s after another region is pressed', async (form, sentence) => {
    await saveForm(form);
    fireEvent.click(rowOf('Beta'));
    await refuse();
    await waitFor(() => expect(notices()).toEqual([sentence]));
  });

  it('says it to a view opened after the tab was left, and opening Add region keeps it', async () => {
    const { unmount } = await saveForm('add');
    unmount();
    render(<RegionManagementView />);
    await screen.findByRole('heading', { name: /^Regions/ });
    await refuse();
    await waitFor(() => expect(notices()).toEqual(['Gamma was not added: No.']));
    press('add-region-btn');
    expect(notices()).toEqual(['Gamma was not added: No.']);
  });

  it('keeps Save focusable while the save is out, and brings the refusal into view under the form', async () => {
    await saveForm('rename');
    expect(byId('save-region-btn')).not.toBeDisabled();
    expect(byId('save-region-btn')).toHaveAttribute('aria-disabled', 'true');
    press('save-region-btn');
    expect(updateRegion).toHaveBeenCalledTimes(1);
    await refuse();
    expect(await screen.findByTestId('region-form-error')).toHaveClass('max-[639px]:scroll-mb-24');
    expect(scrolled).toHaveBeenCalledWith('region-form-error');
    expect(notices()).toEqual([]);
  });
});

const succeed = async () => { await act(async () => { save.resolve({ id: 3 }); await save.promise; }); };

describe('a region write that got no answer', () => {
  it.each([
    ['add', 'Gamma: No answer came back, so it may have been added. Reload the page, then check before adding it again.'],
    ['rename', 'Alpha: No answer came back, so your changes may have been saved. '
      + 'Reload the page, then check before saving again.'],
  ])('says a timed-out %s may have been made', async (form, sentence) => {
    await saveForm(form);
    fireEvent.click(rowOf('Beta'));
    await act(async () => { save.reject({ code: 'ECONNABORTED' }); await save.promise.catch(() => {}); });
    await waitFor(() => expect(notices()).toEqual([sentence]));
  });
});

describe('a region form opened while that region\'s write is out', () => {
  /** Saves the form, closes it, and opens the same kind of form on Alpha again. */
  async function reopen(form, button) {
    await saveForm(form);
    press('region-panel-close');
    fireEvent.click(rowOf('Alpha'));
    press(button);
  }

  it.each([
    ['rename', 'rename', 'rename-region-1', 'region-name-input', 'Alpha Two'],
    ['base', 'base', 'edit-region-base-1', 'region-base-name-input', 'Keswick'],
    ['rename, opened on the base form', 'base', 'rename-region-1', 'region-name-input', 'Alpha'],
  ])('is held on what was sent after a %s, and sends nothing more', async (_, form, button, field, value) => {
    await reopen(form, button);
    expect(byId(field)).toHaveValue(value);
    expect(byId(field)).toHaveAttribute('readonly');
    expect(byId('save-region-btn')).toHaveAttribute('aria-disabled', 'true');
    press('save-region-btn');
    expect(updateRegion.mock.calls.length + setRegionBase.mock.calls.length).toBe(1);
  });

  it('takes the refusal, ready to try again', async () => {
    await reopen('rename', 'rename-region-1');
    await refuse();
    expect(await screen.findByTestId('region-form-error')).toHaveTextContent('No.');
    expect(byId('region-name-input')).not.toHaveAttribute('readonly');
    expect(notices()).toEqual([]);
  });

  it('closes when the save lands', async () => {
    await reopen('rename', 'rename-region-1');
    await succeed();
    await waitFor(() => expect(screen.queryByTestId('region-name-input')).not.toBeInTheDocument());
  });

  it('says a refusal the other kind of form is showing', async () => {
    await reopen('base', 'rename-region-1');
    await refuse();
    await waitFor(() => expect(notices()).toEqual(['Changes to Alpha were not saved: No.']));
    expect(byId('region-name-input')).not.toHaveAttribute('readonly');
  });
});

describe('a region save that lands after the reader has moved on', () => {
  it('leaves the other region\'s form, and what was typed in it, alone', async () => {
    await saveForm('rename');
    fireEvent.click(rowOf('Beta'));
    press('rename-region-2');
    type('region-name-input', 'Beta Two');
    await succeed();
    expect(byId('region-name-input')).toHaveValue('Beta Two');
  });

  it('says the list could not be read again, and drops that at the next save', async () => {
    await saveForm('rename');
    fetchRegions.mockRejectedValue(new Error('down'));
    await succeed();
    await waitFor(() => expect(notices()).toEqual(['Alpha was saved, but this list couldn\'t be refreshed. '
      + 'Reload the page before editing it again.']));
    updateRegion.mockReturnValue(new Promise(() => {}));
    press('rename-region-1');
    type('region-name-input', 'Alpha Three');
    press('save-region-btn');
    expect(notices()).toEqual([]);
  });

  it('drops a refusal\'s notice when that region is saved again', async () => {
    await saveForm('rename');
    fireEvent.click(rowOf('Beta'));
    await refuse();
    await waitFor(() => expect(notices()).toHaveLength(1));
    updateRegion.mockReturnValue(new Promise(() => {}));
    fireEvent.click(rowOf('Alpha'));
    press('rename-region-1');
    type('region-name-input', 'Alpha Three');
    press('save-region-btn');
    expect(notices()).toEqual([]);
  });

  it('holds nothing and says nothing after sign-out', async () => {
    await saveForm('rename');
    press('region-panel-close');
    act(() => forgetPlaceWrites());
    fireEvent.click(rowOf('Alpha'));
    press('rename-region-1');
    expect(byId('region-name-input')).not.toHaveAttribute('readonly');
    await refuse();
    expect(notices()).toEqual([]);
  });
});

describe('a region write with no answer, under its own form', () => {
  it.each([
    ['add', { request: {} }, 'No answer came back, so it may have been added. Check the list before adding it again.'],
    ['rename', { response: { status: 503 } }, 'No answer came back, so your changes may have been saved. '
      + 'Check the list before saving again.'],
    ['base', { code: 'ECONNABORTED' }, 'No answer came back, so your changes may have been saved. '
      + 'Check the list before saving again.'],
  ])('says the %s may have been made', async (form, failure, sentence) => {
    await saveForm(form);
    await act(async () => { save.reject(failure); await save.promise.catch(() => {}); });
    expect(await screen.findByTestId('region-form-error')).toHaveTextContent(sentence);
  });
});

describe('a region refusal and a slow list', () => {
  it('says the refusal at once, without waiting for the list', async () => {
    await saveForm('rename');
    fetchRegions.mockReturnValue(new Promise(() => {}));
    await refuse();
    expect(byId('region-form-error')).toHaveTextContent('No.');
    expect(byId('save-region-btn')).toHaveTextContent('Save');
  });

  it('keeps what it said when the save\'s own read comes late, and drops it for a later one', async () => {
    const late = deferred();
    const { unmount } = await saveForm('rename');
    fetchRegions.mockReturnValueOnce(late.promise);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await succeed();
    await act(async () => { await vi.advanceTimersByTimeAsync(2 * READ_LIMIT_MS); });
    vi.useRealTimers();
    expect(notices()).toHaveLength(1);
    await act(async () => { late.resolve(REGIONS); });
    expect(notices()).toHaveLength(1);
    expect(byId('stale-note')).toHaveTextContent('Alpha was saved');
    unmount();
    render(<RegionManagementView />);
    await waitFor(() => expect(notices()).toEqual([]));
  });

  it('keeps a newer read when the one after an on/off lands late', async () => {
    const late = deferred();
    window.history.replaceState(null, '', '/');
    render(<RegionManagementView />);
    await screen.findByRole('heading', { name: /^Regions/ });
    fireEvent.click(rowOf('Alpha'));
    fetchRegions.mockReturnValueOnce(late.promise);
    await act(async () => { press('toggle-region-enabled-1'); });
    fetchRegions.mockResolvedValue([{ ...REGIONS[0], name: 'Newest' }, REGIONS[1]]);
    press('rename-region-1');
    type('region-name-input', 'Newest');
    press('save-region-btn');
    await succeed();
    await act(async () => { late.resolve(REGIONS); });
    await waitFor(() => expect(rowOf('Newest')).toBeInTheDocument());
  });

  it('never puts an older read of the regions over a newer one', async () => {
    const late = deferred();
    await saveForm('rename');
    fetchRegions.mockReturnValueOnce(late.promise);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await succeed();
    await act(async () => { await vi.advanceTimersByTimeAsync(2 * READ_LIMIT_MS); });
    vi.useRealTimers();
    expect(byId('stale-note')).toHaveTextContent('Alpha was saved');
    fetchRegions.mockResolvedValue([{ ...REGIONS[0], name: 'Newest' }, REGIONS[1]]);
    updateRegion.mockResolvedValue({ id: 1 });
    press('rename-region-1');
    press('save-region-btn');
    await waitFor(() => expect(rowOf('Newest')).toBeInTheDocument());
    await act(async () => { late.resolve(REGIONS); });
    expect(rowOf('Newest')).toBeInTheDocument();
    expect(screen.queryByTestId('stale-note')).not.toBeInTheDocument();
    expect(notices()).toEqual([]);
  });

  it('reads the list again when an earlier view\'s save lands', async () => {
    const { unmount } = await saveForm('rename');
    unmount();
    render(<RegionManagementView />);
    await screen.findByRole('heading', { name: /^Regions/ });
    fetchRegions.mockResolvedValue([{ ...REGIONS[0], name: 'Alpha Two' }, REGIONS[1]]);
    await succeed();
    await waitFor(() => expect(rowOf('Alpha Two')).toBeInTheDocument());
  });
});

describe('Add region while an add is out', () => {
  it('opens held on the name that was sent, sends nothing more, and takes the answer', async () => {
    await saveForm('add');
    press('region-panel-close');
    press('add-region-btn');
    expect(byId('region-name-input')).toHaveValue('Gamma');
    expect(byId('region-name-input')).toHaveAttribute('readonly');
    press('save-region-btn');
    expect(addRegion).toHaveBeenCalledTimes(1);
    await refuse();
    expect(await screen.findByTestId('region-form-error')).toHaveTextContent('No.');
    expect(byId('region-name-input')).not.toHaveAttribute('readonly');
  });

  it('says nothing about an add the reader has left when the list is read', async () => {
    await saveForm('add');
    fireEvent.click(rowOf('Beta'));
    const reads = fetchRegions.mock.calls.length;
    await succeed();
    await waitFor(() => expect(fetchRegions.mock.calls.length).toBeGreaterThan(reads));
    await act(async () => {});
    expect(notices()).toEqual([]);
  });

  it('says a region was added when the reader has left and the list cannot be read', async () => {
    await saveForm('add');
    fireEvent.click(rowOf('Beta'));
    fetchRegions.mockRejectedValue(new Error('down'));
    await succeed();
    await waitFor(() => expect(notices()).toEqual([
      'Gamma was added, but this list couldn\'t be refreshed. Reload the page to see it.',
    ]));
  });

  it('drops a refused add\'s notice once that name is added', async () => {
    await saveForm('add');
    fireEvent.click(rowOf('Beta'));
    await refuse();
    await waitFor(() => expect(notices()).toHaveLength(1));
    const second = deferred();
    addRegion.mockReturnValue(second.promise);
    press('add-region-btn');
    type('region-name-input', 'Gamma');
    press('save-region-btn');
    expect(notices()).toHaveLength(1);
    await act(async () => { second.resolve({ id: 3, name: 'Gamma' }); });
    await waitFor(() => expect(notices()).toEqual([]));
  });
});

describe('the Regions notices', () => {
  it.each([
    ['below the top of the page', () => {}, false],
    ['below the back bar while a panel is open', () => fireEvent.click(rowOf('Beta')), true],
  ])('are kept in sight %s', async (_, open, underBar) => {
    await saveForm('rename');
    press('region-panel-close');
    await refuse();
    open();
    const stack = (await screen.findByTestId('place-notice')).closest('[data-notices]');
    expect(stack).toHaveClass('sticky', 'top-2');
    expect(stack.classList.contains('max-[639px]:top-[60px]')).toBe(underBar);
  });
});
