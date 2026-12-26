import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import RunCheckPanel from '../components/skyeval/RunCheckPanel.jsx';
import { overview } from './skyEvalFixtures.js';

describe('RunCheckPanel: All fixtures', () => {
  it('goes back to every fixture after "Missed last time", and the check asks for all of them', () => {
    const onSubmit = vi.fn();
    render(
      <RunCheckPanel
        overview={overview()}
        selectableModels={['SONNET_55', 'HAIKU']}
        initialModels={null}
        submitting={false}
        error={null}
        onSubmit={onSubmit}
        onClose={vi.fn()}
      />,
    );
    const all = screen.getByTestId('sky-eval-check-fixtures-all');
    const missed = screen.getByTestId('sky-eval-check-fixtures-missed');
    fireEvent.click(missed);
    expect(missed).toHaveAttribute('aria-pressed', 'true');
    // Two models x the one missed fixture x 3 runs.
    expect(screen.getByTestId('sky-eval-check-ratings')).toHaveTextContent('6 ratings');

    fireEvent.click(all);

    expect(all).toHaveAttribute('aria-pressed', 'true');
    expect(missed).toHaveAttribute('aria-pressed', 'false');
    // Two models x both fixtures x 3 runs.
    expect(screen.getByTestId('sky-eval-check-ratings')).toHaveTextContent('12 ratings');
    fireEvent.click(screen.getByTestId('sky-eval-check-run'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({ models: ['SONNET_55', 'HAIKU'], runsPerFixture: 3, fixtureNames: null });
  });
});
