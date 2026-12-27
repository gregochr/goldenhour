import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, render, screen, fireEvent, waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UserSettingsModal from '../components/UserSettingsModal.jsx';
import { mockOpenGuide } from './guideContextMock.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

vi.mock('../api/settingsApi', () => ({
  getSettings: vi.fn(),
  lookupPostcode: vi.fn(),
  saveHome: vi.fn(),
  refreshDriveTimes: vi.fn(),
  reverseLookupPostcode: vi.fn(),
}));

vi.mock('../api/accountApi', () => ({ deleteAccount: vi.fn() }));
vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn().mockResolvedValue({ enforced: false, limit: 3, picks: [], options: [], suggested: [], status: 'FIRST_CHOICE' }), saveSubRegions: vi.fn() }));

import { deleteAccount } from '../api/accountApi';
import {
  getSettings, lookupPostcode, saveHome, refreshDriveTimes,
  reverseLookupPostcode,
} from '../api/settingsApi';

const PRO_SETTINGS = {
  username: 'alice',
  email: 'alice@example.com',
  role: 'PRO_USER',
  homePostcode: 'EH1 1BB',
  homePlaceName: 'Edinburgh',
  driveTimesCalculatedAt: null,
};

const ADMIN_SETTINGS = { ...PRO_SETTINGS, role: 'ADMIN', username: 'admin' };

const LITE_SETTINGS = {
  username: 'bob',
  email: 'bob@example.com',
  role: 'LITE_USER',
  homePostcode: null,
  homePlaceName: null,
  driveTimesCalculatedAt: null,
};

const LITE_WITH_HOME = {
  ...LITE_SETTINGS,
  homePostcode: 'SW1A 1AA',
  homePlaceName: 'Westminster',
};

/** A request the test settles by hand, so a negative can wait for it to have landed. */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/**
 * Settles a hand-held save inside an AWAITED act, so its continuation — the only place the
 * dialog reports a save — has run before a "not reported" assertion reads the spy.
 */
async function land(settle) {
  await act(async () => { settle(); });
}

function renderModal(props = {}) {
  const onClose = vi.fn();
  const onDriveTimesRefreshed = vi.fn();
  const result = render(
    <UserSettingsModal onClose={onClose} onDriveTimesRefreshed={onDriveTimesRefreshed} {...props} />,
  );
  return { ...result, onClose, onDriveTimesRefreshed };
}

