/**
 * The drive-point field on its own, pinned before its lookup and results were split out. LocationDrivePoint.test.jsx
 * drives it through the whole view.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

vi.mock('../api/driveTimesAdminApi.js', () => ({ fetchDrivePointPlaces: vi.fn() }));

import { fetchDrivePointPlaces } from '../api/driveTimesAdminApi.js';
import DrivePointField from '../components/locations/DrivePointField.jsx';
import { deferred } from './locationHookKit.js';

const PLACE = { name: 'Glenridding', detail: 'Village', lat: 54.5442, lon: -2.9505, distanceKm: 4.62 };
const BARE = { name: 'Patterdale', lat: 54.5, lon: -2.95, distanceKm: 8 };

const id = (part) => screen.getByTestId(part ? `drive-${part}` : 'drive');
const query = (part) => screen.queryByTestId(`drive-${part}`);

function draw(overrides = {}) {
  const props = {
    value: null, onChange: vi.fn(), paste: { name: '', coords: '' }, onPaste: vi.fn(), lat: '54.6', lon: '-3.13', testIdPrefix: 'drive', ...overrides,
  };
  const view = render(<DrivePointField {...props} />);
  return { ...view, props, redraw: (next) => view.rerender(<DrivePointField {...props} {...next} />) };
}

const type = (text) => fireEvent.change(id('query'), { target: { value: text } });
const press = () => fireEvent.click(id('lookup'));

/** Types and presses Look up, resolving the reply at once. */
async function lookUp(places, text = 'Glen') {
  fetchDrivePointPlaces.mockResolvedValueOnce(places);
  type(text);
  await act(async () => { press(); });
}

