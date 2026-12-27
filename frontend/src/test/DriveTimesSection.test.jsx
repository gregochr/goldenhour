import { createRef } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import DriveTimesSection from '../components/settings/DriveTimesSection.jsx';
import { LANDING_TARGET } from '../utils/settingsLanding.js';

vi.mock('../components/guide/GuideLink.jsx', () => ({
  GuideWhy: ({ section }) => <span data-testid="why">{section}</span>,
}));

const NOW = Date.parse('2026-04-01T10:05:00Z');
const STAMP = '2026-04-01T10:00:00Z';

const draw = (over = {}, driveOver = {}) => {
  const drive = {
    postcodeChanged: true,
    refreshError: null,
    refreshErrorId: 'e',
    refreshBtnRef: createRef(),
    driveCalcRef: createRef(),
    refreshErrorRef: createRef(),
    handleRefresh: vi.fn(),
    ...driveOver,
  };
  render(<DriveTimesSection drive={drive} isPro hasHome calculatedAt={STAMP} now={NOW} {...over} />);
  return drive;
};
const button = () => screen.getByTestId('settings-refresh-drive-btn');

describe('DriveTimesSection', () => {
  it('offers Refresh and says when the times were last calculated', () => {
    const drive = draw();
    expect(screen.getByRole('heading', { level: 3, name: 'Drive times' })).toBeInTheDocument();
    expect(button()).toBeEnabled();
    expect(button()).not.toHaveAttribute('aria-describedby');
    expect(drive.refreshBtnRef.current).toBe(button());
    const line = screen.getByTestId('settings-drive-calc-time');
    expect(line).toHaveTextContent('Last calculated: 5 min ago');
    expect(drive.driveCalcRef.current).toBe(line);
    // A place focus is put, never a tab stop, with the outline that shows it got there.
    expect(line).toHaveAttribute('tabindex', '-1');
    expect(line).toHaveClass(...LANDING_TARGET.split(' '));
    expect(screen.queryByTestId('settings-refresh-error')).not.toBeInTheDocument();
    expect(screen.queryByTestId('why')).not.toBeInTheDocument();
    fireEvent.click(button());
    expect(drive.handleRefresh).toHaveBeenCalledTimes(1);
  });

  it('says nothing of the time before the clock is read', () => {
    draw({ now: null });
    expect(screen.getByTestId('settings-drive-calc-time')).toHaveTextContent(/^Last calculated:$/);
  });

  it('has no line for times never calculated', () => {
    draw({ calculatedAt: null });
    expect(screen.queryByTestId('settings-drive-calc-time')).not.toBeInTheDocument();
  });

  it('is disabled once the times match the home', () => {
    draw({}, { postcodeChanged: false });
    expect(button()).toBeDisabled();
  });

  it('with no home: disabled, and says why', () => {
    draw({ hasHome: false });
    expect(button()).toBeDisabled();
    expect(screen.getByText('Set a home location first.')).toBeInTheDocument();
  });

  it('for a Lite reader: disabled, greyed, no time, and the guide’s door outside the greying', () => {
    draw({ isPro: false });
    expect(button()).toBeDisabled();
    expect(button().parentElement).toHaveClass('opacity-45', 'pointer-events-none');
    expect(screen.queryByTestId('settings-drive-calc-time')).not.toBeInTheDocument();
    expect(screen.getByTestId('why')).toHaveTextContent('settingsDrive');
    expect(button().parentElement).not.toContainElement(screen.getByTestId('why'));
  });

  it('shows a failure and describes the button with it', () => {
    const drive = draw({}, { refreshError: 'No' });
    const error = screen.getByTestId('settings-refresh-error');
    expect(error).toHaveTextContent('No');
    expect(error).toHaveAttribute('id', 'e');
    expect(drive.refreshErrorRef.current).toBe(error);
    expect(error).toHaveAttribute('tabindex', '-1');
    expect(error).toHaveClass(...LANDING_TARGET.split(' '));
    expect(button()).toHaveAttribute('aria-describedby', 'e');
  });
});
