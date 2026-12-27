import { createRef } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { RefreshResult, RefreshSpinner } from '../components/settings/RefreshViews.jsx';

describe('RefreshSpinner', () => {
  it('hands out its first element and its status line, which can be focused but not tabbed to', () => {
    const viewRef = createRef();
    const statusRef = createRef();
    const { container } = render(<RefreshSpinner viewRef={viewRef} statusRef={statusRef} />);
    expect(viewRef.current).toBe(container.firstChild);
    expect(statusRef.current).toBe(screen.getByTestId('settings-refresh-status'));
    expect(statusRef.current).toHaveTextContent('Calculating drive times…');
    expect(statusRef.current).toHaveAttribute('tabindex', '-1');
    expect(statusRef.current).toHaveClass('focus-visible:outline-2', 'focus-visible:outline-focus');
    expect(screen.getByText('Please wait — this takes a few seconds')).toBeInTheDocument();
  });
});

describe('RefreshResult', () => {
  const draw = () => {
    const viewRef = createRef();
    const dismissRef = createRef();
    const onDismiss = vi.fn();
    const result = render(
      <RefreshResult
        viewRef={viewRef}
        dismissRef={dismissRef}
        resultId="count"
        locationsUpdated={7}
        onDismiss={onDismiss}
      />,
    );
    return { ...result, viewRef, dismissRef, onDismiss };
  };

  it('reports the count, and describes the way back with it', () => {
    const { viewRef, dismissRef, container } = draw();
    expect(viewRef.current).toBe(container.firstChild);
    const back = screen.getByRole('button', { name: 'Back to settings' });
    expect(dismissRef.current).toBe(back);
    expect(back).toHaveAccessibleDescription('Done — 7 locations updated');
    expect(back).toHaveClass('btn-secondary');
  });

  it('dismisses when the button is pressed', () => {
    const { onDismiss } = draw();
    fireEvent.click(screen.getByTestId('settings-refresh-dismiss'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
