/**
 * A region form's save that outlives it, its message and where focus stays: a late refusal is said with the region's
 * name, and Save keeps focus while it is out.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import RegionManagementView from '../components/RegionManagementView.jsx';
import { deferred } from './locationHookKit.js';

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

  it('says it to a view opened after the tab was left, and Add region drops a refused add', async () => {
    const { unmount } = await saveForm('add');
    unmount();
    render(<RegionManagementView />);
    await screen.findByRole('heading', { name: /^Regions/ });
    await refuse();
    await waitFor(() => expect(notices()).toEqual(['Gamma was not added: No.']));
    press('add-region-btn');
    expect(notices()).toEqual([]);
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
