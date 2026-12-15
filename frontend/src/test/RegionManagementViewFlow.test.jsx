import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RegionManagementView from '../components/RegionManagementView.jsx';

vi.mock('../api/regionApi.js', () => ({
  fetchRegions: vi.fn(),
  addRegion: vi.fn(),
  updateRegion: vi.fn(),
  setRegionEnabled: vi.fn(),
  setRegionBase: vi.fn(),
}));
vi.mock('../api/forecastApi.js', () => ({ fetchLocations: vi.fn() }));
vi.mock('../api/areaApi.js', () => ({ fetchAreas: vi.fn() }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn(() => false) }));

import { fetchRegions, addRegion, updateRegion, setRegionEnabled } from '../api/regionApi.js';
import { fetchLocations } from '../api/forecastApi.js';
import { fetchAreas } from '../api/areaApi.js';

const REGIONS = [
  { id: 1, name: 'Alpha', enabled: true, createdAt: '2026-01-15T10:00:00' },
  { id: 2, name: 'Beta', enabled: true, createdAt: '2026-02-15T10:00:00' },
  { id: 3, name: 'Gamma', enabled: false, createdAt: '2026-03-15T10:00:00' },
];

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const user = () => userEvent.setup();
const rowOf = (name) => screen.getByRole('button', { name: new RegExp(`^${name}, `) });
const panelOf = (name) => screen.getByRole('complementary', { name: `Region ${name}` });

async function mount(hash = '') {
  window.history.replaceState(null, '', `/${hash}`);
  render(<RegionManagementView />);
  await screen.findByRole('heading', { name: /^Regions/ });
}