describe('UserSettingsModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ---------------------------------------------------------------------------
  // Loading & error states
  // ---------------------------------------------------------------------------

  it('shows loading text while fetching settings', () => {
    getSettings.mockReturnValue(new Promise(() => {})); // never resolves
    renderModal();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('shows error message when settings fetch fails', async () => {
    getSettings.mockRejectedValue(new Error('fail'));
    renderModal();
    await waitFor(() => expect(screen.getByText('Failed to load settings.')).toBeInTheDocument());
  });

  // ---------------------------------------------------------------------------
  // Profile section — all roles
  // ---------------------------------------------------------------------------

  it('renders username and role badge for PRO_USER', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByText('alice')).toBeInTheDocument());
    expect(screen.getByTestId('settings-role-badge')).toHaveTextContent('Pro');
  });

  it('renders Admin badge for ADMIN', async () => {
    getSettings.mockResolvedValue(ADMIN_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-role-badge')).toHaveTextContent('Admin'));
  });

  it('renders Lite badge for LITE_USER', async () => {
    getSettings.mockResolvedValue(LITE_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-role-badge')).toHaveTextContent('Lite'));
  });

  it('renders email when present', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByText('alice@example.com')).toBeInTheDocument());
  });

  // ---------------------------------------------------------------------------
  // PRO / ADMIN — interactive home location & drive times
  // ---------------------------------------------------------------------------

  it('shows current home location for PRO user', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-home-current')).toHaveTextContent('Edinburgh'));
  });

  it('still autofocuses the postcode field when asked, over the dialog\'s own focus', async () => {
    // The shared Modal focuses its container on open. This consumer's own effect runs after and
    // must win — the whole point of focusing the CONTAINER rather than hunting for a first control
    // was that a consumer stays free to place focus itself. Found by its name, because the name is
    // what a screen reader announces on landing — not the heading above the field. No postcode
    // saved: the only state in which the routes that ask for this field exist.
    getSettings.mockResolvedValue(LITE_SETTINGS);
    renderModal({ focusField: 'postcode' });
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Home location' })).toHaveFocus());
  });

  it('selects a postcode the read brings back, so typing replaces it rather than adding to it', async () => {
    // The routes that ask for this field exist only while the page knows of no saved postcode, but
    // the dialog reads the server afresh on opening — so a postcode saved since, on another device,
    // arrives already in the field.
    getSettings.mockResolvedValue(PRO_SETTINGS);
    renderModal({ focusField: 'postcode' });
    const field = await screen.findByRole('textbox', { name: 'Home location' });

    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toHaveValue('EH1 1BB');
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe('EH1 1BB'.length);
  });

  // ---------------------------------------------------------------------------
  // Accessible names
  //
  // The postcode field's only name was its placeholder: the name of last resort, an instruction
  // rather than a name, and out of sight whenever the field holds a value. It is the one control
  // the "set a postcode" nudge and the map's ⌂ exist to land a reader on, so the heading above it
  // names it. The radius slider had a real label, but its hint ran into it — "Local radiusHow far
  // counts as close to home." — so the label's first span names it and the hint describes it.
  // ---------------------------------------------------------------------------

  describe('accessible names — the postcode field and the radius slider', () => {
    beforeEach(() => {
      // Reset, not cleared: an implementation from another test must not answer here.
      getSettings.mockReset();
    });

    it('names the empty postcode field by its section heading, not by its placeholder', async () => {
      // Empty is the state the nudge and the ⌂ land on — they exist only with no postcode saved.
      getSettings.mockResolvedValue(LITE_SETTINGS);
      renderModal();

      const field = await screen.findByRole('textbox', { name: 'Home location' });

      expect(field).toHaveValue('');
      // The visible hint is untouched — and no longer the name.
      expect(field).toHaveAttribute('placeholder', 'Enter UK postcode');
      expect(screen.queryByRole('textbox', { name: 'Enter UK postcode' })).toBeNull();
    });

    it('keeps that name while the field holds a saved postcode, where the placeholder is hidden', async () => {
      getSettings.mockResolvedValue(PRO_SETTINGS);
      renderModal();

      expect(await screen.findByRole('textbox', { name: 'Home location' })).toHaveValue('EH1 1BB');
    });

    it('names the radius slider by its label alone, and describes it with the hint', async () => {
      getSettings.mockResolvedValue(PRO_SETTINGS);
      renderModal();

      const slider = await screen.findByRole('slider', { name: 'Local radius' });

      expect(slider).toHaveAccessibleDescription('How far counts as close to home.');
    });

    it('keeps the radius value on one line in a wider phone column', async () => {
      getSettings.mockResolvedValue(PRO_SETTINGS);
      renderModal();

      await screen.findByRole('slider', { name: 'Local radius' });

      expect(screen.getByTestId('settings-radius-value')).toHaveClass('max-[639px]:w-[5.5rem]', 'max-[639px]:whitespace-nowrap');
    });

    it('separates the radius label\'s words in its own text, not only in the slider\'s name', async () => {
      // Reading mode, copy and `innerText` take the label's text, not the slider's name — and read
      // "Local radiusHow far…" while the only gap between the two was the hint's margin.
      getSettings.mockResolvedValue(PRO_SETTINGS);
      renderModal();
      await screen.findByRole('slider', { name: 'Local radius' });

      const label = screen.getByText('Local radius').closest('label');

      expect(label).toHaveTextContent(/^Local radius How far counts as close to home\.$/);
    });

    it('keeps that space in a fixed box standing in for the margin, so the hint does not move', async () => {
      // jsdom has no layout, so this pins what the browser measurement found rather than the pixels:
      // the space renders only under `whitespace-pre` (otherwise it collapses and the text is glued
      // again), its box is the 0.5rem the margin was, and the hint no longer adds a margin on top.
      // Hidden from assistive tech, the space would separate nothing for the readers it is for.
      getSettings.mockResolvedValue(PRO_SETTINGS);
      renderModal();
      await screen.findByRole('slider', { name: 'Local radius' });

      const gap = screen.getByTestId('settings-radius-label-gap');

      expect(gap).toHaveClass('inline-block', 'w-2', 'whitespace-pre');
      expect(gap).not.toHaveAttribute('aria-hidden');
      expect(screen.getByText('How far counts as close to home.')).not.toHaveClass('ml-2');
    });
  });

  it('postcode input is enabled for PRO user', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-postcode-input')).not.toBeDisabled());
  });

  it('lookup button is enabled for PRO user with postcode', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-lookup-btn')).not.toBeDisabled());
  });

  it('refresh drive times button is enabled for PRO user with home and no prior calculation', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).not.toBeDisabled());
  });

  it('refresh drive times button is disabled when postcode unchanged since last calculation', async () => {
    getSettings.mockResolvedValue({ ...PRO_SETTINGS, driveTimesCalculatedAt: '2026-04-01T10:00:00Z' });
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).toBeDisabled());
  });

  it('refresh button treats differently-formatted same postcode as unchanged', async () => {
    // Saved as "EH1 1BB" — drive times already calculated; normalised comparison should match
    getSettings.mockResolvedValue({ ...PRO_SETTINGS, homePostcode: 'EH1 1BB', driveTimesCalculatedAt: '2026-04-01T10:00:00Z' });
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).toBeDisabled());
  });

  it('does not show upsell text for PRO user', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByText('alice')).toBeInTheDocument());
    expect(screen.queryByText(/Upgrade to Pro/)).not.toBeInTheDocument();
  });

  it('does not show upsell text for ADMIN', async () => {
    getSettings.mockResolvedValue(ADMIN_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByText('admin')).toBeInTheDocument());
    expect(screen.queryByText(/Upgrade to Pro/)).not.toBeInTheDocument();
  });

  it('home location wrapper has no greyed-out class for PRO user', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-postcode-input')).toBeInTheDocument());
    const input = screen.getByTestId('settings-postcode-input');
    // The wrapper div is the grandparent of the input (input → flex div → wrapper div)
    const wrapper = input.closest('.flex.gap-2').parentElement;
    expect(wrapper).not.toHaveClass('opacity-45');
    expect(wrapper).not.toHaveClass('pointer-events-none');
  });

  // ---------------------------------------------------------------------------
  // LITE — greyed out, disabled, upsell
  // ---------------------------------------------------------------------------

  // The postcode is FREE, and these three are the assertions that say so. It was Pro-gated on the
  // reasoning that it exists for the drive times it feeds; it also feeds the masthead's light rule,
  // whose empty state sends the reader here to set one. A nudge landing on a disabled input is a
  // dead end, and the band would stay dim for exactly the accounts the nudge is written for.
  it('lets a LITE user type a postcode — the light rule is free', async () => {
    getSettings.mockResolvedValue(LITE_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-postcode-input')).toBeEnabled());
  });

  it('lets a LITE user look up and save a postcode', async () => {
    getSettings.mockResolvedValue(LITE_SETTINGS);
    lookupPostcode.mockResolvedValue({
      postcode: 'NE66 1NG', latitude: 55.413, longitude: -1.706, placeName: 'Alnwick',
    });
    saveHome.mockResolvedValue({ ...LITE_SETTINGS, homePostcode: 'NE66 1NG' });
    renderModal();

    await waitFor(() => expect(screen.getByTestId('settings-postcode-input')).toBeEnabled());
    fireEvent.change(screen.getByTestId('settings-postcode-input'), { target: { value: 'NE66 1NG' } });
    fireEvent.click(screen.getByTestId('settings-lookup-btn'));

    await waitFor(() => expect(screen.getByTestId('settings-save-home-btn')).toBeEnabled());
    fireEvent.click(screen.getByTestId('settings-save-home-btn'));

    // The whole point of the ungating: the request actually goes out for a LITE account.
    await waitFor(() => expect(saveHome).toHaveBeenCalledWith('NE66 1NG', 55.413, -1.706, null));
  });

  it('greys out and disables the local radius for a LITE user', async () => {
    // The split moved one level down rather than away: light times free, drive times and the
    // radius they are ranked by still Pro.
    getSettings.mockResolvedValue(LITE_WITH_HOME);
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-radius-slider')).toBeDisabled());
    expect(screen.getByTestId('settings-local-radius')).toHaveClass('opacity-45');
    expect(screen.getByTestId('settings-local-radius')).toHaveClass('pointer-events-none');
  });

  it('refresh drive times button is disabled for LITE user', async () => {
    getSettings.mockResolvedValue(LITE_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).toBeDisabled());
  });

  it('shows upsell text for LITE user', async () => {
    getSettings.mockResolvedValue(LITE_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByText(
      'Your postcode sets your light times. Pro accounts also get drive times from home.',
    )).toBeInTheDocument());
  });

  it('says nothing about upgrading anywhere — the App Store forbids a pointer at a web purchase', async () => {
    // Task 14: the sentence names what Pro accounts get and links nowhere. The old wording is gone.
    getSettings.mockResolvedValue(LITE_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-modal')).toHaveTextContent('Pro accounts also get'));
    expect(screen.getByTestId('settings-modal')).not.toHaveTextContent(/upgrade/i);
    expect(screen.getByTestId('settings-modal').querySelector('a')).toBeNull();
  });

  it('does not grey the home location block for LITE user', async () => {
    // The inverse of the assertion this replaced. Stated as "no greyed ancestor" rather than as a
    // class check on one element, because the gate was a WRAPPER — reinstating it anywhere between
    // the input and the section would restore the dead end without failing a narrower test.
    getSettings.mockResolvedValue(LITE_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-postcode-input')).toBeInTheDocument());
    expect(screen.getByTestId('settings-postcode-input').closest('.opacity-45')).toBeNull();
    expect(screen.getByTestId('settings-lookup-btn').closest('.opacity-45')).toBeNull();
  });

  it('drive times wrapper is greyed out for LITE user', async () => {
    getSettings.mockResolvedValue(LITE_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).toBeInTheDocument());
    const btn = screen.getByTestId('settings-refresh-drive-btn');
    const wrapper = btn.closest('.opacity-45');
    expect(wrapper).toBeInTheDocument();
    expect(wrapper).toHaveClass('pointer-events-none');
  });

  it('section headers remain visible (not inside greyed wrapper) for LITE user', async () => {
    getSettings.mockResolvedValue(LITE_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByText('Home location')).toBeInTheDocument());
    const homeHeader = screen.getByText('Home location');
    expect(homeHeader.closest('.opacity-45')).toBeNull();
    const driveHeader = screen.getByText('Drive times');
    expect(driveHeader.closest('.opacity-45')).toBeNull();
  });

  // ---------------------------------------------------------------------------
  // Postcode lookup flow (PRO)
  // ---------------------------------------------------------------------------

  it('calls lookupPostcode on button click', async () => {
    getSettings.mockResolvedValue({ ...PRO_SETTINGS, homePostcode: null });
    lookupPostcode.mockResolvedValue({ postcode: 'EH1 1BB', placeName: 'Edinburgh', latitude: 55.95, longitude: -3.19 });
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-postcode-input')).toBeInTheDocument());
    fireEvent.change(screen.getByTestId('settings-postcode-input'), { target: { value: 'EH1 1BB' } });
    fireEvent.click(screen.getByTestId('settings-lookup-btn'));
    await waitFor(() => expect(lookupPostcode).toHaveBeenCalledWith('EH1 1BB'));
    expect(screen.getByTestId('settings-lookup-result')).toBeInTheDocument();
    expect(screen.getByText('Edinburgh')).toBeInTheDocument();
  });

  it('calls lookupPostcode on Enter key', async () => {
    getSettings.mockResolvedValue({ ...PRO_SETTINGS, homePostcode: null });
    lookupPostcode.mockResolvedValue({ postcode: 'EH1 1BB', placeName: 'Edinburgh', latitude: 55.95, longitude: -3.19 });
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-postcode-input')).toBeInTheDocument());
    fireEvent.change(screen.getByTestId('settings-postcode-input'), { target: { value: 'EH1 1BB' } });
    fireEvent.keyDown(screen.getByTestId('settings-postcode-input'), { key: 'Enter' });
    await waitFor(() => expect(lookupPostcode).toHaveBeenCalledWith('EH1 1BB'));
  });

  it('shows lookup error on failure', async () => {
    getSettings.mockResolvedValue({ ...PRO_SETTINGS, homePostcode: null });
    lookupPostcode.mockRejectedValue({ response: { status: 400 } });
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-postcode-input')).toBeInTheDocument());
    fireEvent.change(screen.getByTestId('settings-postcode-input'), { target: { value: 'INVALID' } });
    fireEvent.click(screen.getByTestId('settings-lookup-btn'));
    await waitFor(() => expect(screen.getByTestId('settings-lookup-error')).toHaveTextContent('Invalid postcode'));
  });

  // ---------------------------------------------------------------------------
  // Save home flow (PRO)
  // ---------------------------------------------------------------------------

  it('saves home location after lookup', async () => {
    const lookupData = { postcode: 'EH1 1BB', placeName: 'Edinburgh', latitude: 55.95, longitude: -3.19 };
    getSettings.mockResolvedValue({ ...PRO_SETTINGS, homePostcode: null });
    lookupPostcode.mockResolvedValue(lookupData);
    saveHome.mockResolvedValue({ ...PRO_SETTINGS, homePostcode: 'EH1 1BB', homePlaceName: 'Edinburgh' });
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-postcode-input')).toBeInTheDocument());
    fireEvent.change(screen.getByTestId('settings-postcode-input'), { target: { value: 'EH1 1BB' } });
    fireEvent.click(screen.getByTestId('settings-lookup-btn'));
    await waitFor(() => expect(screen.getByTestId('settings-save-home-btn')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('settings-save-home-btn'));
    await waitFor(() => expect(saveHome).toHaveBeenCalledWith('EH1 1BB', 55.95, -3.19, null));
    // After save, lookup result disappears and current home shows
    await waitFor(() => expect(screen.getByTestId('settings-home-current')).toHaveTextContent('Edinburgh'));
  });

  // ---------------------------------------------------------------------------
  // Drive time refresh flow (PRO)
  // ---------------------------------------------------------------------------

  it('shows spinner during drive time refresh', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    refreshDriveTimes.mockReturnValue(new Promise(() => {})); // never resolves
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('settings-refresh-drive-btn'));
    await waitFor(() => expect(screen.getByText('Calculating drive times…')).toBeInTheDocument());
  });

  it('shows success screen after drive time refresh', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    refreshDriveTimes.mockResolvedValue({ locationsUpdated: 12, calculatedAt: '2026-04-02T10:00:00Z' });
    const { onDriveTimesRefreshed } = renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('settings-refresh-drive-btn'));
    await waitFor(() => expect(screen.getByText(/12 locations updated/)).toBeInTheDocument());
    expect(onDriveTimesRefreshed).toHaveBeenCalled();
  });

  it('dismisses success screen and returns to settings', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    refreshDriveTimes.mockResolvedValue({ locationsUpdated: 5, calculatedAt: '2026-04-02T10:00:00Z' });
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('settings-refresh-drive-btn'));
    await waitFor(() => expect(screen.getByTestId('settings-refresh-dismiss')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('settings-refresh-dismiss'));
    await waitFor(() => expect(screen.getByTestId('settings-postcode-input')).toBeInTheDocument());
  });

  it('shows refresh error on 429', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    refreshDriveTimes.mockRejectedValue({ response: { status: 429, data: { error: 'Rate limited' } } });
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('settings-refresh-drive-btn'));
    await waitFor(() => expect(screen.getByTestId('settings-refresh-error')).toHaveTextContent('Rate limited'));
  });

  it('shows generic refresh error on 500', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    refreshDriveTimes.mockRejectedValue({ response: { status: 500 } });
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('settings-refresh-drive-btn'));
    await waitFor(() => expect(screen.getByTestId('settings-refresh-error')).toHaveTextContent('Something went wrong'));
  });

  // ---------------------------------------------------------------------------
  // Close behaviour
  // ---------------------------------------------------------------------------

  it('calls onClose when close button clicked', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    const { onClose } = renderModal();
    await waitFor(() => expect(screen.getByLabelText('Close Settings')).toBeInTheDocument());
    fireEvent.click(screen.getByLabelText('Close Settings'));
    expect(onClose).toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------
  // Drive time calc time formatting
  // ---------------------------------------------------------------------------

  it('shows last calculated time', async () => {
    const fiveMinAgo = new Date(Date.now() - 5 * 60000).toISOString();
    getSettings.mockResolvedValue({ ...PRO_SETTINGS, driveTimesCalculatedAt: fiveMinAgo });
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-drive-calc-time')).toHaveTextContent('5 min ago'));
  });

  it('refresh button enables after saving a different postcode', async () => {
    // Start with drive times already calculated for EH1 1BB
    getSettings.mockResolvedValue({ ...PRO_SETTINGS, driveTimesCalculatedAt: '2026-04-01T10:00:00Z' });
    lookupPostcode.mockResolvedValue({ postcode: 'NE1 7RU', placeName: 'Newcastle', latitude: 54.97, longitude: -1.61 });
    saveHome.mockResolvedValue({ ...PRO_SETTINGS, homePostcode: 'NE1 7RU', homePlaceName: 'Newcastle', driveTimesCalculatedAt: '2026-04-01T10:00:00Z' });
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).toBeDisabled());
    // Look up and save a different postcode
    fireEvent.change(screen.getByTestId('settings-postcode-input'), { target: { value: 'NE1 7RU' } });
    fireEvent.click(screen.getByTestId('settings-lookup-btn'));
    await waitFor(() => expect(screen.getByTestId('settings-save-home-btn')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('settings-save-home-btn'));
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).not.toBeDisabled());
  });

  it('refresh button disables again after successful refresh', async () => {
    // No prior calculation — button starts enabled
    getSettings.mockResolvedValue(PRO_SETTINGS);
    refreshDriveTimes.mockResolvedValue({ locationsUpdated: 5, calculatedAt: '2026-04-02T10:00:00Z' });
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).not.toBeDisabled());
    fireEvent.click(screen.getByTestId('settings-refresh-drive-btn'));
    // Success screen → dismiss
    await waitFor(() => expect(screen.getByTestId('settings-refresh-dismiss')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('settings-refresh-dismiss'));
    // Back to settings — button should now be disabled (postcode matches)
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).toBeDisabled());
  });

  it('refresh button enables after first-time postcode save', async () => {
    // First-time user: no home, no drive times calculated
    getSettings.mockResolvedValue({ ...PRO_SETTINGS, homePostcode: null, driveTimesCalculatedAt: null });
    lookupPostcode.mockResolvedValue({ postcode: 'EH1 1BB', placeName: 'Edinburgh', latitude: 55.95, longitude: -3.19 });
    saveHome.mockResolvedValue({ ...PRO_SETTINGS, homePostcode: 'EH1 1BB', homePlaceName: 'Edinburgh' });
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).toBeDisabled());
    // Look up and save a postcode
    fireEvent.change(screen.getByTestId('settings-postcode-input'), { target: { value: 'EH1 1BB' } });
    fireEvent.click(screen.getByTestId('settings-lookup-btn'));
    await waitFor(() => expect(screen.getByTestId('settings-save-home-btn')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('settings-save-home-btn'));
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).not.toBeDisabled());
  });

  it('refresh button stays disabled for LITE user even if postcode would differ', async () => {
    // LITE user with home but no prior calculation — postcodeChanged would be true for PRO
    getSettings.mockResolvedValue(LITE_WITH_HOME);
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).toBeDisabled());
  });

  it('refresh button stays enabled after failed refresh (postcode still differs)', async () => {
    // No prior calculation — button starts enabled
    getSettings.mockResolvedValue(PRO_SETTINGS);
    refreshDriveTimes.mockRejectedValue({ response: { status: 429, data: { error: 'Rate limited' } } });
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).not.toBeDisabled());
    fireEvent.click(screen.getByTestId('settings-refresh-drive-btn'));
    await waitFor(() => expect(screen.getByTestId('settings-refresh-error')).toBeInTheDocument());
    // Button should still be enabled — drive times were not actually updated
    expect(screen.getByTestId('settings-refresh-drive-btn')).not.toBeDisabled();
  });

  it('shows "Set a home location first." when no home set', async () => {
    getSettings.mockResolvedValue({ ...PRO_SETTINGS, homePostcode: null });
    renderModal();
    await waitFor(() => expect(screen.getByText('Set a home location first.')).toBeInTheDocument());
    expect(screen.getByTestId('settings-refresh-drive-btn')).toBeDisabled();
  });

  // ---------------------------------------------------------------------------
  // Map colours (Fell F3a): the verdict scale and its setting are gone
  // ---------------------------------------------------------------------------

  it('has no Map colours section: there is one score ramp, so nothing to choose', async () => {
    getSettings.mockResolvedValue(LITE_SETTINGS);
    renderModal();
    await waitFor(() => expect(screen.getByTestId('settings-refresh-drive-btn')).toBeInTheDocument());
    expect(screen.queryByText('Map colours')).toBeNull();
    expect(screen.queryByTestId('settings-map-colour-verdict')).toBeNull();
    expect(screen.queryByTestId('settings-map-colour-temp')).toBeNull();
    expect(screen.queryByTestId('settings-colour-status')).toBeNull();
  });

  // ---------------------------------------------------------------------------
  // The dialog's answers: how the page hears of the reader's settings after mount
  //
  // `App`'s `useReaderSettings` reads the settings once, on mount, and after that takes what this
  // dialog reports: its own read on opening (`startSettingsRead`, which numbers the read as it is
  // asked and returns what its answer is reported through), a saved postcode (`onHomeSaved`), a
  // recalculation's new stamp (`onDriveTimesRecalculated`) It
  // compares each with its record and moves a counter only on a real change. So each report must
  // carry the server's answer, arrive when that answer lands rather than when a button is pressed,
  // and not arrive at all for a close or a failed save.
  // ---------------------------------------------------------------------------

  const LOOKUP_MORPETH = {
    postcode: 'NE61 1AA', placeName: 'Morpeth', latitude: 55.17, longitude: -1.69,
  };
  /** A saved home with coordinates, which the radius slider needs before it will save. */
  const PRO_WITH_COORDS = {
    ...PRO_SETTINGS, homeLatitude: 55.95, homeLongitude: -3.19, localRadiusMiles: 22,
  };

  /** Renders the dialog with every report spied on; `reportRead` is what the read reports through. */
  function renderReporting() {
    const reportRead = vi.fn();
    const startSettingsRead = vi.fn(() => reportRead);
    const onHomeSaved = vi.fn();
    const onDriveTimesRecalculated = vi.fn();
    return {
      ...renderModal({
        startSettingsRead, onHomeSaved, onDriveTimesRecalculated,
      }),
      startSettingsRead,
      reportRead,
      onHomeSaved,
      onDriveTimesRecalculated,
    };
  }

  /** Looks a postcode up and presses Save — the dialog's one home-save path. */
  async function saveNewPostcode() {
    fireEvent.change(await screen.findByTestId('settings-postcode-input'), {
      target: { value: LOOKUP_MORPETH.postcode },
    });
    fireEvent.click(screen.getByTestId('settings-lookup-btn'));
    fireEvent.click(await screen.findByTestId('settings-save-home-btn'));
  }

  describe('startSettingsRead — the dialog\'s own read', () => {
    beforeEach(() => {
      getSettings.mockReset();
    });

    it('starts its read as it is asked, and reports what it read once it lands', async () => {
      // Started before the answer, so the page can number the read by when it was ASKED.
      const read = deferred();
      getSettings.mockReturnValue(read.promise);
      const { startSettingsRead, reportRead } = renderReporting();
      expect(startSettingsRead).toHaveBeenCalledTimes(1);
      expect(reportRead).not.toHaveBeenCalled();

      await land(() => read.resolve(PRO_SETTINGS));

      // Control: the form is drawn from it.
      expect(screen.getByTestId('settings-home-current')).toHaveTextContent('Edinburgh');
      expect(reportRead).toHaveBeenCalledTimes(1);
      expect(reportRead).toHaveBeenCalledWith(PRO_SETTINGS);
      expect(startSettingsRead).toHaveBeenCalledTimes(1);
    });

    it('does not report a read that failed — a failure is no news of the settings', async () => {
      const read = deferred();
      getSettings.mockReturnValue(read.promise);
      const { reportRead } = renderReporting();

      await land(() => read.reject(new Error('502')));

      expect(screen.getByText('Failed to load settings.')).toBeInTheDocument(); // control
      expect(reportRead).not.toHaveBeenCalled();
    });

    it('reads once however often the callback changes', async () => {
      // The read is made once, from a mount effect. Keyed on the callback, it would read again on
      // every re-render that handed a fresh one — each read a new, and newer, answer to the page.
      const read = deferred();
      getSettings.mockReturnValue(read.promise);
      const report = vi.fn();
      const first = vi.fn(() => report);
      const second = vi.fn(() => vi.fn());
      const { rerender } = render(<UserSettingsModal onClose={vi.fn()} startSettingsRead={first} />);
      rerender(<UserSettingsModal onClose={vi.fn()} startSettingsRead={second} />);

      await land(() => read.resolve(PRO_SETTINGS));

      expect(getSettings).toHaveBeenCalledTimes(1);
      expect(first).toHaveBeenCalledTimes(1);
      expect(second).not.toHaveBeenCalled();
      expect(report).toHaveBeenCalledWith(PRO_SETTINGS);
    });
  });

  describe('onHomeSaved — the settings a successful save leaves', () => {
    beforeEach(() => {
      // Reset, not cleared: an implementation from another describe must not answer here.
      getSettings.mockReset().mockResolvedValue(PRO_SETTINGS);
      lookupPostcode.mockReset().mockResolvedValue(LOOKUP_MORPETH);
      saveHome.mockReset();
      refreshDriveTimes.mockReset();
    });

    it('reports a saved postcode once — when the save lands, not when Save is pressed', async () => {
      const save = deferred();
      saveHome.mockReturnValue(save.promise);
      const { onHomeSaved } = renderReporting();

      await saveNewPostcode();
      expect(onHomeSaved).not.toHaveBeenCalled();

      await land(() => save.resolve({
        ...PRO_SETTINGS, homePostcode: 'NE61 1AA', homeLatitude: 55.17, homeLongitude: -1.69,
        homePlaceName: null,
      }));

      expect(onHomeSaved).toHaveBeenCalledTimes(1);
      expect(onHomeSaved).toHaveBeenCalledWith(expect.objectContaining({
        homePostcode: 'NE61 1AA', homeLatitude: 55.17, homeLongitude: -1.69,
      }));
    });

    it('names the saved home from the lookup, since the save itself does not geocode', async () => {
      // Without it the page's tick line, and this dialog, read the bare postcode.
      const save = deferred();
      saveHome.mockReturnValue(save.promise);
      const { onHomeSaved } = renderReporting();

      await saveNewPostcode();
      await land(() => save.resolve({
        ...PRO_SETTINGS, homePostcode: 'NE61 1AA', homeLatitude: 55.17, homeLongitude: -1.69,
        homePlaceName: null,
      }));

      expect(onHomeSaved).toHaveBeenCalledWith(expect.objectContaining({ homePlaceName: 'Morpeth' }));
      expect(screen.getByTestId('settings-home-current')).toHaveTextContent('Morpeth');
    });

    it('does not report a recalculation — that is a new stamp, not a home', async () => {
      // Reported as the dialog's copy of the home, it put back a home a save landing under the
      // spinner had just replaced.
      const recalc = deferred();
      refreshDriveTimes.mockReturnValue(recalc.promise);
      const { onHomeSaved, onDriveTimesRecalculated } = renderReporting();

      fireEvent.click(await screen.findByTestId('settings-refresh-drive-btn'));
      await land(() => recalc.resolve({ locationsUpdated: 12, calculatedAt: '2026-04-02T10:00:00Z' }));

      expect(onDriveTimesRecalculated).toHaveBeenCalledTimes(1); // control: it landed and reported
      expect(onHomeSaved).not.toHaveBeenCalled();
    });

    it('does not report a close — closing changes nothing', async () => {
      const { onClose, onHomeSaved } = renderReporting();
      await screen.findByTestId('settings-postcode-input');

      fireEvent.click(screen.getByRole('button', { name: 'Close Settings' }));

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onHomeSaved).not.toHaveBeenCalled();
    });

    it('does not report a radius save — nothing on the page reads the radius', async () => {
      getSettings.mockResolvedValue(PRO_WITH_COORDS);
      const save = deferred();
      saveHome.mockReturnValue(save.promise);
      const { onHomeSaved } = renderReporting();

      fireEvent.mouseUp(await screen.findByTestId('settings-radius-slider'), { target: { value: '30' } });
      // The radius save really went out — without that this passes for a radius never committed.
      expect(saveHome).toHaveBeenCalledWith('EH1 1BB', 55.95, -3.19, 30);
      expect(screen.getByTestId('settings-radius-status')).toHaveTextContent('Saving…');

      await land(() => save.resolve({ ...PRO_WITH_COORDS, localRadiusMiles: 30 }));

      // Control: the save landed — its "Saving…" is gone.
      expect(screen.getByTestId('settings-radius-status').textContent).toBe('');
      expect(onHomeSaved).not.toHaveBeenCalled();
    });

    it('does not report a postcode save that failed — nothing changed', async () => {
      const save = deferred();
      saveHome.mockReturnValue(save.promise);
      const { onHomeSaved } = renderReporting();

      await saveNewPostcode();
      expect(screen.getByTestId('settings-save-home-btn')).toHaveTextContent('Saving…');
      await land(() => save.reject(new Error('502')));

      // Control: the failure landed — the button is back from "Saving…" for a retry.
      expect(screen.getByTestId('settings-save-home-btn')).toHaveTextContent('Save');
      expect(screen.getByTestId('settings-save-home-btn')).not.toHaveTextContent('Saving');
      expect(onHomeSaved).not.toHaveBeenCalled();
    });

    it('still reports a postcode save that lands after the dialog has closed', async () => {
      // Why the dialog reports from the save and not from the close: the reader can close it while
      // the save is still out, and the save's continuation outlives the dialog.
      const save = deferred();
      saveHome.mockReturnValue(save.promise);
      const { onHomeSaved, unmount } = renderReporting();

      await saveNewPostcode();
      unmount();
      expect(onHomeSaved).not.toHaveBeenCalled();

      await land(() => save.resolve({
        ...PRO_SETTINGS, homePostcode: 'NE61 1AA', homeLatitude: 55.17, homeLongitude: -1.69,
      }));

      expect(onHomeSaved).toHaveBeenCalledTimes(1);
    });
  });

  describe('onDriveTimesRecalculated — a recalculation\'s new stamp', () => {
    beforeEach(() => {
      getSettings.mockReset().mockResolvedValue(PRO_SETTINGS);
      lookupPostcode.mockReset().mockResolvedValue(LOOKUP_MORPETH);
      saveHome.mockReset();
      refreshDriveTimes.mockReset();
    });

    it('reports the new stamp once — when the recalculation lands, not when it is pressed', async () => {
      const recalc = deferred();
      refreshDriveTimes.mockReturnValue(recalc.promise);
      const { onDriveTimesRecalculated } = renderReporting();

      fireEvent.click(await screen.findByTestId('settings-refresh-drive-btn'));
      expect(onDriveTimesRecalculated).not.toHaveBeenCalled();

      await land(() => recalc.resolve({ locationsUpdated: 12, calculatedAt: '2026-04-02T10:00:00Z' }));

      expect(screen.getByText(/12 locations updated/)).toBeInTheDocument(); // control
      expect(onDriveTimesRecalculated).toHaveBeenCalledTimes(1);
      expect(onDriveTimesRecalculated).toHaveBeenCalledWith('2026-04-02T10:00:00Z');
    });

    it('does not report a recalculation that failed — nothing changed', async () => {
      const recalc = deferred();
      refreshDriveTimes.mockReturnValue(recalc.promise);
      const { onDriveTimesRecalculated } = renderReporting();

      fireEvent.click(await screen.findByTestId('settings-refresh-drive-btn'));
      await land(() => recalc.reject({ response: { status: 500 } }));

      expect(screen.getByText('Something went wrong — please try again.')).toBeInTheDocument();
      expect(onDriveTimesRecalculated).not.toHaveBeenCalled();
    });

    it('does not report a postcode save — a move is not a recalculation', async () => {
      const save = deferred();
      saveHome.mockReturnValue(save.promise);
      const { onDriveTimesRecalculated, onHomeSaved } = renderReporting();

      await saveNewPostcode();
      await land(() => save.resolve({
        ...PRO_SETTINGS, homePostcode: 'NE61 1AA', homeLatitude: 55.17, homeLongitude: -1.69,
      }));

      expect(onHomeSaved).toHaveBeenCalledTimes(1); // control: the save landed and reported
      expect(onDriveTimesRecalculated).not.toHaveBeenCalled();
    });
  });

});

