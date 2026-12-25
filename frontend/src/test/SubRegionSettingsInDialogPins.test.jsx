import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UserSettingsModal from '../components/UserSettingsModal.jsx';
import { getSettings } from '../api/settingsApi';
import { getSubRegions } from '../api/subRegionApi.js';
import { OPEN } from './subRegionFixtures.js';

vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => true }));
vi.mock('../api/settingsApi', () => ({
  getSettings: vi.fn(),
  lookupPostcode: vi.fn(),
  saveHome: vi.fn(),
  refreshDriveTimes: vi.fn(),
  reverseLookupPostcode: vi.fn(),
}));
vi.mock('../api/accountApi', () => ({ deleteAccount: vi.fn() }));
vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn(), saveSubRegions: vi.fn() }));

describe('the phone sheet inside the real Settings window', () => {
  it('leaves Settings usable after Escape on the confirmation', async () => {
    const user = userEvent.setup();
    getSettings.mockResolvedValue({ username: 'bob', email: 'bob@example.com', role: 'LITE_USER' });
    getSubRegions.mockResolvedValue(OPEN);
    render(<UserSettingsModal onClose={vi.fn()} />);
    await user.click(await screen.findByTestId('sub-regions-open'));
    await user.click(screen.getByRole('checkbox', { name: /Newcastle/ }));
    await user.click(screen.getByTestId('sub-regions-save'));
    expect(screen.getByTestId('sub-regions-sheet-confirm')).toBeInTheDocument();
    expect(screen.getByTestId('settings-modal')).toHaveAttribute('inert');

    await user.keyboard('{Escape}');

    expect(screen.queryByTestId('bottom-sheet')).toBeNull();
    expect(screen.getByTestId('settings-modal')).not.toHaveAttribute('inert');
  });
});
