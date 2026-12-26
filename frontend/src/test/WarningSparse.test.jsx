/**
 * The warning bodies with nothing optional to draw. What breaks if these fail: a Coming up entry whose warning has
 * gone leaves an empty card behind, or a warning sent without a what-to-expect list takes the whole body down.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import WindowComingUpWarning from '../components/WindowComingUpWarning.jsx';
import { WarningDetail } from '../components/WindowWarningsBody.jsx';
import { warning } from './warningsFixture.js';

describe('warning bodies with little to draw', () => {
  it('Coming up draws nothing for an entry with no polled warning', () => {
    const { container } = render(<WindowComingUpWarning entry={{}} open onGoToPlan={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it.each([[undefined], [null], ['gales']])('a what-to-expect of %s draws the warning without the block', (value) => {
    render(<WarningDetail warning={warning({ whatToExpect: value })} />);
    expect(screen.getByTestId('window-warning')).toBeInTheDocument();
    expect(screen.queryByTestId('window-warning-expect')).toBeNull();
  });
});