/**
 * Where focus goes when a step of the dialog takes away the control the reader pressed.
 *
 * <p>From an accessibility review of #842: a save removed its own Save button, the drive-time
 * refresh swapped the whole body for a spinner and back, and a radio fieldset disabled while saving — each dropped the reader on `<body>` inside an open dialog, so the next
 * Tab walked the page behind the backdrop.
 *
 * <p>⚠️ <b>Two assertions per busy control, and the second is the one that bites.</b> Measured:
 * jsdom does NOT move focus off a control that becomes `disabled` (the browsers all do — Chromium
 * at once, WebKit and Firefox within a few frames), so `toHaveFocus()` alone passes against the
 * old `disabled={saving}`. `not.toBeDisabled()` is what fails there.
 *
 * <p>Every request is held by hand and settled inside an AWAITED `act`, so each landing has run
 * and committed before its assertion (`frontend-test-standards.md`, "A late response is only
 * dropped once it has landed"); the dialog's own mount frame is spent first, so no pending
 * `useDialogFocus` frame can move focus mid-test.
 */
describe('UserSettingsModal — where focus goes when a step removes what the reader pressed', () => {
  /** A promise the test settles by hand. */
  const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    // The component awaits every one it is handed; this only keeps the teardown's rejection of one
    // a test never handed over from reading as an unhandled error.
    promise.catch(() => {});
    return { promise, resolve, reject };
  };
  /** Settles a held request and lets its continuation commit. */
  const land = async (fn) => { await act(async () => { fn(); }); };
  /**
   * Presses a control the way a keyboard reader does — focus first, then activate. `fireEvent.click`
   * alone never moves focus in jsdom, so a test that skipped this would start from `<body>` and
   * prove nothing about where a press leaves the reader.
   */
  const press = (el) => { el.focus(); fireEvent.click(el); };
  // Requests a test leaves open are settled when it ends, so none can land in the next one — by
  // REJECTING them, the one outcome every handler here takes without reading a payload.
  let open = [];
  const hold = () => { const d = deferred(); open.push(d); return d; };
  let elsewhere = null;

  beforeEach(() => {
    // Reset, not cleared: `mockClear` keeps implementations — `…Once` queues included — so a
    // queue one test left unconsumed would answer the next test's first request.
    [getSettings, lookupPostcode, saveHome, refreshDriveTimes]
      .forEach((fn) => fn.mockReset());
    open = [];
  });
  afterEach(async () => {
    await act(async () => { open.forEach((d) => d.reject(new Error('test over'))); });
    elsewhere?.remove();
    elsewhere = null;
  });

  /** Renders the dialog on `settings` and spends its mount frame. */
  const openDialog = async (settings, props = {}) => {
    getSettings.mockResolvedValue(settings);
    renderModal(props);
    const dialog = screen.getByRole('dialog', { name: 'Settings' });
    // The mount frame focuses the root once — spent here so it cannot fire mid-test and supply a
    // position the code under test did not.
    await waitFor(() => expect(dialog).toHaveFocus());
    return dialog;
  };

  const LOOKUP = { postcode: 'NE1 7RU', placeName: 'Newcastle', latitude: 54.97, longitude: -1.61 };

  /** Opens on a PRO account with no home and gets as far as the lookup result's Save button. */
  const toSaveButton = async () => {
    await openDialog({ ...PRO_SETTINGS, homePostcode: null, homePlaceName: null });
    lookupPostcode.mockResolvedValue(LOOKUP);
    fireEvent.change(await screen.findByTestId('settings-postcode-input'), { target: { value: 'NE1 7RU' } });
    fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
    return screen.findByRole('button', { name: 'Save' });
  };

  describe('saving a home', () => {
    it('⚠️ lands the reader on the line naming the new home, not on <body>', async () => {
      const save = await toSaveButton();
      const request = hold();
      saveHome.mockReturnValue(request.promise);
      press(save);

      await land(() => request.resolve({ ...PRO_SETTINGS, homePostcode: 'NE1 7RU', homePlaceName: 'Newcastle' }));

      expect(save.isConnected, 'precondition: the Save button went with the lookup result').toBe(false);
      const home = screen.getByTestId('settings-home-current');
      expect(home).toHaveTextContent('Newcastle');
      expect(home).toHaveFocus();
      // A place focus is PUT, never a tab stop.
      expect(home).toHaveAttribute('tabindex', '-1');
      // The indicator is an OUTLINE, which forced-colours mode keeps and a box-shadow ring loses.
      // jsdom paints nothing (`css: false`), so the classes are what can be pinned here; how they
      // render — in forced colours too — was measured in a browser.
      expect(home).toHaveClass('focus-visible:outline-2', 'focus-visible:outline-focus');
      expect(home).not.toHaveClass('focus-visible:ring-2');
    });

    it('⚠️ lands the reader in the same commit that removes the Save button — not a task later', async () => {
      // Layout, not passive: in between, focus sits on <body> and a keypress lands there. A parent's
      // layout effect runs after its child's in the same commit, so it sees where that commit left
      // focus: the home line with a layout effect, <body> with a passive one.
      const seen = [];
      function Page() {
        const [saves, setSaves] = React.useState(0);
        React.useLayoutEffect(() => { if (saves > 0) seen.push(document.activeElement); }, [saves]);
        return <UserSettingsModal onClose={() => {}} onHomeSaved={() => setSaves((n) => n + 1)} />;
      }
      getSettings.mockResolvedValue({ ...PRO_SETTINGS, homePostcode: null, homePlaceName: null });
      lookupPostcode.mockResolvedValue(LOOKUP);
      render(<Page />);
      const dialog = screen.getByRole('dialog', { name: 'Settings' });
      await waitFor(() => expect(dialog).toHaveFocus());
      fireEvent.change(await screen.findByTestId('settings-postcode-input'), { target: { value: 'NE1 7RU' } });
      fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
      const save = await screen.findByRole('button', { name: 'Save' });
      const request = hold();
      saveHome.mockReturnValue(request.promise);
      press(save);

      await land(() => request.resolve({ ...PRO_SETTINGS, homePostcode: 'NE1 7RU', homePlaceName: 'Newcastle' }));

      expect(seen, 'control: the save landed, in one commit').toHaveLength(1);
      expect(seen[0]).toBe(screen.getByTestId('settings-home-current'));
    });

    it('⚠️ keeps the Save button live — aria-disabled, never disabled — while the save is out', async () => {
      const save = await toSaveButton();
      saveHome.mockReturnValue(hold().promise);
      press(save);

      expect(save).toHaveTextContent('Saving…');
      expect(save).not.toBeDisabled();
      // Busy LOOKS as `disabled` did (outside forced colours) — the dim and the cursor.
      expect(save).toHaveClass('aria-disabled:opacity-40', 'aria-disabled:cursor-not-allowed');
      expect(save).toHaveAttribute('aria-disabled', 'true');
      expect(save).toHaveFocus();
    });

    it('sends nothing for a second press while the save is out', async () => {
      const save = await toSaveButton();
      saveHome.mockReturnValue(hold().promise);
      press(save);
      fireEvent.click(save);

      expect(saveHome).toHaveBeenCalledTimes(1);
    });

    it('leaves the reader on a live Save button when the save fails, ready to try again', async () => {
      const save = await toSaveButton();
      const request = hold();
      saveHome.mockReturnValue(request.promise);
      press(save);

      await land(() => request.reject(new Error('fail')));

      expect(save).toBeInTheDocument();
      expect(save).toHaveFocus();
      // Both, because jsdom keeps focus on a control that becomes disabled and the browsers do not.
      expect(save).not.toBeDisabled();
      expect(save).not.toHaveAttribute('aria-disabled');
      expect(save).toHaveTextContent('Save');
    });

    it('⚠️ does not move a reader who has gone elsewhere in the dialog while it was saving', async () => {
      const save = await toSaveButton();
      const request = hold();
      saveHome.mockReturnValue(request.promise);
      press(save);
      const field = screen.getByTestId('settings-postcode-input');
      field.focus();              // Tabbed back to the field while the save was out — a choice

      await land(() => request.resolve({ ...PRO_SETTINGS, homePostcode: 'NE1 7RU', homePlaceName: 'Newcastle' }));

      expect(field).toHaveFocus();
    });

    it('lands the reader on the postcode field when what came back names no home to draw', async () => {
      // The fallback in the list. No line renders without a saved postcode, so the field they typed
      // it into is the next nearest thing to what they just did.
      const save = await toSaveButton();
      const request = hold();
      saveHome.mockReturnValue(request.promise);
      press(save);

      await land(() => request.resolve({ ...PRO_SETTINGS, homePostcode: null, homePlaceName: null }));

      expect(screen.queryByTestId('settings-home-current')).toBeNull();
      expect(screen.getByTestId('settings-postcode-input')).toHaveFocus();
    });
  });

  describe('a result that replaces the home line', () => {
    const HOME = { ...PRO_SETTINGS };
    const installFix = () => {
      const getCurrentPosition = vi.fn((ok) => ok({ coords: { latitude: 54.97, longitude: -1.61 } }));
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
    };
    afterEach(() => { delete navigator.geolocation; });

    /** The two ways a result arrives: each presses its control and leaves the request held. */
    const ways = [
      ['a typed lookup', () => {
        const request = hold();
        lookupPostcode.mockReturnValue(request.promise);
        press(screen.getByRole('button', { name: 'Look up' }));
        return request;
      }],
      ['"Use my location"', () => {
        const request = hold();
        reverseLookupPostcode.mockReset().mockReturnValue(request.promise);
        press(screen.getByTestId('settings-use-location'));
        return request;
      }],
    ];

    const toRequestOut = async (ask) => {
      installFix();
      await openDialog(HOME);
      await screen.findByTestId('settings-home-current');
      return ask();
    };

    it.each(ways)('⚠️ %s lands a reader on that line on the new Save button', async (_way, ask) => {
      const request = await toRequestOut(ask);
      const home = screen.getByTestId('settings-home-current');
      home.focus();
      expect(home).toHaveFocus();

      await land(() => request.resolve(LOOKUP));

      expect(home.isConnected, 'precondition: the line went').toBe(false);
      expect(screen.getByTestId('settings-save-home-btn')).toHaveFocus();
    });

    it.each(ways)('%s leaves a reader in the field where they are', async (_way, ask) => {
      const request = await toRequestOut(ask);
      const field = screen.getByTestId('settings-postcode-input');
      field.focus();

      await land(() => request.resolve(LOOKUP));

      expect(screen.getByTestId('settings-save-home-btn')).toBeInTheDocument();
      expect(field).toHaveFocus();
    });

    it.each(ways)('%s leaves a reader on another control where they are', async (_way, ask) => {
      const request = await toRequestOut(ask);
      const slider = screen.getByTestId('settings-radius-slider');
      slider.focus();

      await land(() => request.resolve(LOOKUP));

      expect(slider).toHaveFocus();
    });

    it.each(ways)('%s does not take a reader from <body> to Save', async (_way, ask) => {
      const request = await toRequestOut(ask);
      document.activeElement.blur();

      await land(() => request.resolve(LOOKUP));

      expect(screen.getByTestId('settings-save-home-btn')).not.toHaveFocus();
      expect(document.body).toHaveFocus();
    });

    it.each(ways)('%s that fails leaves the reader on the line', async (_way, ask) => {
      const request = await toRequestOut(ask);
      const home = screen.getByTestId('settings-home-current');
      home.focus();

      await land(() => request.reject(new Error('down')));

      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(home).toHaveFocus();
    });
  });

  describe('looking a postcode up', () => {
    it('⚠️ keeps the Look up button live while the lookup is out, and a second press starts nothing', async () => {
      await openDialog({ ...PRO_SETTINGS, homePostcode: null, homePlaceName: null });
      fireEvent.change(await screen.findByTestId('settings-postcode-input'), { target: { value: 'NE1 7RU' } });
      const request = hold();
      lookupPostcode.mockReturnValue(request.promise);
      const lookUp = screen.getByRole('button', { name: 'Look up' });
      press(lookUp);

      expect(lookUp).toHaveTextContent('Looking up…');
      expect(lookUp).not.toBeDisabled();
      expect(lookUp).toHaveAttribute('aria-disabled', 'true');
      expect(lookUp).toHaveClass('aria-disabled:opacity-40', 'aria-disabled:cursor-not-allowed');
      expect(lookUp).toHaveFocus();
      fireEvent.click(lookUp);
      expect(lookupPostcode).toHaveBeenCalledTimes(1);

      await land(() => request.resolve(LOOKUP));

      expect(lookUp).toHaveFocus();
      // Both, because jsdom keeps focus on a control that becomes disabled and the browsers do not.
      expect(lookUp).not.toBeDisabled();
      expect(lookUp).not.toHaveAttribute('aria-disabled');
    });

    it('starts no second lookup for Enter pressed again in the field while one is out', async () => {
      // The field was never disabled, so repeated Enters used to race two lookups for one slot.
      await openDialog({ ...PRO_SETTINGS, homePostcode: null, homePlaceName: null });
      const field = await screen.findByTestId('settings-postcode-input');
      fireEvent.change(field, { target: { value: 'NE1 7RU' } });
      lookupPostcode.mockReturnValue(hold().promise);

      fireEvent.keyDown(field, { key: 'Enter' });
      fireEvent.keyDown(field, { key: 'Enter' });

      expect(lookupPostcode).toHaveBeenCalledTimes(1);
    });

    it('still refuses a press while the field is empty — the one state it is truly disabled for', async () => {
      await openDialog({ ...PRO_SETTINGS, homePostcode: null, homePlaceName: null });
      expect(await screen.findByRole('button', { name: 'Look up' })).toBeDisabled();
    });
  });

  describe('refreshing the drive times', () => {
    const DONE = { locationsUpdated: 12, calculatedAt: '2026-04-02T10:00:00Z' };

    /** Presses Refresh with its request held, and returns the handle. */
    const pressRefresh = async () => {
      await openDialog(PRO_SETTINGS);
      const request = hold();
      refreshDriveTimes.mockReturnValue(request.promise);
      const refresh = await screen.findByRole('button', { name: 'Refresh drive times' });
      press(refresh);
      return { request, refresh };
    };

    it('⚠️ lands the reader on the spinner\'s status line, not on <body>, for the whole wait', async () => {
      const { refresh } = await pressRefresh();

      expect(refresh.isConnected, 'precondition: the spinner replaced the whole body').toBe(false);
      const status = screen.getByTestId('settings-refresh-status');
      expect(status).toHaveTextContent('Calculating drive times…');
      expect(status).toHaveFocus();
      expect(status).toHaveAttribute('tabindex', '-1');
    });

    it('lands a POINTER press on the status line too — macOS Safari leaves focus on the dialog root', async () => {
      // Safari does not focus a button on click, so a mouse press leaves focus where the dialog's own
      // open put it: the root. The root survives the swap, so this is not `<body>` — but it is not a
      // place the reader chose either, and the status line is what they should hear.
      const dialog = await openDialog(PRO_SETTINGS);
      refreshDriveTimes.mockReturnValue(hold().promise);

      fireEvent.click(await screen.findByRole('button', { name: 'Refresh drive times' }));

      expect(dialog, 'precondition: the root survives the swap — same dialog, new content')
        .toBeInTheDocument();
      expect(screen.getByTestId('settings-refresh-status')).toHaveFocus();
    });

    it('⚠️ lands them on Back to settings when it finishes, described by the count it reports', async () => {
      const { request } = await pressRefresh();

      await land(() => request.resolve(DONE));

      const back = screen.getByRole('button', { name: 'Back to settings' });
      expect(back).toHaveFocus();
      expect(back).toHaveAccessibleDescription('Done — 12 locations updated');
    });

    it('⚠️ lands them on the "Last calculated" line when they go back — the line the refresh changed', async () => {
      const { request } = await pressRefresh();
      await land(() => request.resolve(DONE));
      const back = screen.getByRole('button', { name: 'Back to settings' });

      press(back);

      const calc = screen.getByTestId('settings-drive-calc-time');
      expect(calc).toHaveFocus();
      expect(calc).toHaveAttribute('tabindex', '-1');
      // Why not the button they started from: it is disabled now, the drive times being current.
      expect(screen.getByRole('button', { name: 'Refresh drive times' })).toBeDisabled();
    });

    it('lands them on the dialog itself when no line can be drawn and the button is disabled', async () => {
      // The last resort. A result with no timestamp draws no "Last calculated" line, and Refresh is
      // disabled once the drive times match the postcode — so neither listed target can take focus,
      // and the dialog root, where an open would have put them, does.
      const { request } = await pressRefresh();
      await land(() => request.resolve({ locationsUpdated: 3, calculatedAt: null }));

      press(screen.getByRole('button', { name: 'Back to settings' }));

      expect(screen.queryByTestId('settings-drive-calc-time')).toBeNull();
      expect(screen.getByRole('dialog', { name: 'Settings' })).toHaveFocus();
    });

    it('lands them on the same line when the result\'s backdrop is what takes them back', async () => {
      const { request } = await pressRefresh();
      await land(() => request.resolve(DONE));

      fireEvent.click(screen.getByTestId('settings-modal-backdrop'));

      expect(screen.getByTestId('settings-drive-calc-time')).toHaveFocus();
    });

    it('⚠️ lands them back on Refresh drive times when it fails, described by the error', async () => {
      const { request } = await pressRefresh();

      await land(() => request.reject({ response: { status: 429, data: { error: 'Rate limited' } } }));

      const refresh = screen.getByRole('button', { name: 'Refresh drive times' });
      expect(refresh).toHaveFocus();
      expect(refresh).toHaveAccessibleDescription('Rate limited');
    });

    it('does not pull back a reader who has left the dialog while it was calculating', async () => {
      // Not a trap — Tabbing out is supported — so a reader outside is where they chose to be.
      const { request } = await pressRefresh();
      elsewhere = document.createElement('button');
      document.body.appendChild(elsewhere);
      elsewhere.focus();

      await land(() => request.resolve(DONE));

      expect(elsewhere).toHaveFocus();
    });
  });
});

