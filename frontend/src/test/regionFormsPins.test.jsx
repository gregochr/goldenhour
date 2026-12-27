/**
 * What the region panel and its forms draw and do, pinned before they were cut into smaller pieces
 * (frontend-debt-plan.md D3).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { byId, outline, press, type } from './formPinKit.js';
import { deferred } from './locationHookKit.js';
import RegionForm from '../components/regions/RegionForm.jsx';
import RegionPanel from '../components/regions/RegionPanel.jsx';

vi.mock('../api/regionApi.js', () => ({ addRegion: vi.fn(), updateRegion: vi.fn(), setRegionBase: vi.fn() }));

import { addRegion, updateRegion, setRegionBase } from '../api/regionApi.js';

const PARTIAL = 'A base town needs a name, a latitude and a longitude — or leave all three blank.';
const KESWICK = { id: 2, name: 'Lakes', baseName: 'Keswick', baseLat: 54.6, baseLon: 0 };
const BARE = { id: 3, name: 'Dales', baseName: null, baseLat: null, baseLon: null };

let log;

beforeEach(() => {
  vi.clearAllMocks();
  log = [];
  addRegion.mockImplementation(async (body) => { log.push(['add', body]); return { id: 7, ...body }; });
  updateRegion.mockImplementation(async (id, body) => { log.push(['rename', id, body]); });
  setRegionBase.mockImplementation(async (id, body) => { log.push(['base', id, body]); });
});

function form(mode, region = KESWICK, extra = {}) {
  const fns = {
    onClose: vi.fn(),
    onCancel: vi.fn(),
    onSaved: vi.fn((saved) => { log.push(['saved', saved]); }),
    onRefresh: vi.fn(async () => { log.push(['refresh']); }),
    ...extra,
  };
  const view = render(<RegionForm mode={mode} region={mode === 'add' ? undefined : region} {...fns} />);
  return { fns, view };
}

const save = () => act(async () => { press('save-region-btn'); });
const enter = (id) => act(async () => { fireEvent.keyDown(byId(id), { key: 'Enter' }); });
const panel = (mode) => byId(`region-form-${mode}`);

const input = (id, value, placeholder, extra = {}) => ({ id, value, type: 'text', placeholder, ...extra });
const button = (id, extra = {}) => ({ id, type: 'button', ...extra });
const close = (label) => button('region-panel-close', { 'aria-label': `Close ${label}` });

const BASE_HEAD = 'label:Base town — the origin This week can plan from';
const BASE_HINT = 'p:The town a visitor would stay in, not the region\'s centre — a centroid is often offshore, and every drive '
  + 'time would then measure a journey nobody can make. Leave all three blank and the region cannot be an origin. Changing '
  + 'the coordinates discards this region\'s stored drive times; the nightly job recalculates them.';

describe('the region forms as they are drawn', () => {
  it('draws Add region with an empty name and Save held until there is one', () => {
    form('add');
    expect(outline(panel('add'))).toEqual([
      'h2:Add region', close('Add region'), 'label:Region name',
      input('region-name-input', '', 'e.g. Northumberland'), button('region-form-cancel'),
      button('save-region-btn', { disabled: true }),
    ]);
  });

  it('draws Rename with the name filled in and the region as the subtitle', () => {
    form('rename');
    expect(outline(panel('rename'))).toEqual([
      'h2:Rename region', 'p:Lakes', close('Rename region'), 'label:Region name',
      input('region-name-input', 'Lakes', 'e.g. Northumberland'), button('region-form-cancel'), button('save-region-btn'),
    ]);
  });

  it('draws Edit base with the three fields, a longitude of 0 kept', () => {
    form('base');
    expect(outline(panel('base'))).toEqual([
      'h2:Edit base', 'p:Lakes', close('Edit base'), BASE_HEAD, BASE_HINT,
      input('region-base-name-input', 'Keswick', 'Base town, e.g. Keswick', { 'aria-label': 'Base town name' }),
      input('region-base-lat-input', '54.6', 'Latitude, e.g. 54.6013', { 'aria-label': 'Base latitude' }),
      input('region-base-lon-input', '0', 'Longitude, e.g. -3.1347', { 'aria-label': 'Base longitude' }),
      button('region-form-cancel'), button('save-region-btn'),
    ]);
    expect(byId('region-base-lat-input')).toHaveAttribute('inputmode', 'decimal');
    expect(byId('region-base-name-input')).toHaveAttribute('id', 'region-base-name');
  });

  it('draws blanks for a region with no base', () => {
    form('base', BARE);
    ['name', 'lat', 'lon'].forEach((f) => expect(byId(`region-base-${f}-input`)).toHaveValue(''));
    expect(byId('save-region-btn')).toBeEnabled();
  });

  it('keeps the form, footer and button classes', () => {
    form('rename');
    expect(panel('rename').querySelector('[data-panel-edit-form]').className)
      .toBe('flex flex-col gap-4 px-[18px] py-4 max-[639px]:px-4');
    const cancel = byId('region-form-cancel');
    expect(cancel.parentElement.className).toBe('flex items-center justify-end gap-3 px-[18px] py-3 max-[639px]:px-4');
    expect(cancel.className).not.toContain('disabled:opacity-50');
    expect(byId('save-region-btn').className).toBe(
      'btn-primary max-[639px]:min-h-11 aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:bg-on',
    );
    expect(byId('save-region-btn')).toHaveTextContent('Save');
    expect(cancel).toHaveTextContent('Cancel');
  });

  it('presses Cancel to onCancel and the close mark to onClose', () => {
    const { fns } = form('rename');
    press('region-form-cancel');
    press('region-panel-close');
    expect(fns.onCancel).toHaveBeenCalledTimes(1);
    expect(fns.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('saving a region', () => {
  it('adds the trimmed name, then re-reads, then hands the new region back', async () => {
    form('add');
    type('region-name-input', '  Fens  ');
    await save();
    expect(log).toEqual([['add', { name: 'Fens' }], ['refresh'], ['saved', { id: 7, name: 'Fens' }]]);
  });

  it('renames on Enter and hands back nothing', async () => {
    form('rename');
    type('region-name-input', 'Fells');
    await enter('region-name-input');
    expect(log).toEqual([['rename', 2, { name: 'Fells' }], ['refresh'], ['saved', null]]);
  });

  it('refuses a blank name on Enter with a message under the fields', async () => {
    form('rename');
    type('region-name-input', '   ');
    expect(byId('save-region-btn')).toBeDisabled();
    await enter('region-name-input');
    const node = screen.getByTestId('region-form-error');
    expect(node).toHaveTextContent('Region name is required.');
    expect(node).toHaveAttribute('role', 'alert');
    expect(node).toBe(panel('rename').querySelector('[data-panel-edit-form]').lastElementChild);
    expect(byId('region-panel-footer')).not.toContainElement(node);
    expect(log).toEqual([]);
  });

  it('saves a changed base with numbers, from any of the three fields by Enter', async () => {
    for (const id of ['region-base-name-input', 'region-base-lat-input', 'region-base-lon-input']) {
      const { view } = form('base');
      type('region-base-lon-input', '-3.1');
      log = [];
      await enter(id);
      expect(log).toEqual([['base', 2, { baseName: 'Keswick', baseLat: 54.6, baseLon: -3.1 }], ['refresh'], ['saved', null]]);
      view.unmount();
    }
  });

  it('clears a base when all three are blank', async () => {
    form('base');
    ['name', 'lat', 'lon'].forEach((f) => type(`region-base-${f}-input`, ' '));
    await save();
    expect(log[0]).toEqual(['base', 2, { baseName: null, baseLat: null, baseLon: null }]);
  });

  it('sends nothing for an unchanged base, but still re-reads and tells the panel', async () => {
    form('base');
    await save();
    expect(setRegionBase).not.toHaveBeenCalled();
    expect(log).toEqual([['refresh'], ['saved', null]]);
  });

  it('sends nothing for a region left without a base', async () => {
    form('base', BARE);
    await save();
    expect(setRegionBase).not.toHaveBeenCalled();
  });

  it.each([
    ['a missing name', { name: '' }],
    ['a missing latitude', { lat: '' }],
    ['a missing longitude', { lon: '' }],
    ['a latitude that is no number', { lat: 'north' }],
  ])('refuses %s, and a good save afterwards clears the message', async (_, fields) => {
    form('base');
    Object.entries(fields).forEach(([f, v]) => type(`region-base-${f}-input`, v));
    await save();
    expect(byId('region-form-error')).toHaveTextContent(PARTIAL);
    expect(log).toEqual([]);
    type('region-base-name-input', 'Keswick');
    type('region-base-lat-input', '54.6');
    type('region-base-lon-input', '0');
    await save();
    expect(screen.queryByTestId('region-form-error')).not.toBeInTheDocument();
  });

  it('sends once for a double Enter and a double press, showing Saving and holding both buttons', async () => {
    const out = deferred();
    addRegion.mockReturnValueOnce(out.promise);
    form('add');
    type('region-name-input', 'Fens');
    act(() => {
      fireEvent.keyDown(byId('region-name-input'), { key: 'Enter' });
      fireEvent.keyDown(byId('region-name-input'), { key: 'Enter' });
      byId('save-region-btn').click();
    });
    expect(addRegion).toHaveBeenCalledTimes(1);
    expect(byId('save-region-btn')).toHaveTextContent('Saving…');
    expect(byId('save-region-btn')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(byId('save-region-btn'));
    expect(addRegion).toHaveBeenCalledTimes(1);
    expect(byId('region-form-cancel')).toBeDisabled();
    expect(byId('region-name-input')).toHaveAttribute('readonly');
    await act(async () => { out.resolve({ id: 1 }); });
    expect(byId('save-region-btn')).toHaveTextContent('Save');
    expect(byId('region-form-cancel')).toBeEnabled();
  });

  it('shows a refusal in its words and re-reads, keeping the form open, then lets another try through', async () => {
    const refused = { response: { status: 409, data: { error: 'Name taken.' } } };
    updateRegion.mockRejectedValueOnce(refused);
    const { fns } = form('rename');
    await save();
    expect(byId('region-form-error')).toHaveTextContent('Name taken.');
    expect(fns.onRefresh).toHaveBeenCalledTimes(1);
    expect(fns.onSaved).not.toHaveBeenCalled();
    await save();
    expect(updateRegion).toHaveBeenCalledTimes(2);
  });

  it('shows the fallback sentence for a network failure, even when the re-read fails too', async () => {
    updateRegion.mockRejectedValueOnce(new Error('Network Error'));
    const onRefresh = vi.fn(async () => { throw new Error('down'); });
    form('rename', KESWICK, { onRefresh });
    await save();
    expect(byId('region-form-error')).toHaveTextContent('Failed to save region.');
    expect(byId('save-region-btn')).toBeEnabled();
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('shows the sentence when telling the panel of a good save throws', async () => {
    addRegion.mockResolvedValueOnce({ id: 1 });
    form('add', undefined, { onSaved: vi.fn(async () => { throw new Error('broke'); }) });
    type('region-name-input', 'Fens');
    await save();
    expect(byId('region-form-error')).toHaveTextContent('Failed to save region.');
  });

  it('re-reads the list, but tells the panel nothing, when a save answers after the form was left', async () => {
    const out = deferred();
    addRegion.mockReturnValueOnce(out.promise);
    const { view } = form('add');
    type('region-name-input', 'Fens');
    act(() => { press('save-region-btn'); });
    view.unmount();
    await act(async () => { out.resolve({ id: 1 }); });
    expect(log).toEqual([['refresh']]);
  });
});

const REGION = {
  id: 2, name: 'Lakes', enabled: true, createdAt: '2026-01-15T10:00:00', baseName: 'Keswick', baseLat: 54.6, baseLon: 0,
  subRegions: [], subRegionCount: 0, locationCount: 0, enabledLocationCount: 0,
};
const panelFns = () => ({ onClose: vi.fn(), onRename: vi.fn(), onEditBase: vi.fn(), onToggle: vi.fn() });
const toggle = () => byId('toggle-region-enabled-2');

describe('the region panel', () => {
  function draw(region = REGION, extra = {}) {
    const fns = panelFns();
    const view = render(<RegionPanel region={region} {...fns} {...extra} />);
    const again = (next) => view.rerender(<RegionPanel region={next} {...fns} {...extra} />);
    return { fns, view, again };
  }

  it('turns off an enabled region with no locations on', () => {
    const { fns } = draw();
    expect(toggle()).toHaveTextContent('Turn off');
    expect(toggle()).not.toHaveAttribute('aria-disabled');
    expect(toggle()).not.toHaveAttribute('aria-describedby');
    expect(byId('region-actions')).toHaveTextContent('It leaves the region pickers, Ask and the Plan\'s starting points.');
    fireEvent.click(toggle());
    expect(fns.onToggle).toHaveBeenCalledWith(REGION);
  });

  it('turns on an off region, even one that still has locations on', () => {
    const off = { ...REGION, enabled: false, enabledLocationCount: 3 };
    const { fns } = draw(off);
    expect(toggle()).toHaveTextContent('Turn on');
    expect(byId('region-actions')).toHaveTextContent('It comes back to the region pickers, Ask and the Plan\'s starting points.');
    fireEvent.click(toggle());
    expect(fns.onToggle).toHaveBeenCalledWith(off);
  });

  it.each([true, false])('is aria-disabled and ignores a press while toggling (enabled %s)', (enabled) => {
    const { fns } = draw({ ...REGION, enabled }, { toggling: true });
    expect(toggle()).toHaveAttribute('aria-disabled', 'true');
    expect(toggle()).toBeEnabled();
    fireEvent.click(toggle());
    expect(fns.onToggle).not.toHaveBeenCalled();
  });

  it('blocks Turn off with one location on, saying why, with a link to them', () => {
    const { fns } = draw({ ...REGION, enabledLocationCount: 1 });
    expect(toggle()).toHaveAttribute('aria-disabled', 'true');
    const hint = document.getElementById(toggle().getAttribute('aria-describedby'));
    expect(hint).toHaveTextContent('Turn its 1 location off first.');
    fireEvent.click(toggle());
    expect(fns.onToggle).not.toHaveBeenCalled();
    expect(byId('region-show-locations')).toHaveAttribute('href', '#manage/locations?region=2');
    expect(byId('region-show-locations')).toHaveTextContent('Show them');
  });

  it('counts several locations in the plural', () => {
    draw({ ...REGION, enabledLocationCount: 4 });
    expect(byId('region-actions')).toHaveTextContent('Turn its 4 locations off first.');
  });

  it('keeps the same button, focused, between Turn off and Turn on', () => {
    const { again } = draw();
    const first = toggle();
    first.focus();
    again({ ...REGION, enabled: false });
    expect(toggle()).toBe(first);
    expect(first).toHaveFocus();
    expect(first).toHaveTextContent('Turn on');
    again(REGION);
    expect(toggle()).toBe(first);
    expect(first).toHaveFocus();
  });

  it.each([
    ['an enabled region gains locations', { ...REGION }, { ...REGION, enabledLocationCount: 2 }],
    ['an off region with locations turns on', { ...REGION, enabled: false, enabledLocationCount: 2 },
      { ...REGION, enabledLocationCount: 2 }],
    ['a blocked region loses its locations', { ...REGION, enabledLocationCount: 2 }, { ...REGION }],
  ])('draws a new button when %s', (_, before, after) => {
    const { again } = draw(before);
    const first = toggle();
    first.focus();
    again(after);
    expect(toggle()).not.toBe(first);
    expect(first).not.toBeInTheDocument();
    expect(document.activeElement).toBe(document.body);
  });

  it('shows a refusal under the action, after it', () => {
    draw(REGION, { toggleError: 'Still in use.' });
    const node = byId('region-toggle-error');
    expect(node).toHaveAttribute('role', 'alert');
    expect(node).toHaveTextContent('Still in use.');
    expect(byId('region-actions')).toContainElement(node);
    expect(node.compareDocumentPosition(toggle()) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it('opens Rename and Edit base from the Details rows, and draws the base', () => {
    const { fns } = draw();
    fireEvent.click(byId('rename-region-2'));
    fireEvent.click(byId('edit-region-base-2'));
    expect(fns.onRename).toHaveBeenCalledTimes(1);
    expect(fns.onEditBase).toHaveBeenCalledTimes(1);
    expect(byId('region-base-2')).toHaveTextContent('Keswick54.6, 0');
  });
});
