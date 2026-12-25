import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PostcodeCapture from '../components/auth/PostcodeCapture.jsx';
import { lookupPostcode, saveHome } from '../api/settingsApi.js';

vi.mock('../api/settingsApi.js', () => ({
  lookupPostcode: vi.fn(),
  saveHome: vi.fn(),
  reverseLookupPostcode: vi.fn(),
}));

const MORPETH = { postcode: 'NE61 1AA', placeName: 'Morpeth, Northumberland', latitude: 55.17, longitude: -1.69 };

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const mount = (props = {}) => {
  render(
    <PostcodeCapture
      heading="Where's home?"
      sub="Your postcode sets your light times."
      primaryLabel="Save and continue"
      secondaryLabel="Skip for now"
      onSaved={vi.fn()}
      onSkip={vi.fn()}
      testIdPrefix="home"
      {...props}
    />,
  );
};

const lookUp = async (user) => {
  await user.type(screen.getByTestId('home-input'), 'NE61 1AA');
  await user.click(screen.getByTestId('home-lookup'));
};

const installGeolocation = (getCurrentPosition) => {
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
};

/** A lookup, then a save left out, so Change can be pressed while it is. */
const saveThenChange = async (user) => {
  const save = deferred();
  lookupPostcode.mockResolvedValue(MORPETH);
  saveHome.mockReturnValue(save.promise);
  await lookUp(user);
  await user.click(screen.getByTestId('home-primary'));
  await user.click(screen.getByTestId('home-change'));
  await act(async () => { save.reject(new Error('503')); });
};

describe('PostcodeCapture: focus, node identity and held controls', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    delete navigator.geolocation;
  });

  it('keeps one button node for Look up and Change, there and back', async () => {
    const user = userEvent.setup();
    lookupPostcode.mockResolvedValue(MORPETH);
    mount();
    const button = screen.getByTestId('home-lookup');

    await lookUp(user);

    expect(screen.getByTestId('home-change')).toBe(button);

    await user.click(button);

    expect(screen.getByTestId('home-lookup')).toBe(button);
  });

  it('leaves focus where the reader moved it while the lookup was out', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    lookupPostcode.mockReturnValue(pending.promise);
    mount();
    await user.type(screen.getByTestId('home-input'), 'NE61 1AA{Enter}');
    screen.getByTestId('home-secondary').focus();

    await act(async () => { pending.resolve(MORPETH); });

    expect(screen.getByTestId('home-secondary')).toHaveFocus();
  });

  it('a location failure that arrives after a typed lookup does not take focus', async () => {
    const user = userEvent.setup();
    let refuse;
    installGeolocation(vi.fn((_ok, fail) => { refuse = fail; }));
    lookupPostcode.mockRejectedValue(new Error('no'));
    mount();
    await user.click(screen.getByTestId('home-use-location'));
    await lookUp(user);
    screen.getByTestId('home-secondary').focus();

    await act(async () => { refuse({ code: 1 }); });

    expect(screen.getByTestId('home-secondary')).toHaveFocus();
  });

  it('holds the field, Look up and the location link while a skip is out', async () => {
    const user = userEvent.setup();
    const pending = deferred();
    installGeolocation(vi.fn());
    mount({ onSkip: () => pending.promise });
    await user.type(screen.getByTestId('home-input'), 'NE61');

    await user.click(screen.getByTestId('home-secondary'));

    expect(screen.getByTestId('home-input')).toBeDisabled();
    expect(screen.getByTestId('home-lookup')).toBeDisabled();
    expect(screen.getByTestId('home-use-location')).toBeDisabled();
    await act(async () => { pending.resolve(); });
    expect(screen.getByTestId('home-input')).toBeEnabled();
  });

  it('holds both actions until the consumer has finished with the save', async () => {
    const user = userEvent.setup();
    const consumer = deferred();
    lookupPostcode.mockResolvedValue(MORPETH);
    saveHome.mockResolvedValue({ homePlaceName: null });
    mount({ onSaved: () => consumer.promise });
    await lookUp(user);

    await user.click(screen.getByTestId('home-primary'));

    expect(screen.getByTestId('home-primary')).toBeDisabled();
    expect(screen.getByTestId('home-secondary')).toBeDisabled();
    await act(async () => { consumer.resolve(); });
    expect(screen.getByTestId('home-secondary')).toBeEnabled();
  });

  it('a save that fails after Change says so, and the next lookup clears it', async () => {
    const user = userEvent.setup();
    mount();
    await saveThenChange(user);
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save. Try again.");

    lookupPostcode.mockReturnValue(deferred().promise);
    await user.click(screen.getByTestId('home-lookup'));

    expect(screen.queryByTestId('home-save-error')).toBeNull();
  });

  it('Change clears the message of a failed save', async () => {
    const user = userEvent.setup();
    lookupPostcode.mockResolvedValue(MORPETH);
    saveHome.mockRejectedValue(new Error('503'));
    mount();
    await lookUp(user);
    await user.click(screen.getByTestId('home-primary'));
    expect(screen.getByTestId('home-save-error')).toBeInTheDocument();

    await user.click(screen.getByTestId('home-change'));

    expect(screen.queryByTestId('home-save-error')).toBeNull();
  });

  it('a failed lookup after a location refusal reads Invalid postcode, not the location sentence', async () => {
    const user = userEvent.setup();
    installGeolocation(vi.fn((_ok, fail) => fail({ code: 1 })));
    lookupPostcode.mockRejectedValue(new Error('no'));
    mount();
    await user.click(screen.getByTestId('home-use-location'));

    await lookUp(user);

    expect(screen.getByRole('alert')).toHaveTextContent('Invalid postcode');
  });

  it('a save that fails after Change is cleared by Use my location too', async () => {
    const user = userEvent.setup();
    installGeolocation(vi.fn());
    mount();
    await saveThenChange(user);
    expect(screen.getByTestId('home-save-error')).toBeInTheDocument();

    await user.click(screen.getByTestId('home-use-location'));

    expect(screen.queryByTestId('home-save-error')).toBeNull();
  });
});