describe('UserSettingsModal — the postcode field: the shared style, the mobile attributes, "Use my location"', () => {
  const NO_HOME = { ...PRO_SETTINGS, homePostcode: null, homePlaceName: null };
  const DURHAM = {
    postcode: 'DH1 3SS', placeName: 'Durham, County Durham', latitude: 54.776, longitude: -1.575,
  };
  const NEWCASTLE = {
    postcode: 'NE1 7RU', placeName: 'Newcastle', latitude: 54.97, longitude: -1.61,
  };
  const DENIED = 'Location access is off. Enter your postcode instead.';
  const FAILED = "Couldn't get your location. Enter your postcode instead.";
  const NOT_UK = "We couldn't find a UK postcode for your location.";

  const hold = () => {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    promise.catch(() => {});
    return { promise, resolve, reject };
  };
  const land = async (fn) => { await act(async () => { fn(); }); };
  /** The press a keyboard reader makes: focus first, then activate. */
  const press = (el) => { el.focus(); fireEvent.click(el); };

  /** A browser that answers with a fix. */
  const fix = (latitude, longitude) => vi.fn((ok) => ok({ coords: { latitude, longitude } }));
  /** A browser that fails with a GeolocationPositionError-shaped object (jsdom has no such class). */
  const failWith = (code) => vi.fn((_ok, fail) => fail({ code }));
  const installGeolocation = (getCurrentPosition) => {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition } });
  };

  const open = async (settings = NO_HOME, props = {}) => {
    getSettings.mockResolvedValue(settings);
    renderModal(props);
    return screen.findByTestId('settings-postcode-input');
  };

  beforeEach(() => {
    [getSettings, lookupPostcode, saveHome, refreshDriveTimes,
      reverseLookupPostcode].forEach((fn) => fn.mockReset());
  });

  afterEach(() => {
    delete navigator.geolocation;
  });

  describe('the input', () => {
    it('is the shared .field style with only the layout utilities beside it, nothing that outranks the class', async () => {
      const input = await open();
      const classes = input.className.split(/\s+/).filter(Boolean);

      expect(classes).toContain('field');
      // `text-sm` would beat `text-base sm:text-sm` and put the iOS focus-zoom back.
      expect(classes).not.toContain('text-sm');
      expect(classes).not.toContain('bg-chip');
      expect(classes).not.toContain('rounded');
      classes.forEach((c) => expect(['field', 'field-error', 'flex-1', 'min-w-0']).toContain(c));
      expect(classes).not.toContain('field-error');
    });

    it('carries the mobile-browser attributes, verbatim', async () => {
      const input = await open();

      expect(input).toHaveAttribute('autocomplete', 'postal-code');
      expect(input).toHaveAttribute('autocapitalize', 'characters');
      expect(input).toHaveAttribute('autocorrect', 'off');
      expect(input).toHaveAttribute('spellcheck', 'false');
      expect(input).toHaveAttribute('inputmode', 'text');
      expect(input).toHaveAttribute('enterkeyhint', 'search');
    });

    it('wears field-error, aria-invalid and the error token after a failed lookup, and sheds all three on the next', async () => {
      const input = await open();
      lookupPostcode.mockRejectedValueOnce({ response: { status: 400 } });
      fireEvent.change(input, { target: { value: 'XX1' } });
      fireEvent.click(screen.getByTestId('settings-lookup-btn'));

      const error = await screen.findByTestId('settings-lookup-error');
      expect(error).toHaveTextContent('Invalid postcode');
      expect(error).toHaveClass('text-danger');
      expect(error).toHaveAttribute('role', 'alert');
      expect(input.className.split(/\s+/)).toContain('field-error');
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(input).toHaveAttribute('aria-describedby', error.id);

      lookupPostcode.mockResolvedValueOnce(NEWCASTLE);
      fireEvent.change(input, { target: { value: 'NE1 7RU' } });
      fireEvent.click(screen.getByTestId('settings-lookup-btn'));

      await screen.findByTestId('settings-lookup-result');
      expect(screen.queryByTestId('settings-lookup-error')).toBeNull();
      expect(input.className.split(/\s+/)).not.toContain('field-error');
      expect(input).not.toHaveAttribute('aria-invalid');
      expect(input).not.toHaveAttribute('aria-describedby');
    });

    it('still runs the lookup on Enter', async () => {
      const input = await open();
      lookupPostcode.mockResolvedValue(NEWCASTLE);
      fireEvent.change(input, { target: { value: 'NE1 7RU' } });
      fireEvent.keyDown(input, { key: 'Enter' });

      await screen.findByTestId('settings-lookup-result');
      expect(lookupPostcode).toHaveBeenCalledWith('NE1 7RU');
    });
  });

  describe('the status tokens', () => {
    it('draws the saved-home dot and the lookup result dot in the ok token, not a raw green', async () => {
      await open({ ...PRO_SETTINGS });
      const dot = screen.getByTestId('settings-home-current').querySelector('span');
      expect(dot).toHaveClass('bg-ok');
      expect(dot.className).not.toMatch(/green/);

      lookupPostcode.mockResolvedValue(NEWCASTLE);
      fireEvent.change(screen.getByTestId('settings-postcode-input'), { target: { value: 'NE1 7RU' } });
      fireEvent.click(screen.getByTestId('settings-lookup-btn'));
      const result = await screen.findByTestId('settings-lookup-result');
      expect(result.querySelector('span')).toHaveClass('bg-ok');
    });

    it('draws the drive-time refresh error in the error token', async () => {
      getSettings.mockResolvedValue({ ...PRO_SETTINGS, driveTimesCalculatedAt: null });
      refreshDriveTimes.mockRejectedValue(new Error('no'));
      renderModal();
      fireEvent.click(await screen.findByTestId('settings-refresh-drive-btn'));

      const error = await screen.findByTestId('settings-refresh-error');
      expect(error).toHaveClass('text-danger');
      expect(error.className).not.toMatch(/red/);
    });

    it('draws the load failure in the error token', async () => {
      getSettings.mockRejectedValue(new Error('fail'));
      renderModal();
      expect(await screen.findByText('Failed to load settings.')).toHaveClass('text-danger');
    });
  });

  describe('"Use my location"', () => {
    it('is not drawn where the browser has no geolocation', async () => {
      await open();
      expect(screen.queryByTestId('settings-use-location')).toBeNull();
    });

    it('is drawn for a LITE reader too, because the postcode and its light times are free', async () => {
      installGeolocation(fix(54.776, -1.575));
      await open({ ...PRO_SETTINGS, role: 'LITE_USER', homePostcode: null, homePlaceName: null });

      const link = await screen.findByTestId('settings-use-location');
      expect(link).toHaveTextContent('Use my location');
      expect(link).not.toHaveAttribute('aria-disabled');
      expect(link.tagName).toBe('BUTTON');
      expect(link).toHaveAttribute('type', 'button');
    });

    it('lands the postcode there in the field and the confirmation row, saving nothing until Save', async () => {
      installGeolocation(fix(54.776, -1.575));
      reverseLookupPostcode.mockResolvedValue(DURHAM);
      const input = await open();

      press(await screen.findByTestId('settings-use-location'));

      const result = await screen.findByTestId('settings-lookup-result');
      expect(reverseLookupPostcode).toHaveBeenCalledTimes(1);
      expect(reverseLookupPostcode).toHaveBeenCalledWith(54.776, -1.575);
      expect(lookupPostcode).not.toHaveBeenCalled();
      expect(input).toHaveValue('DH1 3SS');
      expect(result).toHaveTextContent('Durham, County Durham');
      expect(result).toHaveTextContent('54.7760, -1.5750');
      expect(saveHome).not.toHaveBeenCalled();
    });

    it('saves what it found with the arguments a typed lookup would: the null radius when none was chosen', async () => {
      installGeolocation(fix(54.776, -1.575));
      reverseLookupPostcode.mockResolvedValue(DURHAM);
      saveHome.mockResolvedValue({ ...NO_HOME, homePostcode: 'DH1 3SS', homePlaceName: null });
      await open();

      press(await screen.findByTestId('settings-use-location'));
      fireEvent.click(await screen.findByTestId('settings-save-home-btn'));

      await waitFor(() => expect(saveHome).toHaveBeenCalledWith('DH1 3SS', 54.776, -1.575, null));
      // The save does not geocode; the place the lookup named is what the line shows.
      await waitFor(() => expect(screen.getByTestId('settings-home-current'))
        .toHaveTextContent('Durham, County Durham'));
    });

    it('⚠️ keeps the reader on the link while the request is out, says Locating…, and a second press starts nothing', async () => {
      const request = hold();
      installGeolocation(fix(54.776, -1.575));
      reverseLookupPostcode.mockReturnValue(request.promise);
      await open();
      const link = await screen.findByTestId('settings-use-location');

      press(link);

      expect(link).toHaveTextContent('Locating…');
      expect(link).toHaveAttribute('aria-disabled', 'true');
      // `aria-disabled`, never `disabled`: a disabled control that held focus drops it to <body>.
      expect(link).not.toBeDisabled();
      expect(link).toHaveFocus();
      fireEvent.click(link);
      expect(reverseLookupPostcode).toHaveBeenCalledTimes(1);

      await land(() => request.resolve(DURHAM));
      expect(link).toHaveTextContent('Use my location');
      expect(link).not.toHaveAttribute('aria-disabled');
      expect(link).toHaveFocus();
    });

    it.each([
      ['permission refused', () => failWith(1), null, DENIED],
      ['position unavailable', () => failWith(2), null, FAILED],
      ['a timeout', () => failWith(3), null, FAILED],
      ['no UK postcode there', () => fix(10, 10), { response: { status: 400 } }, NOT_UK],
      ['an unreachable lookup', () => fix(10, 10), { response: { status: 502 } }, FAILED],
    ])('says so in the lookup error line when %s, and the reader keeps focus on the link', async (_n, browser, apiError, sentence) => {
      installGeolocation(browser());
      if (apiError) reverseLookupPostcode.mockRejectedValue(apiError);
      const input = await open();
      const link = await screen.findByTestId('settings-use-location');

      press(link);

      const error = await screen.findByTestId('settings-lookup-error');
      expect(error).toHaveTextContent(sentence);
      expect(error).toHaveClass('text-danger');
      expect(input).toHaveAttribute('aria-describedby', error.id);
      // The error is the LOCATION's, not a typed postcode's: the field is not marked invalid.
      expect(input.className.split(/\s+/)).not.toContain('field-error');
      expect(input).not.toHaveAttribute('aria-invalid');
      expect(screen.queryByTestId('settings-lookup-result')).toBeNull();
      expect(link).toHaveFocus();
      expect(link).not.toHaveAttribute('aria-disabled');
    });

    it('a failed request leaves an earlier lookup result where it was', async () => {
      installGeolocation(failWith(1));
      lookupPostcode.mockResolvedValue(NEWCASTLE);
      const input = await open();
      fireEvent.change(input, { target: { value: 'NE1 7RU' } });
      fireEvent.click(screen.getByTestId('settings-lookup-btn'));
      await screen.findByTestId('settings-lookup-result');

      press(screen.getByTestId('settings-use-location'));
      await screen.findByTestId('settings-lookup-error');

      expect(screen.getByTestId('settings-lookup-result')).toHaveTextContent('Newcastle');
      expect(input).toHaveValue('NE1 7RU');
    });

    it('a typed lookup clears the location error, and a location result replaces an earlier typed one', async () => {
      installGeolocation(failWith(1));
      lookupPostcode.mockResolvedValue(NEWCASTLE);
      const input = await open();
      press(await screen.findByTestId('settings-use-location'));
      await screen.findByText(DENIED);

      fireEvent.change(input, { target: { value: 'NE1 7RU' } });
      fireEvent.click(screen.getByTestId('settings-lookup-btn'));
      await screen.findByTestId('settings-lookup-result');
      expect(screen.queryByTestId('settings-lookup-error')).toBeNull();

      installGeolocation(fix(54.776, -1.575));
      reverseLookupPostcode.mockResolvedValue(DURHAM);
      press(screen.getByTestId('settings-use-location'));
      await waitFor(() => expect(screen.getByTestId('settings-lookup-result')).toHaveTextContent('Durham'));
      expect(input).toHaveValue('DH1 3SS');
    });

    it('⚠️ a typed lookup made while a location request is out wins, and the late location result is dropped', async () => {
      const request = hold();
      installGeolocation(fix(54.776, -1.575));
      reverseLookupPostcode.mockReturnValue(request.promise);
      lookupPostcode.mockResolvedValue(NEWCASTLE);
      const input = await open();
      press(await screen.findByTestId('settings-use-location'));

      fireEvent.change(input, { target: { value: 'NE1 7RU' } });
      fireEvent.click(screen.getByTestId('settings-lookup-btn'));
      await screen.findByTestId('settings-lookup-result');
      await land(() => request.resolve(DURHAM));

      expect(screen.getByTestId('settings-lookup-result')).toHaveTextContent('Newcastle');
      expect(input).toHaveValue('NE1 7RU');
    });

    it('is held while a typed lookup is out, so no second request races for the result slot', async () => {
      const typed = hold();
      installGeolocation(fix(54.776, -1.575));
      lookupPostcode.mockReturnValue(typed.promise);
      const input = await open();
      fireEvent.change(input, { target: { value: 'NE1 7RU' } });
      fireEvent.click(screen.getByTestId('settings-lookup-btn'));

      const link = screen.getByTestId('settings-use-location');
      expect(link).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(link);
      expect(reverseLookupPostcode).not.toHaveBeenCalled();

      await land(() => typed.resolve(NEWCASTLE));
    });

    it('⚠️ a Save pressed while a location request is out wins: the late location result is dropped, and no Save row comes back under the saved home', async () => {
      const request = hold();
      const save = hold();
      installGeolocation(fix(54.776, -1.575));
      reverseLookupPostcode.mockReturnValue(request.promise);
      lookupPostcode.mockResolvedValue(NEWCASTLE);
      saveHome.mockReturnValue(save.promise);
      const input = await open();
      fireEvent.change(input, { target: { value: 'NE1 7RU' } });
      fireEvent.click(screen.getByTestId('settings-lookup-btn'));
      await screen.findByTestId('settings-lookup-result');
      press(screen.getByTestId('settings-use-location'));
      press(screen.getByTestId('settings-save-home-btn'));
      expect(saveHome).toHaveBeenCalledWith('NE1 7RU', 54.97, -1.61, null);

      await land(() => request.resolve(DURHAM));
      // Dropped on arrival, not merely cleared later by the save: the field keeps what is saving.
      expect(input).toHaveValue('NE1 7RU');
      expect(screen.getByTestId('settings-lookup-result')).toHaveTextContent('Newcastle');
      await land(() => save.resolve({ ...NO_HOME, homePostcode: 'NE1 7RU' }));

      expect(screen.queryByTestId('settings-lookup-result')).toBeNull();
      expect(screen.queryByTestId('settings-save-home-btn')).toBeNull();
      expect(screen.getByTestId('settings-home-current')).toHaveTextContent('Newcastle');
      expect(screen.getByTestId('settings-home-current')).toHaveFocus();
    });

    it('a location request that lands AFTER the save finished is dropped too', async () => {
      const request = hold();
      installGeolocation(fix(54.776, -1.575));
      reverseLookupPostcode.mockReturnValue(request.promise);
      lookupPostcode.mockResolvedValue(NEWCASTLE);
      saveHome.mockResolvedValue({ ...NO_HOME, homePostcode: 'NE1 7RU' });
      const input = await open();
      fireEvent.change(input, { target: { value: 'NE1 7RU' } });
      fireEvent.click(screen.getByTestId('settings-lookup-btn'));
      await screen.findByTestId('settings-lookup-result');
      press(screen.getByTestId('settings-use-location'));
      press(screen.getByTestId('settings-save-home-btn'));
      await waitFor(() => expect(screen.queryByTestId('settings-save-home-btn')).toBeNull());

      await land(() => request.resolve(DURHAM));

      expect(screen.queryByTestId('settings-lookup-result')).toBeNull();
      expect(screen.getByTestId('settings-home-current')).toHaveTextContent('Newcastle');
      expect(screen.getByTestId('settings-home-current')).toHaveFocus();
    });

    it('is held while a save is out, so a located result cannot replace the one being saved', async () => {
      const save = hold();
      installGeolocation(fix(54.776, -1.575));
      lookupPostcode.mockResolvedValue(NEWCASTLE);
      saveHome.mockReturnValue(save.promise);
      const input = await open();
      fireEvent.change(input, { target: { value: 'NE1 7RU' } });
      fireEvent.click(screen.getByTestId('settings-lookup-btn'));
      await screen.findByTestId('settings-lookup-result');
      press(screen.getByTestId('settings-save-home-btn'));

      const link = screen.getByTestId('settings-use-location');
      expect(link).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(link);
      expect(reverseLookupPostcode).not.toHaveBeenCalled();

      await land(() => save.resolve({ ...NO_HOME, homePostcode: 'NE1 7RU' }));
    });

    it('a location failure that lands after a newer typed lookup is not shown above that lookup\'s result', async () => {
      const request = hold();
      installGeolocation(vi.fn((_ok, fail) => { request.promise.then(() => fail({ code: 1 })); }));
      lookupPostcode.mockResolvedValue(NEWCASTLE);
      const input = await open();
      press(await screen.findByTestId('settings-use-location'));
      fireEvent.change(input, { target: { value: 'NE1 7RU' } });
      fireEvent.click(screen.getByTestId('settings-lookup-btn'));
      await screen.findByTestId('settings-lookup-result');

      await land(() => request.resolve());

      expect(screen.queryByTestId('settings-lookup-error')).toBeNull();
      expect(screen.getByTestId('settings-lookup-result')).toHaveTextContent('Newcastle');
    });

    it('a successful location result clears a typed "Invalid postcode" beside it, field-error included', async () => {
      installGeolocation(fix(54.776, -1.575));
      reverseLookupPostcode.mockResolvedValue(DURHAM);
      lookupPostcode.mockRejectedValue({ response: { status: 400 } });
      const input = await open();
      fireEvent.change(input, { target: { value: 'XX1' } });
      fireEvent.click(screen.getByTestId('settings-lookup-btn'));
      await screen.findByText('Invalid postcode');

      press(screen.getByTestId('settings-use-location'));

      await screen.findByTestId('settings-lookup-result');
      expect(screen.queryByTestId('settings-lookup-error')).toBeNull();
      expect(input.className.split(/\s+/)).not.toContain('field-error');
      expect(input).not.toHaveAttribute('aria-invalid');
    });

    it('moves no focus landing: the explicit postcode landing still holds, and a save still lands on the home line', async () => {
      installGeolocation(fix(54.776, -1.575));
      reverseLookupPostcode.mockResolvedValue(DURHAM);
      saveHome.mockResolvedValue({
        ...NO_HOME, homePostcode: 'DH1 3SS', homeLatitude: 54.776, homeLongitude: -1.575,
      });
      getSettings.mockResolvedValue(NO_HOME);
      renderModal({ focusField: 'postcode' });
      const input = await screen.findByRole('textbox', { name: 'Home location' });
      await waitFor(() => expect(input).toHaveFocus());

      press(screen.getByTestId('settings-use-location'));
      const save = await screen.findByTestId('settings-save-home-btn');
      press(save);

      await waitFor(() => expect(screen.getByTestId('settings-home-current')).toHaveFocus());
    });
  });
});

