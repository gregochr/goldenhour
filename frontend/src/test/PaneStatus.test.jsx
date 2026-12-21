import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import PaneStatus from '../components/shell/PaneStatus.jsx';

const LOADING = 'Loading the forecast…';
const SLOW = 'Still loading the forecast — taking longer than usual.';

describe('PaneStatus', () => {
  it('always renders its status wrapper, as its own root, and empty when the pane has items', () => {
    const { container } = render(<PaneStatus loading={false} empty={false} pendingSlow={false} />);
    const status = screen.getByRole('status');
    expect(status.parentElement).toBe(container);
    expect(status).toHaveAttribute('data-testid', 'window-first-pane-status');
    expect(status).toHaveClass('wf-pane-status');
    expect(status).toBeEmptyDOMElement();
  });

  it('keeps the wrapper empty while loading with items already showing', () => {
    render(<PaneStatus loading empty={false} pendingSlow />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('says the forecast is loading', () => {
    render(<PaneStatus loading empty pendingSlow={false} />);
    expect(screen.getByRole('status')).toHaveTextContent(new RegExp(`^${LOADING}$`));
    expect(screen.getByTestId('window-first-pane-pending')).toHaveTextContent(LOADING);
    expect(screen.queryByTestId('window-first-pane-empty')).toBeNull();
  });

  it('admits the load is slow once it has run long', () => {
    render(<PaneStatus loading empty pendingSlow />);
    expect(screen.getByTestId('window-first-pane-pending')).toHaveTextContent(SLOW);
  });

  it('says there is no forecast once loaded with nothing to show', () => {
    render(<PaneStatus loading={false} empty pendingSlow={false} />);
    expect(screen.getByTestId('window-first-pane-empty')).toHaveTextContent('No forecast to show.');
    expect(screen.queryByTestId('window-first-pane-pending')).toBeNull();
  });

  it('keeps the same wrapper node as the line comes and goes', () => {
    const { rerender } = render(<PaneStatus loading empty pendingSlow={false} />);
    const wrapper = screen.getByRole('status');
    rerender(<PaneStatus loading={false} empty={false} pendingSlow={false} />);
    expect(screen.getByRole('status')).toBe(wrapper);
    expect(wrapper).toBeEmptyDOMElement();
  });
});
