import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import HomeStep from '../components/register/HomeStep.jsx';

vi.mock('../api/settingsApi.js', () => ({ lookupPostcode: vi.fn(), saveHome: vi.fn() }));

describe('HomeStep', () => {
  it('asks where home is, and hands Skip to the page', () => {
    const skip = vi.fn(() => Promise.resolve());
    render(<HomeStep onSaved={vi.fn()} onSkip={skip} />);

    expect(screen.getByTestId('home-step')).toHaveTextContent("Where's home?");
    expect(screen.getByTestId('home-input')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }));

    expect(skip).toHaveBeenCalledTimes(1);
  });
});