// ---------------------------------------------------------------------------
// Danger zone — deleting the reader's own account (login-registration plan R5b, §2 #7)
// ---------------------------------------------------------------------------

describe('UserSettingsModal — danger zone', () => {
  const SENTENCE = 'This deletes your account, your home postcode and drive times, your Ask history and your '
    + 'ratings. It cannot be undone.';

  beforeEach(() => {
    vi.clearAllMocks();
    getSettings.mockResolvedValue(PRO_SETTINGS);
    // clearAllMocks keeps implementations: a stale rejection from the last test must not answer this one.
    deleteAccount.mockReset();
  });

  /** An axios-shaped refusal: the status and the sentence the server put under `error`. */
  const refusal = (status, error) => ({
    response: { status, data: error === undefined ? '' : { error } },
  });

  async function openRegion(props = {}) {
    const user = userEvent.setup();
    const onSignOut = vi.fn();
    const view = renderModal({ onSignOut, ...props });
    await user.click(await screen.findByTestId('settings-delete-open'));
    return { user, onSignOut, ...view };
  }

  const confirmButton = () => screen.getByTestId('settings-delete-confirm');
  const passwordField = () => screen.getByTestId('settings-delete-password');

  it.each([['PRO_USER', PRO_SETTINGS], ['LITE_USER', LITE_SETTINGS], ['ADMIN', ADMIN_SETTINGS]])(
    'offers the section to a %s, collapsed: a heading and a btn-secondary opener, no region, no call',
    async (_role, settings) => {
      getSettings.mockResolvedValue(settings);
      renderModal();
      const opener = await screen.findByTestId('settings-delete-open');

      expect(screen.getByRole('heading', { level: 3, name: 'Danger zone' })).toBeInTheDocument();
      expect(opener).toHaveTextContent('Delete account');
      expect(opener.className.split(/\s+/)).toContain('btn-secondary');
      expect(opener).toHaveAttribute('type', 'button');
      expect(screen.queryByTestId('settings-delete-region')).toBeNull();
      expect(screen.queryByTestId('settings-delete-password')).toBeNull();
      expect(deleteAccount).not.toHaveBeenCalled();
    },
  );

  it('opens an inline group labelled by the heading, with the sentence, and moves focus to the password field', async () => {
    await openRegion();

    const region = screen.getByRole('group', { name: 'Danger zone' });
    expect(region).toBe(screen.getByTestId('settings-delete-region'));
    expect(region).toHaveTextContent(SENTENCE);
    expect(region).toHaveAccessibleDescription(SENTENCE);

    const field = passwordField();
    expect(field).toHaveAttribute('type', 'password');
    expect(field).toHaveAttribute('autocomplete', 'current-password');
    expect(field).toHaveAccessibleName('Password');
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
    // The opener leaves with the press: one button named "Delete account" on screen, the confirm.
    expect(screen.queryByTestId('settings-delete-open')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Delete account' })).toEqual([confirmButton()]);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it('never puts a second modal on the page: the settings dialog is the only aria-modal, before and after opening', async () => {
    const user = userEvent.setup();
    renderModal();
    await screen.findByTestId('settings-delete-open');
    expect(document.querySelectorAll('[aria-modal="true"]')).toHaveLength(1);

    await user.click(screen.getByTestId('settings-delete-open'));

    expect(document.querySelectorAll('[aria-modal="true"]')).toHaveLength(1);
    expect(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: 'Settings' })).toContainElement(
      screen.getByTestId('settings-delete-region'),
    );
  });

  it('keeps Delete disabled until a password is typed, and disabled again when it is cleared', async () => {
    const { user } = await openRegion();

    expect(confirmButton()).toBeDisabled();
    await user.click(confirmButton());
    expect(deleteAccount).not.toHaveBeenCalled();

    await user.type(passwordField(), 'p');
    expect(confirmButton()).toBeEnabled();
    expect(confirmButton()).not.toHaveAttribute('aria-disabled');

    await user.clear(passwordField());
    expect(confirmButton()).toBeDisabled();
    await user.type(passwordField(), '{enter}');
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it('draws the destructive button with .btn-danger, never a raw red', async () => {
    await openRegion();
    const classes = confirmButton().className.split(/\s+/);

    // `.btn-danger` owns the fill and the focus ring (index.css; buttonFocusRules.test.js pins
    // the rule from the token), and no ring utility may sit beside a `.btn*` class.
    expect(classes).toContain('btn-danger');
    expect(classes.filter((c) => /(^|:)(ring|outline)(-|$)/.test(c))).toEqual([]);
    expect(classes.filter((c) => /(?:red|rose)-\d{2,3}/.test(c))).toEqual([]);
  });

  it('sends exactly the typed password once, shows Deleting… and refuses a second press while it is out', async () => {
    const out = deferred();
    deleteAccount.mockReturnValue(out.promise);
    const { user, onSignOut } = await openRegion();
    await user.type(passwordField(), 'correct horse');

    await user.click(confirmButton());

    expect(deleteAccount).toHaveBeenCalledTimes(1);
    expect(deleteAccount).toHaveBeenCalledWith('correct horse');
    expect(confirmButton()).toHaveTextContent('Deleting…');
    expect(confirmButton()).toHaveAttribute('aria-disabled', 'true');
    // Not `disabled`: the reader pressed this button and keeps focus on it.
    expect(confirmButton()).not.toBeDisabled();
    expect(confirmButton()).toHaveFocus();

    await user.click(confirmButton());
    await user.type(passwordField(), '{enter}');
    expect(deleteAccount).toHaveBeenCalledTimes(1);
    expect(onSignOut).not.toHaveBeenCalled();
    await land(() => out.resolve());
  });

  it('submits with Enter in the password field', async () => {
    deleteAccount.mockResolvedValue(undefined);
    const { user } = await openRegion();

    await user.type(passwordField(), 'hunter2{enter}');

    expect(deleteAccount).toHaveBeenCalledTimes(1);
    expect(deleteAccount).toHaveBeenCalledWith('hunter2');
  });

  it('on a 204 signs out, once, and does not re-enable the button in the gap', async () => {
    const out = deferred();
    deleteAccount.mockReturnValue(out.promise);
    const { user, onSignOut } = await openRegion();
    await user.type(passwordField(), 'pw');
    await user.click(confirmButton());
    expect(onSignOut).not.toHaveBeenCalled();

    await land(() => out.resolve(undefined));

    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(onSignOut).toHaveBeenCalledWith();
    expect(screen.queryByTestId('settings-delete-error')).toBeNull();
    expect(confirmButton()).toHaveAttribute('aria-disabled', 'true');
  });

  it('on a 403 shows the server\'s sentence in an alert inside the region and keeps focus on the button', async () => {
    deleteAccount.mockRejectedValue(refusal(403, 'Password is incorrect'));
    const { user, onSignOut } = await openRegion();
    await user.type(passwordField(), 'wrong');
    await user.click(confirmButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Password is incorrect');
    expect(alert).toBe(screen.getByTestId('settings-delete-error'));
    expect(screen.getByTestId('settings-delete-region')).toContainElement(alert);
    expect(onSignOut).not.toHaveBeenCalled();
    // The region stays as it was: the password is kept for a correction, the button is live again,
    // and — the point of aria-disabled over disabled — focus never left it.
    expect(passwordField()).toHaveValue('wrong');
    expect(confirmButton()).toHaveTextContent('Delete account');
    expect(confirmButton()).not.toHaveAttribute('aria-disabled');
    expect(confirmButton()).toHaveFocus();
    expect(passwordField()).toHaveAttribute('aria-invalid', 'true');
    expect(passwordField()).toHaveAccessibleDescription('Password is incorrect');
  });

  it('prefers the server\'s own sentence over the plan\'s, and falls back to the plan\'s when the body has none', async () => {
    deleteAccount.mockRejectedValueOnce(refusal(403, 'That is not your password'));
    const { user } = await openRegion();
    await user.type(passwordField(), 'x');
    await user.click(confirmButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('That is not your password');

    deleteAccount.mockRejectedValueOnce(refusal(403));
    await user.click(confirmButton());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/^Password is incorrect$/));
  });

  it.each([
    [429, 'Too many attempts. Please wait a few minutes and try again.'],
    [409, 'Admin accounts are deleted by another admin'],
  ])('on a %i shows the server\'s sentence inside the region and keeps it open, without marking the password invalid', async (status, sentence) => {
    deleteAccount.mockRejectedValue(refusal(status, sentence));
    const { user, onSignOut } = await openRegion();
    await user.type(passwordField(), 'pw');
    await user.click(confirmButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(sentence);
    expect(onSignOut).not.toHaveBeenCalled();
    expect(screen.getByTestId('settings-delete-region')).toContainElement(screen.getByRole('alert'));
    expect(passwordField()).not.toHaveAttribute('aria-invalid');
    expect(confirmButton()).toHaveFocus();
    expect(confirmButton()).not.toHaveAttribute('aria-disabled');
  });

  it.each([
    [429, 'Too many attempts. Please wait a few minutes and try again.'],
    [409, 'Admin accounts are deleted by another admin'],
  ])('on a %i with no sentence in the body, says the plan\'s own', async (status, sentence) => {
    deleteAccount.mockRejectedValue(refusal(status));
    const { user } = await openRegion();
    await user.type(passwordField(), 'pw');
    await user.click(confirmButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(new RegExp(`^${sentence}$`));
  });

  it('drops a refusal the moment the password is edited, since it was about the one that was sent', async () => {
    deleteAccount.mockRejectedValue(refusal(403, 'Password is incorrect'));
    const { user } = await openRegion();
    await user.type(passwordField(), 'bad');
    await user.click(confirmButton());
    await screen.findByRole('alert');

    await user.type(passwordField(), 'x');

    expect(screen.queryByRole('alert')).toBeNull();
    expect(passwordField()).not.toHaveAttribute('aria-invalid');
    expect(passwordField()).not.toHaveAttribute('aria-describedby');
  });

  it('refuses the dialog\'s own × and backdrop while the request is out, and allows them again after a refusal', async () => {
    const out = deferred();
    deleteAccount.mockReturnValue(out.promise);
    const { user, onClose } = await openRegion();
    await user.type(passwordField(), 'pw');
    await user.click(confirmButton());

    await user.click(screen.getByRole('button', { name: 'Close Settings' }));
    await user.click(screen.getByTestId('settings-modal-backdrop'));
    expect(onClose).not.toHaveBeenCalled();

    await land(() => out.reject(refusal(403, 'Password is incorrect')));
    await user.click(screen.getByRole('button', { name: 'Close Settings' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('lets the panel scroll on a short screen: capped to the frame, not clipped at both ends', async () => {
    renderModal();
    await screen.findByTestId('settings-delete-open');
    const panel = screen.getByRole('dialog', { name: 'Settings' }).lastElementChild;
    expect(panel.className.split(/\s+/)).toEqual(expect.arrayContaining(['max-h-full', 'overflow-y-auto']));
  });

  it('on a 401 (the credentials changed under this session) signs out and shows no error', async () => {
    deleteAccount.mockRejectedValue(refusal(401, 'Your session has changed. Sign in again.'));
    const { user, onSignOut } = await openRegion();
    await user.type(passwordField(), 'pw');
    await user.click(confirmButton());

    await waitFor(() => expect(onSignOut).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('settings-delete-error')).toBeNull();
  });

  it.each([[500, 'Internal'], [400, 'Password is required'], [undefined, undefined]])(
    'on anything else (%s) says one fixed sentence and never the server\'s text, and signs nobody out',
    async (status, text) => {
      deleteAccount.mockRejectedValue(
        status === undefined ? new Error('Network Error') : refusal(status, text),
      );
      const { user, onSignOut } = await openRegion();
      await user.type(passwordField(), 'pw');
      await user.click(confirmButton());

      expect(await screen.findByRole('alert')).toHaveTextContent(/^Couldn.t delete your account\. Try again\.$/);
      expect(onSignOut).not.toHaveBeenCalled();
      expect(confirmButton()).toHaveFocus();
    },
  );

  it('clears the previous refusal while the next attempt is out', async () => {
    deleteAccount.mockRejectedValueOnce(refusal(403, 'Password is incorrect'));
    const { user } = await openRegion();
    await user.type(passwordField(), 'bad');
    await user.click(confirmButton());
    await screen.findByRole('alert');

    const second = deferred();
    deleteAccount.mockReturnValueOnce(second.promise);
    await user.click(confirmButton());

    expect(screen.queryByRole('alert')).toBeNull();
    expect(passwordField()).not.toHaveAttribute('aria-invalid');
    expect(deleteAccount).toHaveBeenCalledTimes(2);
    await land(() => second.resolve());
  });

  it('Cancel collapses the region, returns focus to the opener, drops the password and the error, and calls nothing', async () => {
    deleteAccount.mockRejectedValue(refusal(403, 'Password is incorrect'));
    const { user, onSignOut } = await openRegion();
    await user.type(passwordField(), 'secret');
    await user.click(confirmButton());
    await screen.findByRole('alert');
    deleteAccount.mockClear();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByTestId('settings-delete-region')).toBeNull();
    expect(screen.getByTestId('settings-delete-open')).toHaveFocus();
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(onSignOut).not.toHaveBeenCalled();

    await user.click(screen.getByTestId('settings-delete-open'));
    expect(passwordField()).toHaveValue('');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(passwordField()).not.toHaveAttribute('aria-invalid');
  });

  it('refuses Cancel while the request is out, so a delete that lands is not walked away from', async () => {
    const out = deferred();
    deleteAccount.mockReturnValue(out.promise);
    const { user } = await openRegion();
    await user.type(passwordField(), 'pw');
    await user.click(confirmButton());

    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(cancel).toHaveAttribute('aria-disabled', 'true');
    await user.click(cancel);

    expect(screen.getByTestId('settings-delete-region')).toBeInTheDocument();
    await land(() => out.resolve());
  });

  it('has the eye toggle on the password field, labelled for the field', async () => {
    const { user } = await openRegion();

    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(passwordField()).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toBeInTheDocument();
  });

  it('is quiet about it when no onSignOut is given: a 204 shows no error and throws nothing', async () => {
    deleteAccount.mockResolvedValue(undefined);
    const user = userEvent.setup();
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      renderModal();
      await user.click(await screen.findByTestId('settings-delete-open'));
      await user.type(passwordField(), 'pw');
      await user.click(confirmButton());
      await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });

      expect(deleteAccount).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('alert')).toBeNull();
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});

describe('UserSettingsModal — guide doors for the Pro locks (G3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOpenGuide.mockClear();
  });

  it('a LITE reader gets "What does this do?" for the greyed Drive times and Local radius, outside the greyed wrappers', async () => {
    getSettings.mockResolvedValue(LITE_WITH_HOME);
    renderModal();
    const radius = await screen.findByTestId('guide-why-radius');
    const drive = screen.getByTestId('guide-why-drive');
    // pointer-events-none on the wrapper would make the door unpressable if it sat inside.
    expect(screen.getByTestId('settings-local-radius')).not.toContainElement(radius);
    expect(drive.closest('.pointer-events-none')).toBeNull();
    expect(radius.closest('.pointer-events-none')).toBeNull();
    fireEvent.click(drive);
    expect(mockOpenGuide).toHaveBeenLastCalledWith('settings', 'drive', expect.any(Object));
    fireEvent.click(radius);
    expect(mockOpenGuide).toHaveBeenLastCalledWith('settings', 'radius', expect.any(Object));
  });

  it.each([['PRO', PRO_SETTINGS], ['ADMIN', ADMIN_SETTINGS]])('a %s reader gets neither', async (_r, settings) => {
    getSettings.mockResolvedValue(settings);
    renderModal();
    await screen.findByTestId('settings-local-radius');
    expect(screen.queryByTestId('guide-why-radius')).toBeNull();
    expect(screen.queryByTestId('guide-why-drive')).toBeNull();
  });
});

const HOMED = { ...PRO_SETTINGS, homeLatitude: 55.95, homeLongitude: -3.19 };
const MORPETH = {
  postcode: 'NE61 1AA', latitude: 55.17, longitude: -1.69, placeName: 'Morpeth',
};
const EDINBURGH = {
  postcode: 'EH1 1BB', latitude: 55.95, longitude: -3.19, placeName: 'Edinburgh',
};

/** Looks Morpeth's postcode up and saves it as home. */
async function saveMorpeth() {
  fireEvent.change(screen.getByTestId('settings-postcode-input'), { target: { value: 'NE61 1AA' } });
  await land(() => fireEvent.click(screen.getByTestId('settings-lookup-btn')));
  await land(() => fireEvent.click(screen.getByTestId('settings-save-home-btn')));
}

describe('UserSettingsModal — the radius is saved only when the reader chooses one', () => {
  const slider = async () => {
    getSettings.mockReset().mockResolvedValue(HOMED);
    saveHome.mockReset().mockResolvedValue(HOMED);
    renderModal();
    return screen.findByTestId('settings-radius-slider');
  };

  /** The slider after the reader chose 30 miles and the save of it failed. */
  const sliderWhoseNextSaveFails = async () => {
    const el = await slider();
    saveHome.mockRejectedValueOnce(new Error('down'));
    fireEvent.change(el, { target: { value: '30' } });
    await land(() => fireEvent.mouseUp(el));
    return el;
  };

  it.each(['Tab', 'Shift', 'Escape', 'Control', 'Alt', 'Meta'])('saves nothing when %s is released on it', async (key) => {
    const el = await slider();

    await land(() => fireEvent.keyUp(el, { key }));

    expect(saveHome).not.toHaveBeenCalled();
  });

  it.each(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'])(
    'saves the value %s chose', async (key) => {
      const el = await slider();
      fireEvent.change(el, { target: { value: '30' } });

      await land(() => fireEvent.keyUp(el, { key }));

      expect(saveHome).toHaveBeenCalledExactlyOnceWith('EH1 1BB', 55.95, -3.19, 30);
    },
  );

  it('sends one save for a tap, which ends in touchend and then mouseup', async () => {
    const el = await slider();
    fireEvent.change(el, { target: { value: '30' } });

    await land(() => fireEvent.touchEnd(el));
    await land(() => fireEvent.mouseUp(el));

    expect(saveHome).toHaveBeenCalledTimes(1);
  });

  it('does not retry a failed save just because Tab is released on the slider', async () => {
    const el = await sliderWhoseNextSaveFails();
    await land(() => fireEvent.keyUp(el, { key: 'Tab' }));

    expect(saveHome).toHaveBeenCalledTimes(1);
  });

  it('sends the same value again after a save of it failed', async () => {
    const el = await sliderWhoseNextSaveFails();

    await land(() => fireEvent.mouseUp(el));

    expect(saveHome).toHaveBeenCalledTimes(2);
  });
});

describe('UserSettingsModal — home and radius are written one at a time', () => {
  const open = async () => {
    getSettings.mockReset().mockResolvedValue(HOMED);
    lookupPostcode.mockReset().mockResolvedValue(MORPETH);
    saveHome.mockReset();
    renderModal();
    await screen.findByTestId('settings-radius-slider');
  };
  const stored = (postcode, latitude, longitude, localRadiusMiles) => ({
    ...HOMED, homePostcode: postcode, homeLatitude: latitude, homeLongitude: longitude, localRadiusMiles,
  });
  const choose = (value) => land(() => {
    fireEvent.change(screen.getByTestId('settings-radius-slider'), { target: { value } });
    fireEvent.mouseUp(screen.getByTestId('settings-radius-slider'));
  });

  it('holds a radius chosen during a home save, then sends it with the new home', async () => {
    await open();
    const home = deferred();
    saveHome.mockReturnValueOnce(home.promise).mockResolvedValue(stored('NE61 1AA', 55.17, -1.69, 30));

    await saveMorpeth();
    await choose('30');
    expect(saveHome).toHaveBeenCalledTimes(1);
    await land(() => home.resolve(stored('NE61 1AA', 55.17, -1.69, null)));

    expect(saveHome).toHaveBeenLastCalledWith('NE61 1AA', 55.17, -1.69, 30);
    expect(saveHome).toHaveBeenCalledTimes(2);
  });

  it('holds a home saved during a radius save, then sends it with that radius', async () => {
    await open();
    const radius = deferred();
    saveHome.mockReturnValueOnce(radius.promise).mockResolvedValue(stored('NE61 1AA', 55.17, -1.69, 30));

    await choose('30');
    await saveMorpeth();
    expect(saveHome).toHaveBeenCalledTimes(1);
    await land(() => radius.resolve(stored('EH1 1BB', 55.95, -3.19, 30)));

    expect(saveHome).toHaveBeenLastCalledWith('NE61 1AA', 55.17, -1.69, 30);
    expect(saveHome).toHaveBeenCalledTimes(2);
  });

  it('sends a waiting radius with the home the server still holds when the home save fails', async () => {
    await open();
    const home = deferred();
    saveHome.mockReturnValueOnce(home.promise).mockResolvedValue(stored('EH1 1BB', 55.95, -3.19, 30));

    await saveMorpeth();
    await choose('30');
    await land(() => home.reject(new Error('down')));

    expect(saveHome).toHaveBeenLastCalledWith('EH1 1BB', 55.95, -3.19, 30);
  });

  it('keeps the slider on the newer value, still saving, while an older radius save answers', async () => {
    await open();
    const first = deferred();
    saveHome.mockReturnValueOnce(first.promise).mockReturnValue(new Promise(() => {}));

    await choose('30');
    await choose('40');
    await land(() => first.resolve(stored('EH1 1BB', 55.95, -3.19, 30)));

    expect(screen.getByTestId('settings-radius-value')).toHaveTextContent('40 miles');
    expect(screen.getByTestId('settings-radius-status')).toHaveTextContent('Saving…');
    expect(saveHome).toHaveBeenLastCalledWith('EH1 1BB', 55.95, -3.19, 40);
  });
});

describe('UserSettingsModal — Refresh after the home moves away and back', () => {
  it('is offered again when a home returns to the postcode the old drive times were measured from', async () => {
    const measured = { ...HOMED, driveTimesCalculatedAt: '2026-04-01T10:00:00Z' };
    const moved = { ...measured, driveTimesCalculatedAt: null };
    getSettings.mockReset().mockResolvedValue(measured);
    lookupPostcode.mockReset().mockResolvedValueOnce(MORPETH).mockResolvedValue(EDINBURGH);
    saveHome.mockReset().mockResolvedValueOnce({ ...moved, homePostcode: 'NE61 1AA' }).mockResolvedValue(moved);
    renderModal();
    const refresh = await screen.findByTestId('settings-refresh-drive-btn');
    expect(refresh).toBeDisabled();

    for (const postcode of ['NE61 1AA', 'EH1 1BB']) {
      fireEvent.change(screen.getByTestId('settings-postcode-input'), { target: { value: postcode } });
      await land(() => fireEvent.click(screen.getByTestId('settings-lookup-btn')));
      await land(() => fireEvent.click(screen.getByTestId('settings-save-home-btn')));
    }

    expect(refresh).toBeEnabled();
  });
});

describe('UserSettingsModal — a home save that fails says so', () => {
  it('announces the failure, and clears it when Save is pressed again', async () => {
    getSettings.mockReset().mockResolvedValue(HOMED);
    lookupPostcode.mockReset().mockResolvedValue(MORPETH);
    saveHome.mockReset().mockRejectedValueOnce(new Error('down')).mockReturnValue(new Promise(() => {}));
    renderModal();
    fireEvent.change(await screen.findByTestId('settings-postcode-input'), { target: { value: 'NE61 1AA' } });
    await land(() => fireEvent.click(screen.getByTestId('settings-lookup-btn')));

    await land(() => fireEvent.click(screen.getByTestId('settings-save-home-btn')));
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save. Try again.");

    await land(() => fireEvent.click(screen.getByTestId('settings-save-home-btn')));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('UserSettingsModal — the Drive times door sits with Drive times', () => {
  it('draws a LITE reader\'s "What does this do?" in the Drive times section, not under Emails', async () => {
    getSettings.mockReset().mockResolvedValue(LITE_SETTINGS);
    renderModal();

    const door = await screen.findByTestId('guide-why-drive');

    expect(door.closest('section')).toContainElement(screen.getByTestId('settings-refresh-drive-btn'));
    expect(screen.getByTestId('settings-marketing-section')).not.toContainElement(door);
  });
});

describe('UserSettingsModal — a radius save that finds the drive times gone', () => {
  it('offers Refresh again, and drops the time they were last calculated', async () => {
    const measured = { ...HOMED, driveTimesCalculatedAt: '2026-04-01T10:00:00Z' };
    getSettings.mockReset().mockResolvedValue(measured);
    saveHome.mockReset().mockResolvedValue({ ...measured, driveTimesCalculatedAt: null, localRadiusMiles: 30 });
    renderModal();
    const refresh = await screen.findByTestId('settings-refresh-drive-btn');
    const slider = screen.getByTestId('settings-radius-slider');
    fireEvent.change(slider, { target: { value: '30' } });

    await land(() => fireEvent.mouseUp(slider));

    expect(refresh).toBeEnabled();
    expect(screen.queryByTestId('settings-drive-calc-time')).toBeNull();
  });
});

describe('UserSettingsModal — a radius left without releasing the key', () => {
  const movedSlider = async () => {
    getSettings.mockReset().mockResolvedValue(HOMED);
    saveHome.mockReset().mockResolvedValue({ ...HOMED, localRadiusMiles: 30 });
    renderModal();
    const slider = await screen.findByTestId('settings-radius-slider');
    fireEvent.change(slider, { target: { value: '30' } });
    return slider;
  };

  it('is saved when the slider loses focus', async () => {
    const slider = await movedSlider();

    await land(() => fireEvent.blur(slider));

    expect(saveHome).toHaveBeenCalledExactlyOnceWith('EH1 1BB', 55.95, -3.19, 30);
  });

  it('is not sent again on leaving after its save failed', async () => {
    const slider = await movedSlider();
    saveHome.mockRejectedValueOnce(new Error('down'));
    await land(() => fireEvent.mouseUp(slider));

    await land(() => fireEvent.blur(slider));

    expect(saveHome).toHaveBeenCalledTimes(1);
  });

  it('saves nothing when an untouched slider is left', async () => {
    getSettings.mockReset().mockResolvedValue(HOMED);
    saveHome.mockReset();
    renderModal();

    const slider = await screen.findByTestId('settings-radius-slider');
    await land(() => fireEvent.blur(slider));

    expect(saveHome).not.toHaveBeenCalled();
  });
});

describe('UserSettingsModal — radius choices that overtake one another', () => {
  const choose = (value) => land(() => {
    fireEvent.change(screen.getByTestId('settings-radius-slider'), { target: { value } });
    fireEvent.mouseUp(screen.getByTestId('settings-radius-slider'));
  });
  /** 30 sent and unanswered, with 40 waiting behind it. */
  const thirtyOutFortyWaiting = async () => {
    getSettings.mockReset().mockResolvedValue(HOMED);
    lookupPostcode.mockReset().mockResolvedValue(MORPETH);
    const first = deferred();
    const second = deferred();
    saveHome.mockReset().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
      .mockResolvedValue({ ...HOMED, localRadiusMiles: 40 });
    renderModal();
    await screen.findByTestId('settings-radius-slider');
    await choose('30');
    await choose('40');
    return { first, second };
  };
  const thirty = { ...HOMED, localRadiusMiles: 30 };

  it('sends only the newest of the radii that waited', async () => {
    const { first } = await thirtyOutFortyWaiting();
    await choose('44');
    await choose('46');

    await land(() => first.resolve(thirty));

    expect(saveHome.mock.calls.map((c) => c[3])).toEqual([30, 46]);
  });

  it('says nothing of an older save that failed while a newer one is still to go, and does not send that twice', async () => {
    const { first, second } = await thirtyOutFortyWaiting();

    await land(() => first.reject(new Error('down')));
    expect(screen.queryByTestId('settings-radius-error')).toBeNull();
    await choose('40');
    await land(() => second.resolve({ ...HOMED, localRadiusMiles: 40 }));

    expect(saveHome).toHaveBeenCalledTimes(2);
  });

  it('does not send the newer radius twice when the older save answers first', async () => {
    const { first, second } = await thirtyOutFortyWaiting();

    await land(() => first.resolve(thirty));
    await choose('40');
    await land(() => second.resolve({ ...HOMED, localRadiusMiles: 40 }));

    expect(saveHome).toHaveBeenCalledTimes(2);
  });

  it('keeps the newer choice for the next home save when an older save answers', async () => {
    const { first, second } = await thirtyOutFortyWaiting();
    await land(() => first.resolve(thirty));
    await saveMorpeth();

    await land(() => second.reject(new Error('down')));

    expect(saveHome).toHaveBeenLastCalledWith('NE61 1AA', 55.17, -1.69, 40);
  });
});

describe('UserSettingsModal — the save error stays with the postcode it was about', () => {
  const lookUp = async (postcode) => {
    fireEvent.change(screen.getByTestId('settings-postcode-input'), { target: { value: postcode } });
    await land(() => fireEvent.click(screen.getByTestId('settings-lookup-btn')));
  };
  const save = () => land(() => fireEvent.click(screen.getByTestId('settings-save-home-btn')));
  const open = async () => {
    getSettings.mockReset().mockResolvedValue(HOMED);
    // A fresh object per lookup, as the API answers.
    lookupPostcode.mockReset().mockImplementation(async (pc) => ({ ...MORPETH, postcode: pc }));
    saveHome.mockReset();
    renderModal();
    await screen.findByTestId('settings-radius-slider');
    await lookUp('NE61 1AA');
  };

  it('is not shown under a postcode looked up while the failing save was out', async () => {
    await open();
    const out = deferred();
    saveHome.mockReturnValue(out.promise);
    await save();
    await lookUp('NE1 7RU');

    await land(() => out.reject(new Error('down')));

    expect(screen.queryByTestId('settings-save-home-error')).toBeNull();
  });

  it('goes when another postcode is looked up', async () => {
    await open();
    saveHome.mockRejectedValue(new Error('down'));
    await save();
    expect(screen.getByTestId('settings-save-home-error')).toBeInTheDocument();

    await lookUp('NE1 7RU');

    expect(screen.queryByTestId('settings-save-home-error')).toBeNull();
  });
});

describe('UserSettingsModal — what counts as already saved', () => {
  const open = async (settings) => {
    getSettings.mockReset().mockResolvedValue(settings);
    lookupPostcode.mockReset().mockResolvedValue(MORPETH);
    saveHome.mockReset().mockResolvedValue(settings);
    renderModal();
    return screen.findByTestId('settings-radius-slider');
  };

  it.each([['never chosen', null], ['stored', 30]])(
    'saves nothing on a click that does not move a slider whose radius was %s', async (_, localRadiusMiles) => {
      const slider = await open({ ...HOMED, localRadiusMiles });

      await land(() => fireEvent.mouseUp(slider));

      expect(saveHome).not.toHaveBeenCalled();
    },
  );

  it('counts the radius a home save carried, and clears the error it had left', async () => {
    const slider = await open(HOMED);
    saveHome.mockRejectedValueOnce(new Error('down'));
    fireEvent.change(slider, { target: { value: '30' } });
    await land(() => fireEvent.mouseUp(slider));
    expect(screen.getByTestId('settings-radius-error')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('settings-postcode-input'), { target: { value: 'NE61 1AA' } });
    await land(() => fireEvent.click(screen.getByTestId('settings-lookup-btn')));

    await land(() => fireEvent.click(screen.getByTestId('settings-save-home-btn')));
    await land(() => fireEvent.mouseUp(slider));

    expect(screen.queryByTestId('settings-radius-error')).toBeNull();
    expect(saveHome).toHaveBeenCalledTimes(2);
    expect(saveHome).toHaveBeenLastCalledWith('NE61 1AA', 55.17, -1.69, 30);
  });
});

describe('UserSettingsModal — one dialog node across the drive-time refresh', () => {
  beforeEach(() => {
    [getSettings, refreshDriveTimes].forEach((fn) => fn.mockReset());
  });

  const node = () => screen.getByRole('dialog');

  it('keeps the same node through the settings body, the spinner, the result and back', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    const request = deferred();
    refreshDriveTimes.mockReturnValue(request.promise);
    renderModal();
    const refresh = await screen.findByRole('button', { name: 'Refresh drive times' });
    const dialog = node();

    fireEvent.click(refresh);
    expect(screen.getByTestId('settings-refresh-status')).toBeInTheDocument();
    expect(node()).toBe(dialog);

    await land(() => request.resolve({ locationsUpdated: 3, calculatedAt: '2026-04-02T10:00:00Z' }));
    expect(screen.getByRole('button', { name: 'Back to settings' })).toBeInTheDocument();
    expect(node()).toBe(dialog);

    fireEvent.click(screen.getByRole('button', { name: 'Back to settings' }));
    expect(screen.getByTestId('settings-body')).toBeInTheDocument();
    expect(node()).toBe(dialog);
  });

  it('keeps the same node when the refresh fails and the body returns', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    const request = deferred();
    refreshDriveTimes.mockReturnValue(request.promise);
    renderModal();
    const refresh = await screen.findByRole('button', { name: 'Refresh drive times' });
    const dialog = node();

    fireEvent.click(refresh);
    expect(node()).toBe(dialog);

    await land(() => request.reject(new Error('down')));
    expect(screen.getByText('Something went wrong — please try again.')).toBeInTheDocument();
    expect(node()).toBe(dialog);
  });

  it('still lands on Back to settings when the reader is resting on the dialog itself', async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    const request = deferred();
    refreshDriveTimes.mockReturnValue(request.promise);
    renderModal();
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh drive times' }));
    // A press on blank space during the wait leaves focus on the root, which only the result view's
    // own ref can tell apart from a control the reader chose.
    node().focus();

    await land(() => request.resolve({ locationsUpdated: 3, calculatedAt: '2026-04-02T10:00:00Z' }));
    expect(screen.getByRole('button', { name: 'Back to settings' })).toHaveFocus();
  });
});

describe('UserSettingsModal — an open delete region outlives a drive-time refresh', () => {
  beforeEach(() => {
    [getSettings, refreshDriveTimes].forEach((fn) => fn.mockReset());
  });

  /** Opens the region, types a password, then presses Refresh with its request held. */
  const typeThenRefresh = async () => {
    getSettings.mockResolvedValue(PRO_SETTINGS);
    const request = deferred();
    refreshDriveTimes.mockReturnValue(request.promise);
    renderModal();
    fireEvent.click(await screen.findByTestId('settings-delete-open'));
    fireEvent.change(screen.getByTestId('settings-delete-password'), { target: { value: 'hunter2!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh drive times' }));
    expect(screen.queryByTestId('settings-delete-region')).not.toBeInTheDocument();
    return request;
  };

  const expectRegionAsLeft = () => {
    expect(screen.getByTestId('settings-delete-region')).toBeInTheDocument();
    expect(screen.getByTestId('settings-delete-password')).toHaveValue('hunter2!');
    expect(screen.queryByTestId('settings-delete-open')).not.toBeInTheDocument();
  };

  it('is still open, with the password, after the result is dismissed', async () => {
    const request = await typeThenRefresh();
    await land(() => request.resolve({ locationsUpdated: 3, calculatedAt: '2026-04-02T10:00:00Z' }));

    fireEvent.click(screen.getByRole('button', { name: 'Back to settings' }));

    expectRegionAsLeft();
  });

  it('is still open, with the password, when the refresh fails', async () => {
    const request = await typeThenRefresh();

    await land(() => request.reject(new Error('down')));

    expectRegionAsLeft();
  });
});

describe('UserSettingsModal — what a radius save does with the home it gets back', () => {
  const MEASURED = { ...HOMED, driveTimesCalculatedAt: '2026-04-01T10:00:00Z' };

  const commitRadius = async (settings, answer) => {
    getSettings.mockReset().mockResolvedValue(settings);
    saveHome.mockReset().mockResolvedValue(answer);
    renderModal();
    const slider = await screen.findByTestId('settings-radius-slider');
    fireEvent.change(slider, { target: { value: '30' } });
    await land(() => fireEvent.mouseUp(slider));
    return slider;
  };

  it('sends nothing for a home with a postcode but no coordinates', async () => {
    await commitRadius({ ...HOMED, homeLatitude: null }, HOMED);

    expect(saveHome).not.toHaveBeenCalled();
    expect(screen.getByTestId('settings-radius-status')).toHaveTextContent('');
  });

  it('keeps the place name when the answer carries none', async () => {
    const { homePlaceName, ...unnamed } = { ...HOMED, homePlaceName: 'Edinburgh' };
    await commitRadius({ ...unnamed, homePlaceName }, { ...unnamed, localRadiusMiles: 30 });

    expect(saveHome).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('settings-home-current')).toHaveTextContent('Edinburgh');
  });

  it('keeps the drive times, and leaves Refresh off, when the answer still carries their stamp', async () => {
    await commitRadius(MEASURED, { ...MEASURED, localRadiusMiles: 30 });

    expect(saveHome).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('settings-drive-calc-time')).toBeInTheDocument();
    expect(screen.getByTestId('settings-refresh-drive-btn')).toBeDisabled();
  });
});

describe('UserSettingsModal — the radius of a Pro reader with no home', () => {
  it('is disabled, and says to set a postcode first', async () => {
    getSettings.mockReset().mockResolvedValue({ ...PRO_SETTINGS, homePostcode: null });
    renderModal();

    const slider = await screen.findByTestId('settings-radius-slider');

    expect(slider).toBeDisabled();
    expect(screen.getByText('Set a home postcode first — the radius is measured from it.')).toBeInTheDocument();
  });
});

describe('UserSettingsModal — what a refused refresh says', () => {
  it.each([
    [400, undefined, 'Set a home location first.'],
    [429, undefined, 'Drive times were refreshed recently. Please wait before trying again.'],
  ])('on a %s shows its own sentence', async (status, data, sentence) => {
    getSettings.mockReset().mockResolvedValue({ ...PRO_SETTINGS, driveTimesCalculatedAt: null });
    refreshDriveTimes.mockReset().mockRejectedValue({ response: { status, data } });
    renderModal();

    fireEvent.click(await screen.findByTestId('settings-refresh-drive-btn'));

    expect(await screen.findByTestId('settings-refresh-error')).toHaveTextContent(sentence);
  });
});

describe('UserSettingsModal — the "last calculated" label moves on while the dialog is open', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('counts the minutes without being reopened', async () => {
    // Only the clock and the interval. jsdom drives animation frames off the global `setTimeout`: one it asks for
    // while that is faked is thrown away by `useRealTimers`, and no frame fires again in this file, so every later
    // test waiting for a dialog to take focus fails (seen on shuffled orders).
    vi.useFakeTimers({
      now: Date.parse('2026-04-01T10:00:10Z'), toFake: ['Date', 'setInterval', 'clearInterval'],
    });
    getSettings.mockReset().mockResolvedValue({ ...PRO_SETTINGS, driveTimesCalculatedAt: '2026-04-01T10:00:00Z' });
    renderModal();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const line = screen.getByTestId('settings-drive-calc-time');
    expect(line).toHaveTextContent('Last calculated: Just now');

    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });

    expect(line).toHaveTextContent('Last calculated: 5 min ago');
  });
});