async function settle(held, how, value) {
  await act(async () => {
    held[how](value);
    await held.promise.catch(() => {});
  });
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('what the field shows', () => {
  it('shows None, the optional hint, and no status, results or error line', () => {
    draw();

    expect(screen.getByText('Drive point')).toBeInTheDocument();
    expect(id('none')).toHaveTextContent('None');
    expect(id()).not.toHaveAttribute('data-required');
    expect(id('help')).toHaveTextContent(
      'The nearest village or car park, if no road reaches the pin. Drive times are measured to it.',
    );
    expect(id('help')).toHaveClass('text-ink-3');
    expect(id('query')).not.toHaveAttribute('aria-invalid');
    expect(query('status')).toBeNull();
    expect(query('results')).toBeNull();
    expect(query('error')).toBeNull();
  });

  it('is required, with its own sentence, when a save was refused', () => {
    draw({ required: true });

    expect(screen.getByText('Drive point (required)')).toBeInTheDocument();
    expect(id()).toHaveAttribute('data-required', 'true');
    expect(id('help')).toHaveTextContent('No road route reaches this place. Choose the nearest village or car park.');
    expect(id('help')).toHaveClass('text-danger');
    expect(id('query')).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows the point held, to four decimal places, with a Clear button', () => {
    draw({ value: { name: 'Glenridding', lat: '54.5', lon: -2.950512 } });

    expect(id('name')).toHaveTextContent('Glenridding');
    expect(id()).toHaveTextContent('54.5000, -2.9505');
    expect(id('clear')).toHaveTextContent('Clear');
    expect(query('none')).toBeNull();
  });

  it('puts the server\'s sentence under the field, with the caller\'s test id when given', () => {
    const { redraw } = draw({ error: 'Refused.' });
    expect(id('error')).toHaveTextContent('Refused.');

    redraw({ errorTestId: 'location-edit-error' });

    expect(screen.getByTestId('location-edit-error')).toHaveTextContent('Refused.');
    expect(query('error')).toBeNull();
  });
});

describe('when a lookup can be made', () => {
  it.each([
    ['nothing typed', '', {}],
    ['only spaces', '   ', {}],
    ['no latitude', 'Glen', { lat: '' }],
    ['a longitude out of range', 'Glen', { lon: '200' }],
  ])('refuses with %s, by button and by Enter', (_name, text, overrides) => {
    draw(overrides);
    type(text);

    fireEvent.keyDown(id('query'), { key: 'Enter' });

    expect(id('lookup')).toBeDisabled();
    expect(fetchDrivePointPlaces).not.toHaveBeenCalled();
  });

  it('asks with the trimmed text and the numbers typed for the pin', async () => {
    fetchDrivePointPlaces.mockResolvedValue([]);
    draw({ lat: '54.6 ', lon: -3.13 });
    type('  Glen  ');

    await act(async () => { press(); });

    expect(fetchDrivePointPlaces).toHaveBeenCalledWith('Glen', 54.6, -3.13);
  });

  it('keeps Enter from submitting the form, and leaves other keys alone', () => {
    draw();
    type('Glen');
    fetchDrivePointPlaces.mockReturnValue(deferred().promise);

    expect(fireEvent.keyDown(id('query'), { key: 'a' })).toBe(true);
    expect(fetchDrivePointPlaces).not.toHaveBeenCalled();
    let handled;
    act(() => { handled = fireEvent.keyDown(id('query'), { key: 'Enter' }); });
    expect(handled).toBe(false);
    expect(fetchDrivePointPlaces).toHaveBeenCalledTimes(1);
  });

  it('says it is looking up and will not ask twice', () => {
    fetchDrivePointPlaces.mockReturnValue(deferred().promise);
    draw();
    type('Glen');
    act(() => { press(); });

    expect(id('lookup')).toHaveTextContent('Looking up…');
    expect(id('lookup')).toHaveAttribute('aria-disabled', 'true');
    press();
    fireEvent.keyDown(id('query'), { key: 'Enter' });
    expect(fetchDrivePointPlaces).toHaveBeenCalledTimes(1);
  });

  it('drops the last results as the next lookup starts', async () => {
    draw();
    await lookUp([PLACE]);
    fetchDrivePointPlaces.mockReturnValue(deferred().promise);

    act(() => { press(); });
    expect(query('results')).toBeNull();
  });

  it('clears the last status as the next lookup starts', async () => {
    draw();
    await lookUp([]);
    expect(id('status')).toHaveTextContent('No matching place within 25 km');
    fetchDrivePointPlaces.mockReturnValue(deferred().promise);

    act(() => { press(); });

    expect(query('status')).toBeNull();
  });
});

describe('the results', () => {
  it('lists each place with its detail and distance, keeping the buttons over a redraw', async () => {
    const { redraw } = draw();
    await lookUp([PLACE, BARE]);

    expect(id('result-0')).toHaveTextContent('Glenridding, Village · 4.6 km');
    expect(id('result-1').textContent).toBe('Patterdale · 8.0 km');
    expect(id('results').children).toHaveLength(2);
    expect(query('status')).toBeNull();
    const first = id('result-0');

    redraw({ required: true });

    expect(id('result-0')).toBe(first);
  });

  it('draws no list for an empty reply', async () => {
    draw();
    await lookUp([]);

    expect(query('results')).toBeNull();
  });

  it('hands over only the name and point of the one picked, and empties the search', async () => {
    const { props } = draw();
    await lookUp([PLACE]);

    fireEvent.click(id('result-0'));

    expect(props.onChange).toHaveBeenCalledExactlyOnceWith({ name: 'Glenridding', lat: 54.5442, lon: -2.9505 });
    expect(query('results')).toBeNull();
    expect(id('query')).toHaveValue('');
  });

  it('keeps the typed text on Clear, and drops the results and status', async () => {
    const { props } = draw({ value: { name: 'Old', lat: 1, lon: 2 } });
    await lookUp([PLACE]);

    fireEvent.click(id('clear'));

    expect(props.onChange).toHaveBeenCalledExactlyOnceWith(null);
    expect(id('query')).toHaveValue('Glen');
    expect(query('results')).toBeNull();
    await lookUp([]);
    fireEvent.click(id('clear'));
    expect(query('status')).toBeNull();
  });
});

describe('a reply that no longer belongs', () => {
  it.each([
    ['resolve', [PLACE]],
    ['reject', new Error('late')],
  ])('is dropped after Clear, leaving the field ready (%s)', async (how, value) => {
    const held = deferred();
    fetchDrivePointPlaces.mockReturnValue(held.promise);
    draw({ value: { name: 'Old', lat: 1, lon: 2 } });
    type('Glen');
    act(() => { press(); });

    fireEvent.click(id('clear'));
    expect(id('lookup')).toHaveTextContent('Look up');
    await settle(held, how, value);

    expect(query('results')).toBeNull();
    expect(query('status')).toBeNull();
  });

  it('does not end the busy state of a newer lookup', async () => {
    const first = deferred();
    fetchDrivePointPlaces.mockReturnValueOnce(first.promise).mockReturnValueOnce(deferred().promise);
    draw({ value: { name: 'Old', lat: 1, lon: 2 } });
    type('Glen');
    act(() => { press(); });
    fireEvent.click(id('clear'));
    act(() => { press(); });

    await settle(first, 'resolve', [PLACE]);

    expect(id('lookup')).toHaveTextContent('Looking up…');
    expect(query('results')).toBeNull();
  });
});

describe('DrivePointField while a save is out (held)', () => {
  const POINT = { name: 'Old', lat: 1, lon: 2 };

  it('looks nothing up, by button or Enter, and dims the query it will not edit', () => {
    const { redraw } = draw();
    type('Glen');
    redraw({ held: true });

    press();
    fireEvent.keyDown(id('query'), { key: 'Enter' });
    type('Other');

    expect(fetchDrivePointPlaces).not.toHaveBeenCalled();
    expect(id('query')).toHaveValue('Glen');
    expect(id('query')).toHaveAttribute('readonly');
    expect(id('query')).toHaveClass('opacity-80');
    expect(id('lookup')).toHaveAttribute('aria-disabled', 'true');
  });

  it('keeps the results and picks none of them', async () => {
    const { redraw, props } = draw();
    await lookUp([PLACE, BARE]);
    redraw({ held: true });

    fireEvent.click(id('result-0'));

    expect(props.onChange).not.toHaveBeenCalled();
    expect(id('result-0')).toHaveAttribute('aria-disabled', 'true');
    expect(id('query')).toHaveValue('Glen');
  });

  it('clears nothing, neither the point nor the results', async () => {
    const { redraw, props } = draw({ value: POINT });
    await lookUp([PLACE]);
    redraw({ held: true });

    fireEvent.click(id('clear'));

    expect(props.onChange).not.toHaveBeenCalled();
    expect(id('clear')).toHaveAttribute('aria-disabled', 'true');
    expect(query('results')).not.toBeNull();
  });
});
