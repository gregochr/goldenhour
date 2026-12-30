import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatVerdictRow from '../components/heatstrip/HeatVerdictRow.jsx';

afterEach(cleanup);

describe('HeatVerdictRow', () => {
  it('prints the served verdict word and carries the verdict enum', () => {
    render(<HeatVerdictRow verdict="WORTH_IT" verdictLabel="Worth it" strength={null} blankedWords={null} />);
    const word = screen.getByTestId('wf-heat-verdict');
    expect(word).toHaveTextContent('Worth it');
    expect(word).toHaveAttribute('data-verdict', 'WORTH_IT');
    expect(word).toHaveClass('wf-hc-vd');
    expect(screen.queryByTestId('wf-heat-count')).toBeNull();
    expect(screen.queryByTestId('wf-heat-blanked')).toBeNull();
  });

  it('writes the served tier as the word\'s tone: one explicit arm per tier', () => {
    const cases = [
      ['WORTH_IT', 'verdict-5'], ['MAYBE', 'verdict-4'], ['STAND_DOWN', 'ink-3'], ['UNRATED', 'ink-2'],
      ['AWAITING', 'ink-2'], [null, 'ink-2'],
    ];
    for (const [verdict, tone] of cases) {
      const { unmount } = render(<HeatVerdictRow verdict={verdict} verdictLabel="x" strength={null} blankedWords={null} />);
      expect(screen.getByTestId('wf-heat-verdict'), String(verdict)).toHaveAttribute('data-tone', tone);
      unmount();
    }
  });

  it('prints the short UNRATED word so the row never wraps', () => {
    render(<HeatVerdictRow verdict="UNRATED" verdictLabel="Too few rated" strength={{ full: '3 of 9 worth it', short: '3/9' }} blankedWords={null} />);
    expect(screen.getByTestId('wf-heat-verdict')).toHaveTextContent(/^Too few$/);
  });

  it('marks an away card AWAY when it has no verdict', () => {
    render(<HeatVerdictRow verdict={null} verdictLabel="Not forecast" strength={null} blankedWords={null} />);
    expect(screen.getByTestId('wf-heat-verdict')).toHaveAttribute('data-verdict', 'AWAY');
  });

  it('prints the count beside the word, never inside it, in its full and short forms', () => {
    render(<HeatVerdictRow verdict="MAYBE" verdictLabel="Maybe" strength={{ full: '8 of 38 worth it', short: '8/38' }} blankedWords={null} />);
    const count = screen.getByTestId('wf-heat-count');
    expect(count).toHaveClass('wf-hc-count');
    expect(count.querySelector('.wf-hc-count-full').textContent).toBe('8 of 38 worth it');
    expect(count.querySelector('.wf-hc-count-short').textContent).toBe('8/38');
    expect(count.querySelector('[aria-hidden="true"]').textContent).toBe('·');
    expect(screen.getByTestId('wf-heat-verdict')).toHaveTextContent(/^Maybe$/);
  });

  it('prints the reason note with its served reason and spoken title', () => {
    render(
      <HeatVerdictRow
        verdict="AWAITING"
        verdictLabel="Awaiting"
        strength={null}
        blankedWords={{ visible: 'fog', spoken: 'Fog forecast' }}
        blankedReason="FOG"
      />,
    );
    const note = screen.getByTestId('wf-heat-blanked');
    expect(note).toHaveTextContent('fog');
    expect(note).toHaveAttribute('data-reason', 'FOG');
    expect(note).toHaveAttribute('title', 'Fog forecast');
    expect(note).toHaveClass('wf-hc-count', 'wf-hc-note');
  });
});