describe('UserSettingsModal — the home location', () => {
  const NO_HOME = {
    ...PRO_SETTINGS, homePostcode: null, homeLatitude: null, homeLongitude: null, homePlaceName: null,
  };
  const HOME = { ...PRO_SETTINGS, homeLatitude: 55.95, homeLongitude: -3.19 };
  const MOVED = {
    ...HOME, homePostcode: 'NE61 1AA', homeLatitude: 55.17, homeLongitude: -1.69, homePlaceName: null,
  };

  beforeEach(() => {
    [getSettings, lookupPostcode, saveHome, refreshDriveTimes].forEach((fn) => fn.mockReset());
    lookupPostcode.mockResolvedValue(MORPETH);
  });

  const open = async (settings = HOME, props = {}) => {
    getSettings.mockResolvedValue(settings);
    renderModal(props);
    return screen.findByTestId('settings-postcode-input');
  };
  const type = (value) => fireEvent.change(screen.getByTestId('settings-postcode-input'), { target: { value } });
  const lookUp = () => land(() => fireEvent.click(screen.getByTestId('settings-lookup-btn')));
  const save = () => land(() => fireEvent.click(screen.getByTestId('settings-save-home-btn')));
  const refreshButton = () => screen.getByTestId('settings-refresh-drive-btn');

  it('saves the postcode found, not one typed over it since', async () => {
    saveHome.mockReturnValue(new Promise(() => {}));
    await open();
    type('NE61 1AA');
    await lookUp();
    type('EH1');

    await save();

    expect(saveHome.mock.lastCall.slice(0, 3)).toEqual(['NE61 1AA', MORPETH.latitude, MORPETH.longitude]);
    expect(screen.getByTestId('settings-postcode-input')).toHaveValue('EH1');
  });

  it('names a home by its postcode when neither the save nor the lookup gave a place', async () => {
    const onHomeSaved = vi.fn();
    const unnamed = { ...MORPETH, placeName: undefined };
    lookupPostcode.mockResolvedValue(unnamed);
    const answer = { ...MOVED, homePlaceName: undefined };
    saveHome.mockResolvedValue(answer);
    await open(HOME, { onHomeSaved });
    type('NE61 1AA');
    await lookUp();
    await save();

    expect(screen.getByTestId('settings-home-current')).toHaveTextContent('NE61 1AA');
    expect(onHomeSaved).toHaveBeenCalledExactlyOnceWith({ ...answer, homePlaceName: null });
  });

  it.each(['a', 'Tab', 'Escape', ' '])('starts no lookup for the %j key in the field', async (key) => {
    const input = await open();
    type('NE61 1AA');

    await land(() => fireEvent.keyDown(input, { key }));

    expect(lookupPostcode).not.toHaveBeenCalled();
  });

  it.each([
    ['refused', { response: { status: 400 } }, 'Invalid postcode'],
    ['out of reach', new Error('Network Error'), "Couldn't look that up. Try again."],
    ['not answered by the postcode service', { response: { status: 502 } }, "Couldn't look that up. Try again."],
  ])('drops the earlier result and says why when a lookup is %s', async (_name, failure, words) => {
    await open();
    type('NE61 1AA');
    await lookUp();
    expect(screen.getByTestId('settings-lookup-result')).toBeInTheDocument();
    lookupPostcode.mockRejectedValue(failure);

    await lookUp();

    expect(screen.getByTestId('settings-lookup-error')).toHaveTextContent(words);
    expect(screen.getByTestId('settings-postcode-input').classList.contains('field-error'))
      .toBe(words === 'Invalid postcode');
    expect(screen.queryByTestId('settings-lookup-result')).toBeNull();
    expect(screen.getByTestId('settings-lookup-btn')).not.toHaveAttribute('aria-disabled');
  });

  it('sends the postcode trimmed, and looks up nothing for a field of spaces', async () => {
    const input = await open();
    type('   ');
    await land(() => fireEvent.keyDown(input, { key: 'Enter' }));
    expect(lookupPostcode).not.toHaveBeenCalled();

    type('  NE61 1AA  ');
    await lookUp();
    expect(lookupPostcode).toHaveBeenCalledExactlyOnceWith('NE61 1AA');
  });

  it('keeps one postcode field, and the reader in it, through a lookup, a failed save and a save', async () => {
    const input = await open();
    input.focus();
    type('NE61 1AA');
    await land(() => fireEvent.keyDown(input, { key: 'Enter' }));
    expect(screen.getByTestId('settings-postcode-input')).toBe(input);
    expect(input).toHaveFocus();

    saveHome.mockRejectedValueOnce(new Error('down')).mockResolvedValue(MOVED);
    await save();
    expect(screen.getByTestId('settings-postcode-input')).toBe(input);
    expect(input).toHaveFocus();

    await save();
    expect(screen.getByTestId('settings-postcode-input')).toBe(input);
    expect(input).toHaveValue('NE61 1AA');
  });

  it('sends a second press of Save nowhere, even once the first is answered', async () => {
    const out = deferred();
    saveHome.mockReturnValue(out.promise);
    await open();
    type('NE61 1AA');
    await lookUp();
    // The second write would only queue behind the first, so the first must answer for it to show.
    await save();
    await save();

    await land(() => out.resolve(MOVED));

    expect(saveHome).toHaveBeenCalledTimes(1);
  });

  it('draws a first home: the line, the slider and Refresh all follow the save', async () => {
    saveHome.mockResolvedValue(MOVED);
    await open(NO_HOME);
    expect(screen.queryByTestId('settings-home-current')).toBeNull();
    expect(screen.getByTestId('settings-radius-slider')).toBeDisabled();
    expect(refreshButton()).toBeDisabled();

    type('NE61 1AA');
    await lookUp();
    await save();

    expect(screen.getByTestId('settings-home-current')).toHaveTextContent('Morpeth');
    expect(screen.getByTestId('settings-radius-slider')).toBeEnabled();
    expect(refreshButton()).toBeEnabled();
    expect(screen.queryByTestId('settings-lookup-result')).toBeNull();
  });

  /** A save still out, then Refresh pressed: the two answers land in the order asked for. */
  const overlap = async (first) => {
    const saved = deferred();
    const measured = deferred();
    saveHome.mockReturnValue(saved.promise);
    refreshDriveTimes.mockReturnValue(measured.promise);
    await open();
    type('NE61 1AA');
    await lookUp();
    await save();
    await land(() => fireEvent.click(refreshButton()));
    const answerSave = () => land(() => saved.resolve(MOVED));
    const answerRefresh = () => land(() => measured.resolve({
      locationsUpdated: 3, calculatedAt: new Date().toISOString(),
    }));
    await (first === 'save' ? answerSave() : answerRefresh());
    await (first === 'save' ? answerRefresh() : answerSave());
    await land(() => fireEvent.click(screen.getByTestId('settings-refresh-dismiss')));
  };

  it('after a save lands under the spinner: the new home, the new stamp, and Refresh still offered', async () => {
    await overlap('save');

    expect(screen.getByTestId('settings-home-current')).toHaveTextContent('Morpeth');
    expect(screen.getByTestId('settings-drive-calc-time')).toBeInTheDocument();
    expect(refreshButton()).toBeEnabled();
    expect(screen.queryByTestId('settings-lookup-result')).toBeNull();
  });

  it('after a save lands behind the refresh: the new home, no stamp, and Refresh offered', async () => {
    await overlap('refresh');

    expect(screen.getByTestId('settings-home-current')).toHaveTextContent('Morpeth');
    expect(screen.queryByTestId('settings-drive-calc-time')).toBeNull();
    expect(refreshButton()).toBeEnabled();
  });
});

