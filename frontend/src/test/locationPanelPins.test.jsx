/**
 * What the location panel draws and does, pinned before it was cut into smaller pieces (frontend-debt-plan.md D3).
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import LocationPanel from '../components/locations/LocationPanel.jsx';

vi.mock('../api/locationNotesApi', async () => (await import('./locationManagementMocks.js')).locationNotesApiMock());
vi.mock('../api/tideApi', () => ({ fetchTideStats: vi.fn(() => new Promise(() => {})), fetchAllTideStats: vi.fn() }));

const PLACE = {
  id: 9, name: 'Latrigg', lat: 54.6, lon: -3.1, enabled: true, solarEventType: ['SUNRISE'], locationType: ['LANDSCAPE'],
  tideType: [], region: { id: 2, name: 'Lakes' }, subRegionName: 'Coast', consecutiveFailures: 0, mistProne: false,
  elevationMetres: 190, gridLat: 54.625, gridLng: -3.125,
};

const EVERYTHING = {
  ...PLACE, drivePointName: 'Keswick', valleyFloorMetres: 90, valleyFloorLat: 54.61, valleyFloorLng: -3.12,
  tideLat: 54.62, tideLng: -3.13,
};

const callbacks = () => ({ onClose: vi.fn(), onEdit: vi.fn(), onToggle: vi.fn(), onReset: vi.fn() });

function draw(location = PLACE, extra = {}) {
  const fns = callbacks();
  const view = render(<LocationPanel location={location} {...fns} {...extra} />);
  return { fns, view };
}

/** The label of each row of the Place section, in order. */
const placeLabels = () => within(screen.getByTestId('location-place')).getAllByRole('term').map((t) => t.textContent);

describe('the Place section', () => {
  it('lists region to grid cell when the place has no drive point, floor or tide point', () => {
    draw();
    expect(placeLabels()).toEqual(['Region', 'Sub-region', 'Coordinates', 'Elevation', 'Grid cell']);
  });

  it('puts Drive to before Elevation, then Valley floor and Tide point at the end', () => {
    draw(EVERYTHING);
    expect(placeLabels())
      .toEqual(['Region', 'Sub-region', 'Coordinates', 'Drive to', 'Elevation', 'Grid cell', 'Valley floor', 'Tide point']);
    const values = within(screen.getByTestId('location-place')).getAllByRole('definition').map((d) => d.textContent);
    expect(values).toEqual([
      'Lakes', 'Coast', '54.600, -3.100', 'KeswickEdit', '190 m', '54.625, -3.125', '90 m at 54.610, -3.120',
      '54.620, -3.130',
    ]);
  });

  it('opens the form from the Drive to Edit button and from the Shooting one', () => {
    const { fns } = draw(EVERYTHING);
    fireEvent.click(screen.getByTestId('location-drive-to-edit'));
    fireEvent.click(screen.getByTestId('edit-location-9'));
    expect(fns.onEdit).toHaveBeenCalledTimes(2);
  });

  it('draws a dash for each missing value, and a valley floor with no point as a dash', () => {
    draw({ ...PLACE, region: null, subRegionName: null, elevationMetres: null, gridLat: null, valleyFloorMetres: 0 });
    const values = within(screen.getByTestId('location-place')).getAllByRole('definition').map((d) => d.textContent);
    expect(values.slice(0, 2)).toEqual(['—', '—']);
    expect(values.slice(3)).toEqual(['—', '—', '0 m at —']);
  });

  it('keeps an elevation of 0 and a tide point on Greenwich', () => {
    draw({ ...PLACE, elevationMetres: 0, tideLat: 0, tideLng: 0 });
    const values = within(screen.getByTestId('location-place')).getAllByRole('definition').map((d) => d.textContent);
    expect(values[3]).toBe('0 m');
    expect(values[values.length - 1]).toBe('0.000, 0.000');
  });
});

describe('the sections', () => {
  it('come in the order failure box, drive flag, Shooting, Place, Sky, Tides, actions', () => {
    const failing = { ...EVERYTHING, locationType: ['SEASCAPE'], consecutiveFailures: 2 };
    draw(failing, { unroutable: { reason: 'NO_ROUTE', homes: 1, bases: 0 } });
    const sections = ['location-failure-box', 'location-drive-flag', 'location-shooting', 'location-place', 'location-sky',
      'location-tides', 'location-actions'];
    const nodes = sections.map((id) => screen.getByTestId(id));
    nodes.slice(1).forEach((node, i) => {
      expect(nodes[i].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  it('leaves out the failure box, the drive flag and the tides of a quiet inland place', () => {
    draw();
    ['location-failure-box', 'location-drive-flag', 'location-tides', 'location-toggle-error']
      .forEach((id) => expect(screen.queryByTestId(id)).not.toBeInTheDocument());
  });
});

describe('the Location actions row', () => {
  const button = () => screen.getByTestId('toggle-enabled-9');

  it('turns off an enabled place, and says so', () => {
    const { fns } = draw();
    expect(screen.getByTestId('location-actions')).toHaveTextContent('Left out of forecast runs until you turn it back on.');
    expect(button()).toHaveTextContent('Turn off');
    expect(button()).not.toHaveAttribute('aria-disabled');
    expect(button().className)
      .toBe('btn-secondary shrink-0 text-xs max-[639px]:min-h-11 aria-disabled:cursor-not-allowed aria-disabled:opacity-50');
    fireEvent.click(button());
    expect(fns.onToggle).toHaveBeenCalledWith(PLACE);
  });

  it('keeps the same button, focused, when the place turns off and on again', () => {
    const { view, fns } = draw();
    const first = button();
    first.focus();
    view.rerender(<LocationPanel location={{ ...PLACE, enabled: false }} {...fns} />);
    expect(button()).toBe(first);
    expect(first).toHaveFocus();
    expect(first).toHaveTextContent('Turn on');
    expect(screen.getByTestId('location-actions')).not.toHaveTextContent('Left out of forecast runs');
  });

  it('is aria-disabled, never disabled, and does nothing while a toggle is out', () => {
    const { fns } = draw(PLACE, { toggling: true });
    expect(button()).toHaveAttribute('aria-disabled', 'true');
    expect(button()).toBeEnabled();
    fireEvent.click(button());
    expect(fns.onToggle).not.toHaveBeenCalled();
  });

  it('shows the refusal under the action as an alert, inside the section', () => {
    draw(PLACE, { toggleError: 'Not allowed.' });
    const node = screen.getByTestId('location-toggle-error');
    expect(node).toHaveAttribute('role', 'alert');
    expect(node).toHaveTextContent('Not allowed.');
    expect(screen.getByTestId('location-actions')).toContainElement(node);
    expect(node.className).toBe('mt-1 text-xs text-danger');
  });
});
