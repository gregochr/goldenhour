import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import VerifyStep from '../components/register/VerifyStep.jsx';

const draw = (props) => render(<VerifyStep onBackToLogin={vi.fn()} loading={false} error="" {...props} />);

describe('VerifyStep', () => {
  it('says it is verifying, and nothing else, while the request is out', () => {
    draw({ loading: true, error: 'stale' });

    expect(screen.getByTestId('verify-step')).toHaveTextContent('Verifying your email…');
    expect(screen.queryByTestId('verify-error')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows the refusal and the way back', () => {
    const back = vi.fn();
    draw({ error: 'Expired.', onBackToLogin: back });

    expect(screen.getByRole('heading', { name: 'Verification failed' })).toBeInTheDocument();
    expect(screen.getByTestId('verify-error')).toHaveTextContent('Expired.');
    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('is empty once there is nothing to say', () => {
    draw({});

    expect(screen.getByTestId('verify-step')).toHaveTextContent('');
  });

  it('moves focus to the failure, which carries the reason, so it is read out', () => {
    const { rerender } = draw({ loading: true });
    rerender(<VerifyStep onBackToLogin={vi.fn()} loading={false} error="Expired." />);

    const heading = screen.getByRole('heading', { name: 'Verification failed' });
    expect(heading).toHaveFocus();
    expect(heading).toHaveAccessibleDescription('Expired.');
    expect(heading).toHaveAttribute('tabindex', '-1');
  });

  it('leaves focus where the reader put it while the page redraws', () => {
    const { rerender } = draw({ error: 'Expired.' });
    screen.getByLabelText('Email').focus();

    rerender(<VerifyStep onBackToLogin={vi.fn()} loading={false} error="Expired." />);

    expect(screen.getByLabelText('Email')).toHaveFocus();
  });
});
