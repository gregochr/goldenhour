import React, { useRef } from 'react';
import PropTypes from 'prop-types';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import SunNightSwitch from '../components/map/SunNightSwitch.jsx';

function Host({ shown }) {
  const pillRef = useRef(null);
  return (
    <>
      {shown && <SunNightSwitch mode="sun" onChange={() => {}} unmountFocusRef={pillRef} />}
      <button type="button" ref={pillRef}>window</button>
      <button type="button">elsewhere</button>
    </>
  );
}

Host.propTypes = { shown: PropTypes.bool.isRequired };

describe('SunNightSwitch leaving', () => {
  it('hands focus to the named control when it held focus', () => {
    const { rerender } = render(<Host shown />);
    screen.getByRole('radio', { name: 'Sun' }).focus();
    rerender(<Host shown={false} />);
    expect(screen.getByRole('button', { name: 'window' })).toHaveFocus();
  });

  it('leaves focus alone when it was elsewhere', () => {
    const { rerender } = render(<Host shown />);
    screen.getByRole('button', { name: 'elsewhere' }).focus();
    rerender(<Host shown={false} />);
    expect(screen.getByRole('button', { name: 'elsewhere' })).toHaveFocus();
  });
});
