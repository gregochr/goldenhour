import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import SubRegionsStep from '../components/register/SubRegionsStep.jsx';
import { makeState } from './subRegionFixtures.js';

const draw = (over = {}) => {
  const choice = {
    state: makeState(), selected: [10], choose: vi.fn(), save: vi.fn(), error: '', busy: false, ...over,
  };
  const back = vi.fn();
  render(<SubRegionsStep choice={choice} onBack={back} />);
  return { choice, back };
};

describe('SubRegionsStep', () => {
  it('draws the picker as the fifth step, and passes every press to the choice', () => {
    const { choice, back } = draw();
    const step = screen.getByTestId('sub-regions-step');

    fireEvent.click(screen.getByRole('checkbox', { name: /Newcastle/ }));
    fireEvent.click(screen.getByTestId('sub-regions-step-continue'));
    fireEvent.click(screen.getByTestId('sub-regions-step-back'));

    expect(step).toHaveTextContent('Step 5 of 6');
    expect(step).toHaveTextContent(`Pick up to ${choice.state.limit} areas.`);
    expect(choice.choose).toHaveBeenCalledTimes(1);
    expect(choice.save).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('shows a failed save', () => {
    draw({ error: 'Not those.' });

    expect(screen.getByTestId('sub-regions-step')).toHaveTextContent('Not those.');
  });
});
