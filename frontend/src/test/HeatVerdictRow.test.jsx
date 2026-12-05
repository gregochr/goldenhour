import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatVerdictRow from '../components/heatstrip/HeatVerdictRow.jsx';

afterEach(cleanup);

describe('HeatVerdictRow', () => {
  it('prints the served verdict word and carries the verdict enum', () => {
    render(<HeatVerdictRow verdict="WORTH_IT" verdictLabel="Worth it" regionMean={null} blankedWords={null} />);
    const word = screen.getByTestId('wf-heat-verdict');
    expect(word).toHaveTextContent('Worth it');
    expect(word).toHaveAttribute('data-verdict', 'WORTH_IT');
    expect(word).toHaveClass('wf-hc-vd');
    expect(screen.queryByTestId('wf-heat-mean')).toBeNull();
    expect(screen.queryByTestId('wf-heat-blanked')).toBeNull();
  });

  it('prints the short UNRATED word so the row never wraps', () => {
    render(<HeatVerdictRow verdict="UNRATED" verdictLabel="Too few rated" regionMean="3.6" blankedWords={null} />);
    expect(screen.getByTestId('wf-heat-verdict')).toHaveTextContent(/^Too few$/);
  });

  it('marks an away card AWAY when it has no verdict', () => {
    render(<HeatVerdictRow verdict={null} verdictLabel="Not forecast" regionMean={null} blankedWords={null} />);
    expect(screen.getByTestId('wf-heat-verdict')).toHaveAttribute('data-verdict', 'AWAY');
  });

  it('prints the region mean beside the word, never inside it', () => {
    render(<HeatVerdictRow verdict="MAYBE" verdictLabel="Maybe" regionMean="3.5" blankedWords={null} />);
    expect(screen.getByTestId('wf-heat-mean')).toHaveTextContent('3.5★');
    expect(screen.getByTestId('wf-heat-verdict')).toHaveTextContent(/^Maybe$/);
  });

  it('prints the reason note with its served reason and spoken title', () => {
    render(
      <HeatVerdictRow
        verdict="AWAITING"
        verdictLabel="Awaiting"
        regionMean={null}
        blankedWords={{ visible: 'fog', spoken: 'Fog forecast' }}
        blankedReason="FOG"
      />,
    );
    const note = screen.getByTestId('wf-heat-blanked');
    expect(note).toHaveTextContent('fog');
    expect(note).toHaveAttribute('data-reason', 'FOG');
    expect(note).toHaveAttribute('title', 'Fog forecast');
    expect(note).toHaveClass('wf-hc-mean', 'wf-hc-note');
  });
});
