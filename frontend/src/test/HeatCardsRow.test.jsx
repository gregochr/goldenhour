import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatCardsRow from '../components/heatstrip/HeatCardsRow.jsx';

afterEach(cleanup);

describe('HeatCardsRow', () => {
  it('holds the sunrise rail and then the cards, in one row', () => {
    const { container } = render(
      <HeatCardsRow am>
        <i data-testid="one" />
        <i data-testid="two" />
      </HeatCardsRow>,
    );
    const row = container.firstChild;
    expect(row).toHaveClass('wf-hrow');
    expect([...row.children].map((el) => el.getAttribute('data-testid'))).toEqual(['wf-heat-rail', 'wf-heat-cards']);
    expect(screen.getByTestId('wf-heat-rail')).toHaveClass('am');
    expect([...screen.getByTestId('wf-heat-cards').children].map((el) => el.getAttribute('data-testid')))
      .toEqual(['one', 'two']);
    expect(screen.getByTestId('wf-heat-cards')).toHaveClass('wf-hcards');
  });

  it('puts the sunset rail on the sunset row', () => {
    render(<HeatCardsRow am={false} />);
    expect(screen.getByTestId('wf-heat-rail')).toHaveClass('pm');
    expect(screen.getByTestId('wf-heat-rail')).not.toHaveClass('am');
    expect(screen.getByTestId('wf-heat-cards').children).toHaveLength(0);
  });
});
