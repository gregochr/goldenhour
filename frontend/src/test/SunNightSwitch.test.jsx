import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import SunNightSwitch from '../components/map/SunNightSwitch.jsx';

const night = () => screen.getByRole('radio', { name: /^Night/ });

const draw = (props) => render(<SunNightSwitch mode="sun" onChange={() => {}} {...props} />);

describe('SunNightSwitch segments', () => {
  it('reads Day and Night, under a group named for both', () => {
    draw();
    expect(screen.getByRole('radiogroup', { name: 'Day or night' })).toBeInTheDocument();
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['Day', 'Night']);
  });

  it('draws the moon with no name beyond "Night" and no tooltip on a plain night', () => {
    draw();
    expect(night()).toHaveAccessibleName('Night');
    expect(night()).not.toHaveAttribute('title');
    expect(night().querySelector('svg')).not.toHaveClass('wf-topic-ico');
  });

  it.each([
    ['AURORA', 'Night, aurora forecast tonight'],
    ['METEOR', 'Night, meteors forecast tonight'],
    ['NLC', 'Night, noctilucent cloud forecast tonight'],
  ])('draws the %s icon for the moon, and says it in the name and tooltip', (kind, name) => {
    draw({ nightKind: kind, nightName: name });
    expect(night()).toHaveAccessibleName(name);
    expect(night()).toHaveAttribute('title', name);
    expect(night().querySelector('svg')).toHaveClass('wf-topic-ico');
    expect(night()).toHaveTextContent(/^Night$/);
  });
});