describe('UserSettingsModal — what the one read on opening seeds', () => {
  const SERVED = {
    ...PRO_SETTINGS,
    homeLatitude: 55.95,
    homeLongitude: -3.19,
    localRadiusMiles: 36,
    marketingEmailOptIn: true,
    driveTimesCalculatedAt: '2026-04-01T10:00:00Z',
  };

  beforeEach(() => {
    [getSettings, lookupPostcode, saveHome, refreshDriveTimes].forEach((fn) => fn.mockReset());
    getSettings.mockResolvedValue(SERVED);
  });

  it('seeds the field, the radius, the consent box and which home the drive times are for', async () => {
    renderModal();
    expect(await screen.findByTestId('settings-postcode-input')).toHaveValue('EH1 1BB');
    expect(screen.getByTestId('settings-radius-slider')).toHaveValue('36');
    expect(screen.getByRole('checkbox', { name: /occasional emails/i })).toBeChecked();
    expect(screen.getByTestId('settings-refresh-drive-btn')).toBeDisabled();
  });

  it('gives the write queue the served radius, which the next home save carries', async () => {
    lookupPostcode.mockResolvedValue(MORPETH);
    saveHome.mockReturnValue(new Promise(() => {}));
    renderModal();
    await screen.findByTestId('settings-postcode-input');

    await saveMorpeth();

    expect(saveHome).toHaveBeenCalledExactlyOnceWith('NE61 1AA', 55.17, -1.69, 36);
  });

  it('leaves the reader on the new home line after a save, though the dialog was opened for the field', async () => {
    lookupPostcode.mockResolvedValue(MORPETH);
    saveHome.mockResolvedValue({ ...SERVED, homePostcode: 'NE61 1AA', driveTimesCalculatedAt: null });
    renderModal({ focusField: 'postcode' });
    await waitFor(() => expect(screen.getByTestId('settings-postcode-input')).toHaveFocus());
    fireEvent.change(screen.getByTestId('settings-postcode-input'), { target: { value: 'NE61 1AA' } });
    await land(() => fireEvent.click(screen.getByTestId('settings-lookup-btn')));
    screen.getByTestId('settings-save-home-btn').focus();

    await land(() => fireEvent.click(screen.getByTestId('settings-save-home-btn')));

    expect(screen.getByTestId('settings-home-current')).toHaveFocus();
  });

  it.each([
    ['a Lite reader with a home', 'LITE_USER', 'EH1 1BB', true],
    ['a Pro reader with no home', 'PRO_USER', null, false],
  ])('tells %s what a postcode sets only if their plan lacks drive times', async (_who, role, homePostcode, told) => {
    getSettings.mockResolvedValue({ ...SERVED, role, homePostcode });
    renderModal();
    await screen.findByTestId('settings-postcode-input');

    expect(screen.queryByText(/Your postcode sets your light times/) !== null).toBe(told);
  });

  it('reads once per opening, through a refresh and back, and does not take the field again', async () => {
    getSettings.mockResolvedValue({ ...SERVED, driveTimesCalculatedAt: null });
    refreshDriveTimes.mockResolvedValue({ locationsUpdated: 1, calculatedAt: new Date().toISOString() });
    renderModal({ focusField: 'postcode' });
    await waitFor(() => expect(screen.getByTestId('settings-postcode-input')).toHaveFocus());

    await land(() => fireEvent.click(screen.getByTestId('settings-refresh-drive-btn')));
    await land(() => fireEvent.click(screen.getByTestId('settings-refresh-dismiss')));

    expect(screen.getByTestId('settings-drive-calc-time')).toHaveFocus();
    expect(getSettings).toHaveBeenCalledTimes(1);
  });
});

