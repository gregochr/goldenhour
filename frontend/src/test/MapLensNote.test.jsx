import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import MapLensNote from '../components/map/MapLensNote.jsx';

/**
 * `components/map/MapLensNote.jsx` (code-quality-plan.md Phase 2f-7b): the door lens note's render conditions, text
 * and Clear button. The integrated behaviour (the five resets and the focus fallback, which stay in `MapView`) is
 * proven by the `MapView*` suites that read `map-lens-note`.
 */
const mount = (props = {}) => {
  const onClear = vi.fn();
  render(
    <MapLensNote planDoor="plan" lensClauses={[]} carryClauses={[]} onClear={onClear} {...props} />,
  );
  return { onClear };
};

describe('MapLensNote', () => {
  it('is absent without a door', () => {
    mount({ planDoor: null, lensClauses: ['showing 4 spots'] });
    expect(screen.queryByTestId('map-lens-note')).toBeNull();
  });

  it('is absent with a door but no clauses', () => {
    mount();
    expect(screen.queryByTestId('map-lens-note')).toBeNull();
  });

  it('capitalises the lens clauses when nothing is carried', () => {
    mount({ lensClauses: ['showing 4 spots', 'sunrise only'] });
    expect(screen.getByTestId('map-lens-note').querySelector('span').textContent)
      .toBe('Showing 4 spots · sunrise only');
  });

  it('says Carrying with the carried clauses first, then the lens', () => {
    mount({ carryClauses: ['4★+', 'within 1h 30'], lensClauses: ['showing 4 spots'] });
    expect(screen.getByTestId('map-lens-note').querySelector('span').textContent)
      .toBe('Carrying 4★+ · within 1h 30 · showing 4 spots');
  });

  it('shows the note for carried clauses alone', () => {
    mount({ carryClauses: ['4★+'] });
    expect(screen.getByTestId('map-lens-note').querySelector('span').textContent).toBe('Carrying 4★+');
  });

  it('calls onClear from the Clear button', () => {
    const { onClear } = mount({ lensClauses: ['showing 4 spots'] });
    const button = screen.getByTestId('map-lens-note-clear');
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveTextContent('Clear');
    fireEvent.click(button);
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
