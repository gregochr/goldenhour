/** The phone's door lens line (`components/map/MapLensLine.jsx`): the words, and the one Clear. */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import MapLensLine from '../components/map/MapLensLine.jsx';

describe('MapLensLine', () => {
  it('states the narrowing and hands the press to onClear', () => {
    const onClear = vi.fn();
    render(<MapLensLine text="Showing 4 spots" onClear={onClear} />);
    expect(screen.getByTestId('map-lens-note')).toHaveTextContent('Showing 4 spots');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
