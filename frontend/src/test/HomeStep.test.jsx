import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import HomeStep from '../components/register/HomeStep.jsx';
import { lookupPostcode, markPostcodePromptDismissed, saveHome, saveInterests } from '../api/settingsApi.js';

vi.mock('../api/settingsApi.js', () => ({
  lookupPostcode: vi.fn(), saveHome: vi.fn(), saveInterests: vi.fn(), markPostcodePromptDismissed: vi.fn(),
}));

const MORPETH = { postcode: 'NE61 1AA', placeName: 'Morpeth', latitude: 55.17, longitude: -1.69 };

/** The page's part: it holds the boxes. */
function Page({ onSaved = vi.fn(), onSkip = vi.fn(() => Promise.resolve()) }) {
  const [interests, setInterests] = useState({ nightSkyEvents: true, darkSkyNights: false });
  return <HomeStep interests={interests} onInterestsChange={setInterests} onSaved={onSaved} onSkip={onSkip} />;
}

describe('HomeStep', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    saveInterests.mockResolvedValue({});
    saveHome.mockResolvedValue({});
    markPostcodePromptDismissed.mockResolvedValue({});
  });

  it('asks where home is and what the reader shoots, and hands Skip to the page', () => {
    const skip = vi.fn(() => Promise.resolve());
    render(<Page onSkip={skip} />);

    expect(screen.getByTestId('home-step')).toHaveTextContent("Where's home?");
    expect(screen.getByTestId('home-input')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'What do you shoot?' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Sunrise and sunset/ })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /Night-sky events/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Dark-sky nights/ })).not.toBeChecked();
    expect(screen.getByText('You can change this in Settings.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));

    expect(skip).toHaveBeenCalledTimes(1);
  });

  it('saves the interests then the home, then carries on', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    lookupPostcode.mockResolvedValue(MORPETH);
    const order = [];
    saveInterests.mockImplementation(async () => { order.push('interests'); return {}; });
    saveHome.mockImplementation(async () => { order.push('home'); return {}; });
    render(<Page onSaved={() => { order.push('saved'); onSaved(); }} />);

    await user.type(screen.getByTestId('home-input'), 'NE61 1AA');
    await user.click(screen.getByTestId('home-lookup'));
    await user.click(await screen.findByTestId('home-primary'));

    expect(order).toEqual(['interests', 'home', 'saved']);
    expect(saveInterests).toHaveBeenCalledWith({ nightSkyEvents: true, darkSkyNights: false });
    expect(markPostcodePromptDismissed).not.toHaveBeenCalled();
  });

  it('Save is live once a box changes; with no postcode it saves interests and dismisses the postcode', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    render(<Page onSaved={onSaved} />);
    expect(screen.getByTestId('home-primary')).toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: /Dark-sky nights/ }));
    await user.click(screen.getByTestId('home-primary'));

    expect(saveInterests).toHaveBeenCalledWith({ nightSkyEvents: true, darkSkyNights: true });
    expect(markPostcodePromptDismissed).toHaveBeenCalledTimes(1);
    expect(saveHome).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('names the failed half, stays on the step, and retries only that half', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    lookupPostcode.mockResolvedValue(MORPETH);
    saveHome.mockRejectedValueOnce(new Error('503'));
    render(<Page onSaved={onSaved} />);

    await user.type(screen.getByTestId('home-input'), 'NE61 1AA');
    await user.click(screen.getByTestId('home-lookup'));
    await user.click(await screen.findByTestId('home-primary'));

    expect(screen.getByTestId('home-save-error')).toHaveTextContent("Couldn't save your home postcode. Try again.");
    expect(onSaved).not.toHaveBeenCalled();
    await user.click(screen.getByTestId('home-primary'));

    expect(saveInterests).toHaveBeenCalledTimes(1);
    expect(saveHome).toHaveBeenCalledTimes(2);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });
});
