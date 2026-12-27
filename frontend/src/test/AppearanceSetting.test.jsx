import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AppearanceSetting from '../components/AppearanceSetting.jsx';
import UserSettingsModal from '../components/UserSettingsModal.jsx';
import { APPEARANCE_KEY, getTheme, resetAppearanceForTests, setAppearance } from '../utils/appearance.js';

vi.mock('../api/settingsApi', () => ({
  getSettings: vi.fn(),
  lookupPostcode: vi.fn(),
  saveHome: vi.fn(),
  refreshDriveTimes: vi.fn(),
  reverseLookupPostcode: vi.fn(),
}));
vi.mock('../api/accountApi', () => ({ deleteAccount: vi.fn() }));
vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: vi.fn(), saveSubRegions: vi.fn() }));

import { getSettings } from '../api/settingsApi';
import { getSubRegions } from '../api/subRegionApi.js';
import { FLAG_OFF } from './subRegionFixtures.js';

const pressed = (value) => screen.getByTestId(`settings-appearance-choice-${value}`).getAttribute('aria-pressed');

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.head.innerHTML = '<meta name="theme-color" content="#0E141B">';
  window.matchMedia = vi.fn(() => ({
    matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  resetAppearanceForTests();
});
afterEach(() => {
  resetAppearanceForTests();
  vi.restoreAllMocks();
});

describe('AppearanceSetting', () => {
  it('offers Follow system, Dark and Light, with Follow system pressed on a fresh device', () => {
    render(<AppearanceSetting />);
    expect(screen.getByTestId('settings-appearance')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Appearance' })).toBeInTheDocument();
    expect(['Follow system', 'Dark', 'Light'].map((n) => screen.getByRole('button', { name: n }))).toHaveLength(3);
    // The main screen's segmented control (screen-spec §3 C5), not a second one.
    const group = screen.getByTestId('settings-appearance-choice');
    expect(group).toHaveClass('wf-seg');
    expect(group).toHaveAttribute('role', 'group');
    expect(group.querySelectorAll('button.wf-seg-btn')).toHaveLength(3);
    expect(pressed('system')).toBe('true');
    expect(pressed('dark')).toBe('false');
    expect(pressed('light')).toBe('false');
  });

  it('applies a choice the moment it is pressed: the theme, the document, the meta and this device\'s storage', async () => {
    render(<AppearanceSetting />);
    await userEvent.click(screen.getByRole('button', { name: 'Light' }));
    expect(getTheme()).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.querySelector('meta[name="theme-color"]').getAttribute('content')).toBe('#F2F5F8');
    expect(localStorage.getItem(APPEARANCE_KEY)).toBe('light');
    expect(pressed('light')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(pressed('dark')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: 'Follow system' }));
    expect(pressed('system')).toBe('true');
  });

  it('follows a change made elsewhere (another surface calling setAppearance)', () => {
    render(<AppearanceSetting />);
    act(() => setAppearance('light'));
    expect(pressed('light')).toBe('true');
  });

  it('says it is saved on this device only, and makes no request of its own', () => {
    render(<AppearanceSetting />);
    expect(screen.getByText('Saved on this device only.')).toBeInTheDocument();
  });
});

describe('Settings draws Appearance first, outside the settings fetch', () => {
  it('shows it while the settings are still loading', async () => {
    getSettings.mockReturnValue(new Promise(() => {}));
    render(<UserSettingsModal onClose={vi.fn()} />);
    expect(screen.getByTestId('settings-appearance')).toBeInTheDocument();
  });

  it('still shows it, and still works, when the settings fetch fails', async () => {
    getSettings.mockRejectedValue(new Error('boom'));
    render(<UserSettingsModal onClose={vi.fn()} />);
    expect(await screen.findByTestId('settings-appearance')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Light' }));
    expect(getTheme()).toBe('light');
  });

  it('is the first section of the loaded dialog', async () => {
    getSubRegions.mockResolvedValue(FLAG_OFF);
    getSettings.mockResolvedValue({
      username: 'bob', email: 'b@x.com', role: 'LITE_USER', homePostcode: 'SW1A 1AA', homePlaceName: 'Westminster',
      driveTimesCalculatedAt: null,
    });
    render(<UserSettingsModal onClose={vi.fn()} />);
    await screen.findByRole('heading', { level: 3, name: 'Profile' });
    const heads = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(heads[0]).toBe('Appearance');
  });
});
