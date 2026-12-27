import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import SettingsBody from '../components/settings/SettingsBody.jsx';

vi.mock('../components/AppearanceSetting.jsx', () => ({ default: () => <div data-testid="appearance" /> }));

/** A record still loading, or with nothing read: the two states the dialog tests do not draw alone. */
const record = (loading) => ({
  settings: null,
  loading,
  homeWrites: { saveRadiusOnLeave: vi.fn() },
  drive: {},
  localRadius: {
    radius: 22, setRadius: vi.fn(), radiusSaving: false, radiusError: false, handleRadiusCommit: vi.fn(),
  },
  home: {},
});
const marketing = {
  marketingOptIn: false, marketingSaving: false, marketingSaved: false, marketingError: false,
  marketingErrorId: 'e', marketingBoxRef: { current: null }, handleMarketingChange: vi.fn(),
};
const draw = (loading) => render(
  <SettingsBody record={record(loading)} marketing={marketing} deletion={{}} onStackedChange={vi.fn()} />,
);

describe('SettingsBody', () => {
  it('draws Appearance over the loading line', () => {
    draw(true);
    expect(screen.getByTestId('appearance')).toBeInTheDocument();
    expect(screen.getByText('Loading…')).toBeInTheDocument();
  });

  it('keeps the loading line until the read is over, even with settings in hand', () => {
    render(
      <SettingsBody
        record={{ ...record(true), settings: { role: 'PRO_USER' } }}
        marketing={marketing}
        deletion={{}}
        onStackedChange={vi.fn()}
      />,
    );
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByText('Profile')).not.toBeInTheDocument();
  });

  it('draws Appearance over the failure', () => {
    draw(false);
    expect(screen.getByTestId('appearance')).toBeInTheDocument();
    expect(screen.getByText('Failed to load settings.')).toBeInTheDocument();
  });
});

describe('SettingsBody, Directions', () => {
  it.each([['loading', true], ['failed', false]])('still offers the choice while %s', (_name, loading) => {
    draw(loading);
    expect(screen.getByRole('group', { name: 'Directions' })).toBeInTheDocument();
  });
});
