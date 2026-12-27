import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import PlanSafetyNote from '../components/shell/PlanSafetyNote.jsx';

describe('PlanSafetyNote', () => {
  it('draws the window and the note after a warning sign, as its own root', () => {
    const { container } = render(<PlanSafetyNote safety={{ window: 'Tonight Sunset', note: 'Use a filter.' }} />);
    const note = screen.getByTestId('window-first-safety');
    expect(note.parentElement).toBe(container);
    expect(note.tagName).toBe('P');
    expect(note).toHaveClass('wf-plan-safety', 'tabular-nums');
    expect(note).toHaveTextContent('⚠ Tonight Sunset — Use a filter.');
  });

  it('draws the note alone when the window is empty', () => {
    render(<PlanSafetyNote safety={{ window: '', note: 'Use a filter.' }} />);
    expect(screen.getByTestId('window-first-safety')).toHaveTextContent(/^⚠ Use a filter\.$/);
  });

  it('draws the warning sign hidden from assistive tech', () => {
    render(<PlanSafetyNote safety={{ window: 'Tonight Sunset', note: 'Use a filter.' }} />);
    expect(screen.getByText('⚠', { exact: false, selector: '[aria-hidden="true"]' })).toBeInTheDocument();
  });

  it('draws nothing without a warning', () => {
    const { container } = render(<PlanSafetyNote safety={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
