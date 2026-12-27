/**
 * The popover's first open draw. In a file of its own: React gives this warning once for each style property, so the
 * check proves something only where it is the first popover drawn.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import InfoTip from '../components/InfoTip.jsx';

describe('InfoTip — the first draw', () => {
  it('opens without writing a NaN style', () => {
    const logged = vi.spyOn(console, 'error');
    render(<InfoTip text="Help" />);

    fireEvent.click(screen.getByTestId('infotip-trigger'));

    expect(logged.mock.calls.flat().join(' ')).not.toContain('NaN');
    logged.mockRestore();
  });
});
