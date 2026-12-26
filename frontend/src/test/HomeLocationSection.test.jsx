import { createRef } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import HomeLocationSection from '../components/settings/HomeLocationSection.jsx';

vi.mock('../components/guide/GuideLink.jsx', () => ({
  GuideWhy: ({ section }) => <span data-testid="why">{section}</span>,
}));

const FOUND = { postcode: 'NE61 1AA', placeName: 'Morpeth', latitude: 55.1667, longitude: -1.69 };
const SETTINGS = { homePostcode: 'EH1 1BB', homePlaceName: 'Edinburgh' };

const draw = (homeOver = {}, props = {}) => {
  const home = {
    postcode: 'EH1 1BB',
    setPostcode: vi.fn(),
    postcodeRef: createRef(),
    homeLineRef: createRef(),
    saveButtonRef: createRef(),
    lookupResult: null,
    lookupError: null,
    shownError: null,
    lookingUp: false,
    canLocate: false,
    locating: false,
    saving: false,
    failedSave: null,
    handleLookup: vi.fn(),
    handleLocate: vi.fn(),
    handleSave: vi.fn(),
    handleKeyDown: vi.fn(),
    ...homeOver,
  };
  render(
    <HomeLocationSection settings={SETTINGS} hasHome isPro home={home} {...props}>
      <span data-testid="radius">radius</span>
    </HomeLocationSection>,
  );
  return home;
};
const field = () => screen.getByRole('textbox', { name: 'Home location' });

describe('HomeLocationSection', () => {
  it('names the saved home, holds the field and its refs, and draws its children', () => {
    const home = draw();
    expect(screen.getByTestId('settings-home-current')).toHaveTextContent('Edinburgh');
    expect(home.homeLineRef.current).toBe(screen.getByTestId('settings-home-current'));
    expect(home.postcodeRef.current).toBe(field());
    expect(screen.getByTestId('radius')).toBeInTheDocument();
    expect(screen.queryByTestId('why')).not.toBeInTheDocument();
    expect(screen.queryByTestId('settings-use-location')).not.toBeInTheDocument();
    expect(screen.queryByTestId('settings-lookup-result')).not.toBeInTheDocument();
  });

  it('falls back to the postcode for a home with no place name', () => {
    draw({}, { settings: { homePostcode: 'EH1 1BB' } });
    expect(screen.getByTestId('settings-home-current')).toHaveTextContent('EH1 1BB');
  });

  it('has no line with no home', () => {
    draw({}, { hasHome: false });
    expect(screen.queryByTestId('settings-home-current')).not.toBeInTheDocument();
  });

  it('wires the field and Look up to the handlers', () => {
    const home = draw();
    fireEvent.change(field(), { target: { value: 'X' } });
    expect(home.setPostcode).toHaveBeenCalledExactlyOnceWith('X');
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(home.handleKeyDown).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
    expect(home.handleLookup).toHaveBeenCalledTimes(1);
  });

  it('is empty-disabled and busy-held', () => {
    draw({ postcode: ' ', lookingUp: true });
    const button = screen.getByTestId('settings-lookup-btn');
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Looking up…');
    expect(button).toHaveAttribute('aria-disabled', 'true');
  });

  it('marks the field invalid and describes it for a typed error', () => {
    draw({ lookupError: 'Invalid postcode', shownError: 'Invalid postcode' });
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    expect(field()).toHaveClass('field-error');
    expect(field()).toHaveAccessibleDescription('Invalid postcode');
  });

  it('does not mark it for a location error', () => {
    draw({ shownError: 'No location' });
    expect(field()).not.toHaveAttribute('aria-invalid');
    expect(field()).not.toHaveClass('field-error');
    expect(field()).toHaveAccessibleDescription('No location');
  });

  it('shows a lookup’s result with its Save, and the failure under that result only', () => {
    const home = draw({ lookupResult: FOUND, failedSave: FOUND });
    expect(home.saveButtonRef.current).toBe(screen.getByRole('button', { name: 'Save' }));
    expect(screen.queryByTestId('settings-home-current')).not.toBeInTheDocument();
    expect(screen.getByTestId('settings-lookup-result')).toHaveTextContent('Morpeth55.1667, -1.6900');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(home.handleSave).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save. Try again.");
  });

  it('keeps an older failure off another result, and says Saving… without disabling', () => {
    draw({ lookupResult: FOUND, failedSave: { ...FOUND }, saving: true });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const button = screen.getByTestId('settings-save-home-btn');
    expect(button).toHaveTextContent('Saving…');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toBeEnabled();
  });

  it.each([
    ['idle', {}, 'Use my location', null],
    ['locating', { locating: true }, 'Locating…', 'true'],
    ['looking up', { lookingUp: true }, 'Use my location', 'true'],
    ['saving', { saving: true }, 'Use my location', 'true'],
  ])('offers the location link: %s', (_name, over, text, held) => {
    const home = draw({ canLocate: true, ...over });
    const link = screen.getByTestId('settings-use-location');
    expect(link).toHaveTextContent(text);
    expect(link.getAttribute('aria-disabled')).toBe(held);
    fireEvent.click(link);
    expect(home.handleLocate).toHaveBeenCalledTimes(1);
  });

  it('gives a Lite reader the radius’s guide door', () => {
    draw({}, { isPro: false });
    expect(screen.getByTestId('why')).toHaveTextContent('settingsRadius');
  });
});