describe('UserSettingsModal — a home save that lands leaves a newer lookup alone', () => {
  const NEWER = {
    postcode: 'EH1 1AA', placeName: 'Old Town', latitude: 55.95, longitude: -3.19,
  };
  const MOVED = {
    ...PRO_SETTINGS, homePostcode: 'NE61 1AA', homeLatitude: 55.17, homeLongitude: -1.69, homePlaceName: null,
  };

  beforeEach(() => {
    [getSettings, lookupPostcode, saveHome, refreshDriveTimes].forEach((fn) => fn.mockReset());
    getSettings.mockResolvedValue(PRO_SETTINGS);
    lookupPostcode.mockResolvedValueOnce(MORPETH).mockResolvedValueOnce(NEWER);
  });

  const type = (value) => fireEvent.change(screen.getByTestId('settings-postcode-input'), { target: { value } });
  const lookUp = () => land(() => fireEvent.click(screen.getByTestId('settings-lookup-btn')));
  const pressSave = () => land(() => fireEvent.click(screen.getByTestId('settings-save-home-btn')));

  it('keeps the newer result and its Save, and leaves focus where the reader is', async () => {
    const first = deferred();
    saveHome.mockReturnValueOnce(first.promise).mockReturnValue(new Promise(() => {}));
    renderModal();
    await screen.findByTestId('settings-postcode-input');
    type('NE61 1AA');
    await lookUp();
    await pressSave();
    type('EH1 1AA');
    await lookUp();
    screen.getByTestId('settings-lookup-btn').focus();

    await land(() => first.resolve(MOVED));

    expect(screen.getByTestId('settings-lookup-result')).toHaveTextContent('Old Town');
    expect(screen.getByTestId('settings-lookup-btn')).toHaveFocus();
    await pressSave();
    expect(saveHome.mock.lastCall.slice(0, 3)).toEqual(['EH1 1AA', NEWER.latitude, NEWER.longitude]);
  });
});
