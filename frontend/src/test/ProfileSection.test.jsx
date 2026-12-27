import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import ProfileSection from '../components/settings/ProfileSection.jsx';

const ALICE = { username: 'alice', email: 'alice@example.com', role: 'PRO_USER' };

describe('ProfileSection', () => {
  it('shows the heading, username and email', () => {
    render(<ProfileSection settings={ALICE} />);
    expect(screen.getByRole('heading', { level: 3, name: 'Profile' })).toBeInTheDocument();
    expect(screen.getByText('alice')).toHaveClass('text-ink');
    expect(screen.getByText('alice@example.com')).toHaveClass('text-ink-2');
  });

  it.each([
    ['ADMIN', 'Admin', 'bg-danger/15', 'border-danger/50', 'text-danger-2'],
    ['PRO_USER', 'Pro', 'bg-caution/15', 'border-caution/50', 'text-caution'],
    ['LITE_USER', 'Lite', 'bg-tide/15', 'border-tide/50', 'text-tide-light'],
  ])('badges %s as %s in that role’s colours', (role, text, bg, border, ink) => {
    render(<ProfileSection settings={{ ...ALICE, role }} />);
    const badge = screen.getByTestId('settings-role-badge');
    expect(badge).toHaveTextContent(text);
    expect(badge).toHaveClass(bg, border, ink, 'rounded-full', 'border');
  });

  it.each([
    ['no role', undefined],
    ['a role it has no label for', 'GUEST'],
  ])('draws no badge for %s', (_name, role) => {
    render(<ProfileSection settings={{ ...ALICE, role }} />);
    expect(screen.queryByTestId('settings-role-badge')).not.toBeInTheDocument();
    expect(screen.getByText('alice')).toBeInTheDocument();
  });

  it('draws no email line when there is no email', () => {
    const { container } = render(<ProfileSection settings={{ ...ALICE, email: null }} />);
    expect(container.querySelector('.text-ink-2')).toBeNull();
  });
});
