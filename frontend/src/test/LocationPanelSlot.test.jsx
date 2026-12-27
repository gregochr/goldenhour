import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import LocationPanelSlot from '../components/locations/LocationPanelSlot.jsx';
import useLocationEditor from '../hooks/useLocationEditor.js';
import useLocationAdd from '../hooks/useLocationAdd.js';
import useLocationFailureReset from '../hooks/useLocationFailureReset.js';

vi.mock('../api/locationNotesApi', async () => (await import('./locationManagementMocks.js')).locationNotesApiMock());
vi.mock('../api/forecastApi', () => ({
  updateLocation: vi.fn(),
  addLocation: vi.fn(),
  geocodePlace: vi.fn(),
  enrichLocation: vi.fn(),
  resetLocationFailures: vi.fn(),
  fetchValleyFloorCandidates: vi.fn(),
  fetchValleyFloorCell: vi.fn(),
}));
vi.mock('../api/areaApi', () => ({ setLocationAliases: vi.fn() }));
vi.mock('../api/tideApi', () => ({ fetchTideStats: vi.fn(), fetchAllTideStats: vi.fn() }));

import { geocodePlace, enrichLocation, resetLocationFailures } from '../api/forecastApi';

const REASON = 'Auto-disabled after 3 consecutive failed scheduled runs.';
const SELECTED = {
  id: 5, name: 'Blea Tarn', lat: 54.4, lon: -3.1, enabled: true, solarEventType: ['SUNRISE'], locationType: ['LANDSCAPE'],
  tideType: [], region: null, subRegionName: null, consecutiveFailures: 0, mistProne: false,
};
// A different place from the selected one, so passing the selected place as the failure box's location would show.
const STORED = { ...SELECTED, id: 55, enabled: false, consecutiveFailures: 3, disabledReason: REASON };

/** Real hooks and real children: only the API modules are mocked. */
function Harness({ adding, callbacks, toggle, unroutable, selected, stored }) {
  const editor = useLocationEditor({
    areas: [], subRegions: [], aliasesByLocation: {}, setAliasesByLocation: () => {},
    refreshLocations: async () => {}, refreshAreas: async () => {}, onLocationsChanged: () => {},
  });
  const add = useLocationAdd({ refreshLocations: async () => {}, refreshAreas: async () => {} });
  const failureReset = useLocationFailureReset(() => {});
  const editing = selected != null && editor.editingId === selected.id && editor.values != null;
  return (
    <LocationPanelSlot
      adding={adding}
      editing={editing}
      selected={selected}
      stored={stored}
      editor={editor}
      add={add}
      toggle={toggle}
      failureReset={failureReset}
      unroutable={unroutable}
      regions={[]}
      subRegions={[]}
      aliasesFailed={false}
      onSubmit={callbacks.onSubmit}
      onClose={callbacks.onClose}
      onCancelEdit={editor.cancel}
    />
  );
}

function setup({ adding = false, selected = SELECTED, stored = SELECTED, toggle = {}, unroutable = new Map() } = {}) {
  const callbacks = { onSubmit: vi.fn(), onClose: vi.fn() };
  const toggleProp = { toggle: vi.fn(), pendingIds: new Set(), error: null, ...toggle };
  const view = render(
    <Harness
      adding={adding}
      callbacks={callbacks}
      toggle={toggleProp}
      unroutable={unroutable}
      selected={selected}
      stored={stored}
    />,
  );
  return { callbacks, toggle: toggleProp, view };
}

describe('LocationPanelSlot', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    geocodePlace.mockResolvedValue({ lat: 54.6, lon: -3.1, displayName: 'Latrigg, UK' });
    enrichLocation.mockResolvedValue({
      bortleClass: 3, skyBrightnessSqm: 21.7, elevationMetres: 368, gridLat: 54.6, gridLng: -3.1,
    });
    resetLocationFailures.mockResolvedValue({});
  });

  it('renders the Add location form while adding, ahead of a selection, wired to submit and cancel', async () => {
    const { callbacks } = setup({ adding: true });
    expect(screen.getByTestId('location-add-panel')).toBeInTheDocument();
    expect(screen.queryByTestId('location-view-panel')).toBeNull();
    fireEvent.change(screen.getByTestId('place-name-input'), { target: { value: 'Latrigg' } });
    fireEvent.click(screen.getByTestId('geocode-btn'));
    await screen.findByTestId('location-geocode-result');
    fireEvent.click(screen.getByRole('button', { name: 'Add location' }));
    expect(callbacks.onSubmit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
  });

  it('renders the location panel for the selection, and Edit swaps it for the edit form', () => {
    setup();
    expect(screen.getByTestId('location-view-panel')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByTestId('location-edit-name')).toHaveValue('Blea Tarn');
    expect(screen.queryByTestId('location-view-panel')).toBeNull();
  });

  it('closes the whole panel from the edit form header, and Cancel steps back to the panel', () => {
    const { callbacks } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('location-view-panel')).toBeInTheDocument();
    expect(callbacks.onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: /^Close / }));
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
  });

  it('closes from the location panel', () => {
    const { callbacks } = setup();
    fireEvent.click(screen.getByRole('button', { name: /^Close / }));
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
  });

  it('describes the stored place in the failure box, not the selected one', () => {
    setup({ stored: STORED });
    expect(screen.getByTestId('location-turn-back-on')).toHaveTextContent('Turn back on');
  });

  it('shows no failure box for a selected place with no failures when the stored place is the same', () => {
    setup();
    expect(screen.queryByTestId('location-turn-back-on')).toBeNull();
    expect(screen.queryByTestId('location-reset-failures')).toBeNull();
  });

  it('resets the selected place by name from the failure box', async () => {
    setup({ stored: STORED });
    fireEvent.click(screen.getByTestId('location-turn-back-on'));
    await waitFor(() => expect(resetLocationFailures).toHaveBeenCalledWith('Blea Tarn'));
  });

  it('turns the selected place off through the toggle', () => {
    const { toggle } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    expect(toggle.toggle).toHaveBeenCalledWith(SELECTED);
  });

  it('marks the toggle busy only while this location is pending', () => {
    setup({ toggle: { pendingIds: new Set([5]) } });
    expect(screen.getByRole('button', { name: 'Turn off' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('does not mark the toggle busy for another location pending', () => {
    setup({ toggle: { pendingIds: new Set([9]) } });
    expect(screen.getByRole('button', { name: 'Turn off' })).not.toHaveAttribute('aria-disabled');
  });

  it('shows the toggle error of this location', () => {
    setup({ toggle: { error: { id: 5, message: 'Server said no' } } });
    expect(screen.getByRole('alert')).toHaveTextContent('Server said no');
  });

  it('shows no toggle error that belongs to another location', () => {
    setup({ toggle: { error: { id: 9, message: 'Elsewhere' } } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the drive point flag for the selected place only', () => {
    const flag = { locationId: 5, unroutableHomes: 3, judgedHomes: 3, unroutableBases: 2, judgedBases: 4 };
    setup({ unroutable: new Map([[5, flag]]) });
    expect(screen.getByTestId('location-drive-flag-text'))
      .toHaveTextContent('Needs a drive point · no route from 3 of 3 homes, 2 of 4 bases');
  });

  it('shows no drive point flag when another location is flagged', () => {
    setup({ unroutable: new Map([[9, { locationId: 9 }]]) });
    expect(screen.queryByTestId('location-drive-flag-text')).toBeNull();
  });

  it('renders nothing when nothing is selected and nothing is being added', () => {
    const { view } = setup({ selected: null, stored: null });
    expect(view.container).toBeEmptyDOMElement();
  });
});