describe('RegionManagementView flows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchRegions.mockImplementation(async () => REGIONS.map((r) => ({ ...r })));
    fetchLocations.mockResolvedValue([]);
    fetchAreas.mockResolvedValue([]);
    setRegionEnabled.mockResolvedValue({});
  });
  afterEach(() => { window.history.replaceState(null, '', '/'); });

  describe('loading', () => {
    it('shows Loading regions... with no list until the regions arrive, then the list', async () => {
      const pending = deferred();
      fetchRegions.mockReturnValueOnce(pending.promise);
      render(<RegionManagementView />);
      expect(screen.getByText('Loading regions...')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: /^Regions/ })).toBeNull();
      await act(async () => { pending.resolve(REGIONS); });
      expect(screen.queryByText('Loading regions...')).toBeNull();
      expect(screen.getByRole('heading', { name: /^Regions/ })).toBeInTheDocument();
    });

    it('shows the load error and no list or loading text when the regions fail', async () => {
      fetchRegions.mockRejectedValueOnce(new Error('down'));
      render(<RegionManagementView />);
      expect(await screen.findByText("Couldn't load regions.")).toBeInTheDocument();
      expect(screen.queryByText('Loading regions...')).toBeNull();
      expect(screen.queryByRole('heading', { name: /^Regions/ })).toBeNull();
    });

    it('asks for regions, locations and sub-regions once each, with no arguments, however often it re-renders', async () => {
      await mount();
      await user().click(screen.getByRole('button', { name: 'Add region' }));
      await user().click(screen.getByRole('button', { name: 'Cancel' }));
      expect(fetchRegions.mock.calls).toEqual([[]]);
      expect(fetchLocations.mock.calls).toEqual([[]]);
      expect(fetchAreas.mock.calls).toEqual([[]]);
    });

    it('shows the notice, and still the list, when the sub-regions fail', async () => {
      fetchAreas.mockRejectedValueOnce(new Error('down'));
      await mount();
      expect(screen.getByRole('status')).toHaveTextContent(
        "Couldn't load every location and sub-region, so some counts may be missing.",
      );
      expect(rowOf('Alpha')).toBeInTheDocument();
    });

    it('shows no notice when both decorations load', async () => {
      await mount();
      expect(screen.queryByRole('status')).toBeNull();
    });
  });

  describe('selection and modes', () => {
    it('opens a region from a row, writing its id to the hash', async () => {
      await mount();
      await user().click(rowOf('Beta'));
      expect(window.location.hash).toBe('#manage/regions/2');
      expect(panelOf('Beta')).toBeInTheDocument();
    });

    it('leaves a pasted unknown id by replacing the entry, adding no history', async () => {
      window.history.replaceState(null, '', '/#manage/regions/99');
      const before = window.history.length;
      await mount('#manage/regions/99');
      await waitFor(() => expect(window.location.hash).toBe('#manage/regions'));
      expect(window.history.length).toBe(before);
    });

    it('leaves an empty hash alone once the list has loaded', async () => {
      await mount();
      expect(window.location.hash).toBe('');
    });

    it('does not touch the hash for a known id', async () => {
      await mount('#manage/regions/1');
      expect(window.location.hash).toBe('#manage/regions/1');
      expect(panelOf('Alpha')).toBeInTheDocument();
    });

    it('steps from the Rename form back to the region on Escape, then closes the region on a second Escape', async () => {
      await mount('#manage/regions/1');
      await user().click(screen.getByRole('button', { name: 'Rename' }));
      expect(screen.getByRole('heading', { name: 'Rename region' })).toBeInTheDocument();
      await user().keyboard('{Escape}');
      expect(screen.queryByRole('heading', { name: 'Rename region' })).toBeNull();
      expect(panelOf('Alpha')).toBeInTheDocument();
      await user().keyboard('{Escape}');
      expect(screen.queryByRole('complementary')).toBeNull();
      expect(window.location.hash).toBe('#manage/regions');
    });

    it('closes the Add region form and clears the hash on Escape', async () => {
      await mount('#manage/regions/1');
      await user().click(screen.getByRole('button', { name: 'Add region' }));
      expect(window.location.hash).toBe('#manage/regions');
      expect(screen.getByRole('complementary', { name: 'Add region' })).toBeInTheDocument();
      await user().keyboard('{Escape}');
      expect(screen.queryByRole('complementary')).toBeNull();
    });

    it('keeps the Add region form open after the selection it replaced is cleared', async () => {
      await mount();
      await user().click(rowOf('Alpha'));
      await user().click(screen.getByRole('button', { name: 'Add region' }));
      expect(screen.getByRole('complementary', { name: 'Add region' })).toBeInTheDocument();
      expect(screen.queryByRole('complementary', { name: 'Region Alpha' })).toBeNull();
    });

    it('closes the Add region form when a row is chosen', async () => {
      await mount();
      await user().click(screen.getByRole('button', { name: 'Add region' }));
      await user().click(rowOf('Beta'));
      expect(screen.queryByRole('complementary', { name: 'Add region' })).toBeNull();
      expect(panelOf('Beta')).toBeInTheDocument();
    });

    it('returns to the region view when its own row is pressed while a form is open', async () => {
      await mount('#manage/regions/1');
      await user().click(screen.getByRole('button', { name: 'Rename' }));
      await user().click(rowOf('Alpha'));
      expect(screen.queryByRole('heading', { name: 'Rename region' })).toBeNull();
      expect(panelOf('Alpha')).toBeInTheDocument();
    });

    it('returns to the region view when the hash moves to another region while a form is open', async () => {
      await mount('#manage/regions/1');
      await user().click(screen.getByRole('button', { name: 'Edit' }));
      expect(screen.getByRole('heading', { name: 'Edit base' })).toBeInTheDocument();
      await act(async () => {
        window.history.pushState(null, '', '/#manage/regions/2');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      expect(screen.queryByRole('heading', { name: 'Edit base' })).toBeNull();
      expect(panelOf('Beta')).toBeInTheDocument();
    });

    it('leaves the Add region form when the hash selects a region', async () => {
      await mount();
      await user().click(screen.getByRole('button', { name: 'Add region' }));
      await act(async () => {
        window.history.pushState(null, '', '/#manage/regions/2');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      expect(screen.queryByRole('complementary', { name: 'Add region' })).toBeNull();
      expect(panelOf('Beta')).toBeInTheDocument();
    });

    it('closes a region with its close button, clearing the hash', async () => {
      await mount('#manage/regions/2');
      await user().click(screen.getByRole('button', { name: 'Close Beta' }));
      expect(screen.queryByRole('complementary')).toBeNull();
      expect(window.location.hash).toBe('#manage/regions');
    });

    it('leaves the Rename form with Cancel, back on the region view', async () => {
      await mount('#manage/regions/2');
      await user().click(screen.getByRole('button', { name: 'Rename' }));
      await user().click(screen.getByRole('button', { name: 'Cancel' }));
      expect(panelOf('Beta')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Rename region' })).toBeNull();
    });
  });

  describe('the Off group', () => {
    it('stays as the reader left it when an on region is chosen afterwards', async () => {
      await mount('#manage/regions/3');
      expect(rowOf('Gamma')).toBeInTheDocument();
      await user().click(screen.getByRole('button', { name: /^Off · 1/ }));
      expect(screen.queryByRole('button', { name: /^Gamma, / })).toBeNull();
      await user().click(rowOf('Alpha'));
      expect(screen.queryByRole('button', { name: /^Gamma, / })).toBeNull();
    });
  });

  describe('Add region', () => {
    async function addNamed(name) {
      await user().click(screen.getByRole('button', { name: 'Add region' }));
      await user().type(screen.getByRole('textbox', { name: 'Region name' }), name);
      await user().click(screen.getByRole('button', { name: 'Save' }));
    }

    it('selects the region the server returns and writes its id to the hash', async () => {
      addRegion.mockResolvedValue({ id: 7, name: 'Delta', enabled: true, createdAt: '2026-04-01T10:00:00' });
      await mount();
      await addNamed('Delta');
      await waitFor(() => expect(window.location.hash).toBe('#manage/regions/7'));
      expect(addRegion).toHaveBeenCalledWith({ name: 'Delta' });
      expect(panelOf('Delta')).toBeInTheDocument();
    });

    it('knows the new region even when the re-read does not return it', async () => {
      addRegion.mockResolvedValue({ id: 7, name: 'Delta', enabled: true, createdAt: '2026-04-01T10:00:00' });
      await mount();
      await addNamed('Delta');
      expect(await screen.findByRole('complementary', { name: 'Region Delta' })).toBeInTheDocument();
      expect(window.location.hash).toBe('#manage/regions/7');
    });

    it('closes the form and selects nothing when the server returns no region', async () => {
      addRegion.mockResolvedValue(undefined);
      await mount();
      await addNamed('Delta');
      await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
      expect(window.location.hash).toBe('#manage/regions');
      // One re-read from the form's save, none from a failed hand-over to a region that was never returned.
      expect(fetchRegions).toHaveBeenCalledTimes(2);
    });

    it('returns to the region view after a rename is saved', async () => {
      updateRegion.mockResolvedValue({});
      await mount('#manage/regions/1');
      await user().click(screen.getByRole('button', { name: 'Rename' }));
      await user().type(screen.getByRole('textbox', { name: 'Region name' }), 'X');
      await user().click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(screen.queryByRole('heading', { name: 'Rename region' })).toBeNull());
      expect(panelOf('Alpha')).toBeInTheDocument();
    });
  });

  describe('the on/off toggle', () => {
    it('flips the region at once and keeps the server list on success', async () => {
      const gate = deferred();
      setRegionEnabled.mockReturnValueOnce(gate.promise);
      await mount('#manage/regions/1');
      await user().click(screen.getByRole('button', { name: 'Turn off' }));
      expect(setRegionEnabled).toHaveBeenCalledWith(1, false);
      expect(screen.getByText(/^Off · 2/)).toBeInTheDocument();
      fetchRegions.mockImplementationOnce(async () => REGIONS.map((r) => (r.id === 1 ? { ...r, enabled: false } : { ...r })));
      await act(async () => { gate.resolve({}); });
      await waitFor(() => expect(fetchRegions).toHaveBeenCalledTimes(2));
      expect(screen.getByRole('button', { name: 'Turn on' })).toBeInTheDocument();
    });

    it('uses the re-read list, so the stored value replaces the optimistic one', async () => {
      await mount('#manage/regions/1');
      fetchRegions.mockImplementationOnce(async () => REGIONS.map((r) => ({ ...r, name: r.id === 2 ? 'Beta renamed' : r.name })));
      await user().click(screen.getByRole('button', { name: 'Turn off' }));
      expect(await screen.findByRole('button', { name: /^Beta renamed, / })).toBeInTheDocument();
    });

    it('keeps the list and the flip when the re-read fails', async () => {
      await mount('#manage/regions/1');
      fetchRegions.mockRejectedValueOnce(new Error('down'));
      await user().click(screen.getByRole('button', { name: 'Turn off' }));
      await waitFor(() => expect(fetchRegions).toHaveBeenCalledTimes(2));
      expect(panelOf('Alpha')).toBeInTheDocument();
      expect(screen.queryByTestId('region-toggle-error')).toBeNull();
    });

    it('reverts, logs, and shows the server sentence under the action on failure, clearing it on the next press', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      setRegionEnabled.mockRejectedValueOnce({ response: { status: 409, data: { error: 'Turn off its 2 locations first.' } } });
      await mount('#manage/regions/1');
      await user().click(screen.getByRole('button', { name: 'Turn off' }));
      expect(await screen.findByTestId('region-toggle-error')).toHaveTextContent('Turn off its 2 locations first.');
      expect(spy).toHaveBeenCalledWith('Failed to toggle region enabled:', expect.objectContaining({ response: expect.any(Object) }));
      expect(await screen.findByRole('button', { name: 'Turn off' })).toBeInTheDocument();
      const gate = deferred();
      setRegionEnabled.mockReturnValueOnce(gate.promise);
      await user().click(await screen.findByRole('button', { name: 'Turn off' }));
      expect(screen.queryByTestId('region-toggle-error')).toBeNull();
      await act(async () => { gate.resolve({}); });
      spy.mockRestore();
    });

    it('does not show one region sentence under another region', async () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      setRegionEnabled.mockRejectedValueOnce(new Error('nope'));
      await mount('#manage/regions/1');
      await user().click(screen.getByRole('button', { name: 'Turn off' }));
      await screen.findByTestId('region-toggle-error');
      await user().click(rowOf('Beta'));
      expect(screen.queryByTestId('region-toggle-error')).toBeNull();
      spy.mockRestore();
    });
  });
});
