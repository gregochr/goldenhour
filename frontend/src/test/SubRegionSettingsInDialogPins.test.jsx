import { saveSubRegions } from '../api/subRegionApi.js';
import { describe, it, expect, vi } from 'vitest';
import {
  act, render, screen, waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UserSettingsModal from '../components/UserSettingsModal.jsx';
import { getSettings } from '../api/settingsApi';
import { getSubRegions } from '../api/subRegionApi.js';
import { OPEN } from './subRegionFixtures.js';

vi.mock('../api/settingsApi', () => ({
  getSettings: vi.fn(),
  lookupPostcode: vi.fn(),
  saveHome: vi.fn(),
  refreshDriveTimes: vi.fn(),
  reverseLookupPostcode: vi.fn(),
}));
vi.mock('../api/accountApi', () => ({ deleteAccount: vi.fn() }));
vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn(), saveSubRegions: vi.fn() }));

let mockIsMobile = true;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockIsMobile }));

/** Opens Settings, swaps a pick in the sub-region picker and presses Save, which asks first. */
async function askInSettings(user) {
  getSettings.mockResolvedValue({ username: 'bob', email: 'bob@example.com', role: 'LITE_USER' });
  getSubRegions.mockResolvedValue(OPEN);
  render(<UserSettingsModal onClose={vi.fn()} />);
  await user.click(await screen.findByTestId('sub-regions-open'));
  await user.click(screen.getByRole('checkbox', { name: /Newcastle/ }));
  await user.click(screen.getByTestId('sub-regions-save'));
}

describe('the phone sheet inside the real Settings window', () => {
  it('leaves Settings usable after Escape on the confirmation', async () => {
    const user = userEvent.setup();
    await askInSettings(user);
    expect(screen.getByTestId('sub-regions-sheet-confirm')).toBeInTheDocument();
    expect(screen.getByTestId('settings-modal')).toHaveAttribute('inert');

    // The first press steps back to the picker, the second closes the sheet.
    await user.keyboard('{Escape}');
    expect(screen.getByTestId('sub-regions-sheet')).toBeInTheDocument();
    await user.keyboard('{Escape}');

    expect(screen.queryByTestId('bottom-sheet')).toBeNull();
    expect(screen.getByTestId('settings-modal')).not.toHaveAttribute('inert');
  });
});

describe('the desktop confirmation inside the real Settings window', () => {
  it('hands focus to Change only once Settings can take it', async () => {
    mockIsMobile = false;
    const user = userEvent.setup();
    saveSubRegions.mockResolvedValue(OPEN);
    await askInSettings(user);
    // jsdom lets an inert button take focus and a browser does not, so note what was true as it landed.
    const landings = [];
    const note = (event) => {
      if (event.target.dataset.testid === 'sub-regions-open') landings.push(Boolean(event.target.closest('[inert]')));
    };
    document.addEventListener('focusin', note);

    await user.click(screen.getByTestId('sub-region-confirm-save'));

    await waitFor(() => expect(screen.getByTestId('settings-modal')).not.toHaveAttribute('inert'));
    await act(async () => {});
    expect(landings).toEqual([false]);
    expect(screen.getByTestId('sub-regions-open')).toHaveFocus();
    document.removeEventListener('focusin', note);
  });
});
