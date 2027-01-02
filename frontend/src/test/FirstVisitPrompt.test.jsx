import React, { useEffect, useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AppOverlays from '../components/app/AppOverlays.jsx';
import useReaderSettings from '../hooks/useReaderSettings.js';
import { usePostcodePrompt } from '../hooks/usePostcodePrompt.js';
import {
  getSettings, lookupPostcode, saveHome, saveInterests,
  markInterestsDismissed, markPostcodePromptDismissed,
} from '../api/settingsApi.js';

/**
 * "What do you shoot?" in the first-visit prompt (night-nav-plan.md, B1): the plan's four rows, driven through the real
 * settings record, hook and overlay.
 */

vi.mock('../api/settingsApi.js', () => ({
  getSettings: vi.fn(), lookupPostcode: vi.fn(), saveHome: vi.fn(), reverseLookupPostcode: vi.fn(),
  saveInterests: vi.fn(), markInterestsDismissed: vi.fn(), markPostcodePromptDismissed: vi.fn(),
  saveMapTideMode: vi.fn(), markPlacesHintDismissed: vi.fn(),
}));
vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn().mockResolvedValue({ enforced: false }) }));

const MORPETH = { postcode: 'NE61 1AA', placeName: 'Morpeth', latitude: 55.17, longitude: -1.69 };
const BASE = {
  homePostcode: 'NE61 1AA', homeLatitude: 55.17, homeLongitude: -1.69, homePlaceName: 'Morpeth',
  postcodePromptDue: false, nightSkyEvents: true, darkSkyNights: false, interestsAsked: true,
};
const NO_HOME = { ...BASE, homePostcode: null, homeLatitude: null, homeLongitude: null, homePlaceName: null };

/** What the page's settings hook last returned. */
const page = { reader: null };
const ROLE = 'PRO_USER';
function App() {
  const settings = useReaderSettings();
  useEffect(() => { page.reader = settings; });
  const [suppressed, setSuppressed] = useState(false);
  const prompt = usePostcodePrompt({
    ...settings, postcodePromptSuppressed: suppressed, suppressPostcodePrompt: () => setSuppressed(true), rewind: null,
  });
  return (
    <div>
      <button type="button">Settings</button>
      <AppOverlays
        settings={{ settingsOpen: false, closeSettings: () => {}, handleSubRegionsSaved: () => {} }}
        reader={settings}
        prompt={prompt}
        role={ROLE}
        rewind={null}
        onSignOut={() => {}}
        onDriveTimesRefreshed={() => {}}
      />
    </div>
  );
}

