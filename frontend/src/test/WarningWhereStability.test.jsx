/**
 * The "+N more regions" reveal belongs to the warning's Where section, not to the list inside it. The section returns
 * nothing for a payload with no regions, areas or places; today's server always sends a regions list, so that case is
 * the older payload the section still handles, and it is where state held by the list would be lost.
 */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import WarningWhere from '../components/WarningWhere.jsx';
import { warning } from './warningsFixture.js';

const REGIONS = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, name: `Region ${i + 1}`, placeCount: 8 - i }));
const full = () => warning({ locationIds: [1], regions: [...REGIONS], affectedAreas: [] });
const emptied = () => warning({ locationIds: [], affectedAreas: [] });

const reveal = () => fireEvent.click(screen.getByTestId('window-warning-regions-more'));

describe('WarningWhere across polls', () => {
  it('keeps "show all" across an older, empty payload that takes the block away and a full one again', () => {
    const view = render(<WarningWhere warning={full()} />);
    reveal();

    view.rerender(<WarningWhere warning={emptied()} />);
    expect(screen.queryByTestId('window-warning-where')).toBeNull();
    view.rerender(<WarningWhere warning={full()} />);

    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    expect(screen.queryByTestId('window-warning-regions-more')).toBeNull();
  });

  it('keeps the same row nodes on a later poll and leaves focus where the reader put it', () => {
    const view = render(<WarningWhere warning={full()} />);
    reveal();
    const rows = screen.getAllByRole('listitem');
    expect(rows[6]).toHaveFocus();
    rows[6].blur();

    view.rerender(<WarningWhere warning={full()} />);

    expect(screen.getAllByRole('listitem')).toStrictEqual(rows);
    expect(document.body).toHaveFocus();
  });
});
