/**
 * The set-up shared by the location hook and drive-point suites. The vi.mock calls stay in each suite, so this file
 * imports no mocked module.
 */
import { act, fireEvent, screen } from '@testing-library/react';
import { expect, vi } from 'vitest';

/** The forecast API as the editor's hook sees it, every call a fresh mock. */
export function editorForecastApi() {
  return { updateLocation: vi.fn(), fetchValleyFloorCandidates: vi.fn(), fetchValleyFloorCell: vi.fn() };
}

/** The area API as the editor's hook sees it. */
export function editorAreaApi() {
  return { setLocationAliases: vi.fn() };
}

/** A promise settled by the test. */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Starts a call without settling it. */
export function start(fn) {
  let pending;
  act(() => { pending = fn(); });
  return pending;
}

export const LOC = {
  id: 1,
  name: 'Bamburgh',
  lat: 55.6,
  lon: -1.7,
  locationType: ['LANDSCAPE'],
  solarEventType: ['SUNRISE', 'SUNSET'],
  tideType: [],
  region: { id: 2 },
};

export const SUB_REGIONS = [
  { id: 30, kind: 'SUB_REGION', name: 'Coast', locationIds: [1] },
  { id: 31, kind: 'SUB_REGION', name: 'Hills', locationIds: [9] },
];

/** The props of useLocationEditor, with everything loaded. */
export function editorProps(overrides = {}) {
  return {
    areas: SUB_REGIONS,
    subRegions: SUB_REGIONS,
    aliasesByLocation: { 1: ['Castle', 'Bamburgh Castle'] },
    setAliasesByLocation: vi.fn(),
    refreshLocations: vi.fn().mockResolvedValue(undefined),
    refreshAreas: vi.fn().mockResolvedValue(undefined),
    onLocationsChanged: vi.fn(),
    ...overrides,
  };
}

/** Opens a location's panel from its row, then its edit form (the view must be mounted). */
export async function openEdit(id) {
  fireEvent.click(await screen.findByTestId(`locations-row-${id}`));
  fireEvent.click(await screen.findByTestId(`edit-location-${id}`));
}

/** A SEASCAPE with a floor, a tide point, a drive point, a region and a sub-region: every control the form has. */
export const FULL_PLACE = {
  id: 9, name: 'Latrigg', lat: 54.6, lon: -3.1, enabled: true,
  solarEventType: ['SUNRISE', 'SUNSET'], locationType: ['SEASCAPE'], tideType: ['HIGH', 'LOW'],
  region: { id: 2 }, elevationMetres: 190, overlooksWater: true, mistProne: false,
  valleyFloorMetres: 90, valleyFloorLat: 54.61, valleyFloorLng: -3.12, tideLat: 54.62, tideLng: -3.13,
  drivePointName: 'Keswick', drivePointLat: 54.6, drivePointLon: -3.13,
};

/** Every form control in a panel except the ways out of it (Cancel and the close mark). */
export function formControls(panel) {
  return [...panel.querySelectorAll('input, select, textarea, button')]
    .filter((el) => !/(-cancel|-close)$/.test(el.dataset.testid ?? ''))
    .filter((el) => !/^Close/.test(el.getAttribute('aria-label') ?? ''));
}

/** True when a control tells the reader it is held, or was already unusable. */
export function isHeldControl(el) {
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') return true;
  return el.matches('input:not([type="checkbox"]), textarea') && el.readOnly;
}

/** Tries to change or press every control. */
export function pokeControls(controls) {
  controls.forEach((el) => {
    if (el.type === 'checkbox' || el.tagName === 'BUTTON') fireEvent.click(el);
    else if (el.tagName === 'SELECT') fireEvent.change(el, { target: { value: el.options[0].value } });
    else {
      fireEvent.change(el, { target: { value: el.type === 'number' ? '7' : 'typed' } });
      fireEvent.keyDown(el, { key: 'Enter' });
    }
  });
}

/** What the form shows: every control's value, tick and pressed state. */
export function formSnapshot(panel) {
  return formControls(panel).map((el) => [
    el.dataset.testid ?? el.textContent, el.value, el.checked ?? null, el.getAttribute('aria-pressed'),
  ]);
}

/** Every control in a panel is held, and nothing pressed or typed changes what it shows. */
export function expectFormHeld(panel) {
  const controls = formControls(panel);
  const before = formSnapshot(panel);
  expect(controls.filter((el) => !isHeldControl(el)).map((el) => el.outerHTML)).toEqual([]);
  pokeControls(controls);
  expect(formSnapshot(panel)).toEqual(before);
}

/** A held button keeps focus through the refusal that releases it, and the message is announced. */
export async function expectRefusalKeepsFocus(button, refuse) {
  button.focus();
  expect(button).toHaveAttribute('aria-disabled', 'true');
  expect(button).not.toBeDisabled();
  await act(async () => { refuse(); });
  expect(button).toHaveFocus();
  expect(button).not.toHaveAttribute('aria-disabled');
  expect(screen.getByRole('alert')).toHaveTextContent('No.');
}