const mount = async (settings) => {
  getSettings.mockResolvedValue(settings);
  render(<App />);
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
const prompt = () => screen.queryByTestId('postcode-prompt');
const darkSky = () => screen.getByRole('checkbox', { name: /Dark-sky nights/ });
const events = () => screen.getByRole('checkbox', { name: /Night-sky events/ });
const lookUp = async (user) => {
  await user.type(screen.getByTestId('prompt-input'), 'NE61 1AA');
  await user.click(screen.getByTestId('prompt-lookup'));
  await screen.findByTestId('prompt-found');
};

beforeEach(() => {
  vi.clearAllMocks();
  lookupPostcode.mockResolvedValue(MORPETH);
  saveHome.mockResolvedValue({ ...BASE });
  saveInterests.mockImplementation(async (pair) => ({ ...BASE, ...pair, interestsAsked: true }));
  markInterestsDismissed.mockResolvedValue({ ...BASE });
  markPostcodePromptDismissed.mockResolvedValue({ ...NO_HOME });
});

afterEach(() => { page.reader = null; });

describe('the first-visit prompt: which questions', () => {
  it('asks nothing when neither is due', async () => {
    await mount(BASE);
    expect(prompt()).toBeNull();
  });

  it('never prompts for interests an older server does not send, and reads them as the defaults', async () => {
    const old = { homePostcode: 'NE61 1AA', postcodePromptDue: false };
    await mount(old);
    expect(prompt()).toBeNull();
    expect(page.reader.interestsDue).toBe(false);
    expect(page.reader.interests).toEqual({ nightSkyEvents: true, darkSkyNights: false });
  });

  it('keeps today\'s prompt when only the postcode is due', async () => {
    await mount({ ...NO_HOME, postcodePromptDue: true });
    expect(screen.getByRole('dialog', { name: 'Set your home postcode' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('asks the interests alone, with their own heading and no postcode or Pro line', async () => {
    await mount({ ...BASE, interestsAsked: false });
    expect(screen.getByRole('dialog', { name: 'What do you shoot?' })).toBeInTheDocument();
    expect(screen.queryByTestId('prompt-input')).toBeNull();
    expect(screen.queryByTestId('prompt-pro-line')).toBeNull();
    expect(screen.getByRole('checkbox', { name: /Sunrise and sunset/ })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /Sunrise and sunset/ })).toBeChecked();
    expect(events()).toBeChecked();
    expect(darkSky()).not.toBeChecked();
    expect(screen.getByTestId('prompt-primary')).not.toHaveAttribute('aria-disabled');
  });

  it('asks both in one dialog, Save waiting for a place or a changed box', async () => {
    const user = userEvent.setup();
    await mount({ ...NO_HOME, postcodePromptDue: true, interestsAsked: false });
    expect(screen.getByRole('dialog', { name: 'Set your home postcode' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'What do you shoot?' })).toBeInTheDocument();
    expect(screen.getByTestId('prompt-primary')).toBeDisabled();

    await user.click(darkSky());
    expect(screen.getByTestId('prompt-primary')).toBeEnabled();
    await user.click(darkSky());
    expect(screen.getByTestId('prompt-primary')).toBeDisabled();
    await lookUp(user);
    expect(screen.getByTestId('prompt-primary')).toBeEnabled();
  });
});

describe('the first-visit prompt: interests alone', () => {
  const due = { ...BASE, interestsAsked: false };

  it('Save sends the pair, puts it on record and closes', async () => {
    const user = userEvent.setup();
    await mount(due);
    await user.click(darkSky());
    await user.click(screen.getByTestId('prompt-primary'));

    expect(saveInterests).toHaveBeenCalledWith({ nightSkyEvents: true, darkSkyNights: true });
    expect(prompt()).toBeNull();
    expect(page.reader.interests).toEqual({ nightSkyEvents: true, darkSkyNights: true });
    expect(page.reader.interestsDue).toBe(false);
    expect(saveHome).not.toHaveBeenCalled();
  });

  it('a failed Save keeps the prompt and says so; the next one closes it', async () => {
    const user = userEvent.setup();
    saveInterests.mockRejectedValueOnce(new Error('503'));
    await mount(due);
    await user.click(screen.getByTestId('prompt-primary'));

    expect(screen.getByTestId('prompt-save-error')).toHaveTextContent("Couldn't save what you shoot. Try again.");
    await user.click(screen.getByTestId('prompt-primary'));
    expect(prompt()).toBeNull();
  });

  it('holds the boxes and both buttons while the save is out, sending it once', async () => {
    const user = userEvent.setup();
    let release;
    saveInterests.mockReturnValue(new Promise((resolve) => { release = resolve; }));
    await mount(due);
    await user.click(screen.getByTestId('prompt-primary'));

    expect(screen.getByTestId('prompt-primary')).toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByTestId('prompt-primary'));
    await user.click(screen.getByTestId('prompt-secondary'));
    await user.click(darkSky());
    expect(darkSky()).not.toBeChecked();
    expect(saveInterests).toHaveBeenCalledTimes(1);
    expect(markInterestsDismissed).not.toHaveBeenCalled();

    await act(async () => { release({}); });
    expect(prompt()).toBeNull();
  });

  it('Not now records the interests dismissal only, and always closes', async () => {
    const user = userEvent.setup();
    markInterestsDismissed.mockRejectedValue(new Error('503'));
    await mount(due);
    await user.click(screen.getByTestId('prompt-secondary'));

    expect(markInterestsDismissed).toHaveBeenCalledTimes(1);
    expect(markPostcodePromptDismissed).not.toHaveBeenCalled();
    expect(prompt()).toBeNull();
  });
});

describe('the first-visit prompt: both questions', () => {
  const due = { ...NO_HOME, postcodePromptDue: true, interestsAsked: false };

  it('sends the interests, then the home, and closes', async () => {
    const user = userEvent.setup();
    const order = [];
    saveInterests.mockImplementation(async (pair) => { order.push('interests'); return { ...BASE, ...pair }; });
    saveHome.mockImplementation(async () => { order.push('home'); return { ...BASE, homePlaceName: null }; });
    await mount(due);
    await lookUp(user);
    await user.click(screen.getByTestId('prompt-primary'));

    expect(order).toEqual(['interests', 'home']);
    expect(prompt()).toBeNull();
    expect(page.reader.homePlace).toBe('Morpeth');
    expect(markPostcodePromptDismissed).not.toHaveBeenCalled();
  });

  it('with no postcode looked up, saves the interests then dismisses the postcode question', async () => {
    const user = userEvent.setup();
    await mount(due);
    await user.click(darkSky());
    await user.click(screen.getByTestId('prompt-primary'));

    expect(saveInterests).toHaveBeenCalledWith({ nightSkyEvents: true, darkSkyNights: true });
    expect(markPostcodePromptDismissed).toHaveBeenCalledTimes(1);
    expect(saveHome).not.toHaveBeenCalled();
    expect(prompt()).toBeNull();
  });

  it('names a failed home, keeps the prompt whole, and retries only the home', async () => {
    const user = userEvent.setup();
    saveHome.mockRejectedValueOnce(new Error('503'));
    await mount(due);
    await lookUp(user);
    await user.click(screen.getByTestId('prompt-primary'));

    expect(screen.getByTestId('prompt-save-error')).toHaveTextContent("Couldn't save your home postcode. Try again.");
    // The interests landed, so the record says asked — the latched prompt still holds both.
    expect(page.reader.interestsDue).toBe(false);
    expect(screen.getByRole('group', { name: 'What do you shoot?' })).toBeInTheDocument();
    await user.click(screen.getByTestId('prompt-primary'));

    expect(saveInterests).toHaveBeenCalledTimes(1);
    expect(saveHome).toHaveBeenCalledTimes(2);
    expect(prompt()).toBeNull();
  });

  it('names failed interests, sends the home anyway, and retries only the interests', async () => {
    const user = userEvent.setup();
    saveInterests.mockRejectedValueOnce(new Error('503'));
    await mount(due);
    await lookUp(user);
    await user.click(screen.getByTestId('prompt-primary'));

    expect(screen.getByTestId('prompt-save-error')).toHaveTextContent("Couldn't save what you shoot. Try again.");
    expect(saveHome).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId('prompt-primary'));

    expect(saveHome).toHaveBeenCalledTimes(1);
    expect(saveInterests).toHaveBeenCalledTimes(2);
    expect(prompt()).toBeNull();
  });

  it('a box changed after the failure is sent again with the retry', async () => {
    const user = userEvent.setup();
    saveHome.mockRejectedValueOnce(new Error('503'));
    await mount(due);
    await lookUp(user);
    await user.click(screen.getByTestId('prompt-primary'));
    await user.click(darkSky());
    await user.click(screen.getByTestId('prompt-primary'));

    expect(saveInterests).toHaveBeenLastCalledWith({ nightSkyEvents: true, darkSkyNights: true });
    expect(saveInterests).toHaveBeenCalledTimes(2);
  });

  it('unticking what an earlier Save stored can be saved, the postcode dismissal having failed', async () => {
    const user = userEvent.setup();
    markPostcodePromptDismissed.mockRejectedValueOnce(new Error('503'));
    await mount(due);
    await user.click(darkSky());
    await user.click(screen.getByTestId('prompt-primary'));
    await user.click(darkSky());

    expect(screen.getByTestId('prompt-primary')).toBeEnabled();
    await user.click(screen.getByTestId('prompt-primary'));

    expect(saveInterests).toHaveBeenLastCalledWith({ nightSkyEvents: true, darkSkyNights: false });
    expect(prompt()).toBeNull();
  });

  it('a failed dismissal can be retried with the boxes as they were saved', async () => {
    const user = userEvent.setup();
    markPostcodePromptDismissed.mockRejectedValueOnce(new Error('503'));
    await mount(due);
    await user.click(darkSky());
    await user.click(screen.getByTestId('prompt-primary'));
    await user.click(screen.getByTestId('prompt-primary'));

    expect(saveInterests).toHaveBeenCalledTimes(1);
    expect(markPostcodePromptDismissed).toHaveBeenCalledTimes(2);
    expect(prompt()).toBeNull();
  });

  it('a failed postcode dismissal is named too', async () => {
    const user = userEvent.setup();
    markPostcodePromptDismissed.mockRejectedValueOnce(new Error('503'));
    await mount(due);
    await user.click(darkSky());
    await user.click(screen.getByTestId('prompt-primary'));

    expect(screen.getByTestId('prompt-save-error')).toHaveTextContent("Couldn't save your postcode choice. Try again.");
    expect(prompt()).not.toBeNull();
  });

  it('Not now records both dismissals, one failing not stopping the other, and closes', async () => {
    const user = userEvent.setup();
    markPostcodePromptDismissed.mockRejectedValue(new Error('503'));
    await mount(due);
    await user.click(screen.getByTestId('prompt-secondary'));

    expect(markPostcodePromptDismissed).toHaveBeenCalledTimes(1);
    expect(markInterestsDismissed).toHaveBeenCalledTimes(1);
    expect(saveInterests).not.toHaveBeenCalled();
    expect(prompt()).toBeNull();
  });

  it('Escape still does nothing', async () => {
    const user = userEvent.setup();
    await mount(due);
    await user.keyboard('{Escape}');
    expect(prompt()).not.toBeNull();
  });
});
