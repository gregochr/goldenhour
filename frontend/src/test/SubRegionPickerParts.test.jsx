import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SubRegionPicker, { SubRegionCount } from '../components/subregions/SubRegionPicker.jsx';
import { OPTIONS } from './subRegionFixtures.js';

const north = () => screen.getByRole('button', { name: /Northumberland & Tyneside/ });
const lakes = () => screen.getByRole('button', { name: /The Lake District/ });

describe('SubRegionPicker parts: chips', () => {
  it('draws one chip per chosen id, in value order, each with a labelled remove button', () => {
    render(<SubRegionPicker options={OPTIONS} value={[20, 11]} limit={3} />);

    const chips = within(screen.getByRole('list', { name: 'Chosen sub-regions' })).getAllByRole('listitem');
    expect(chips.map((c) => c.textContent)).toEqual(['Keswick & Borrowdale×', 'Bamburgh to Howick×']);
    expect(screen.getByRole('button', { name: 'Remove Keswick & Borrowdale' })).toHaveTextContent('×');
    expect(screen.getByTestId('sub-region-picker-chip-20')).toHaveClass('pl-3', 'pr-1');
  });

  it('calls onChange without the removed id when a chip is removed', async () => {
    const onChange = vi.fn();
    render(<SubRegionPicker options={OPTIONS} value={[20, 11]} limit={3} onChange={onChange} />);

    await userEvent.click(screen.getByRole('button', { name: 'Remove Keswick & Borrowdale' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith([11]);
  });

  it('opens the removed pick\'s region and focuses its row after a chip removal', async () => {
    render(<SubRegionPicker options={OPTIONS} value={[21]} limit={3} onChange={() => {}} />);
    await userEvent.click(lakes());
    expect(lakes()).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(screen.getByRole('button', { name: 'Remove The Langdales' }));

    expect(lakes()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('checkbox', { name: /The Langdales/ })).toHaveFocus();
  });

  it('draws locked and read-only chips without a remove button and with plain padding', () => {
    const { rerender } = render(
      <SubRegionPicker options={OPTIONS} value={[20, 11]} limit={3} lockedIds={[20]} />,
    );
    expect(screen.queryByRole('button', { name: 'Remove Keswick & Borrowdale' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove Bamburgh to Howick' })).toBeVisible();
    expect(screen.getByTestId('sub-region-picker-chip-20')).toHaveClass('px-3');

    rerender(<SubRegionPicker options={OPTIONS} value={[20, 11]} limit={3} mode="read" />);
    expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
    expect(screen.getByTestId('sub-region-picker-chip-11')).toHaveClass('px-3');
  });

  it('says None chosen yet when no chip matches an option', () => {
    render(<SubRegionPicker options={OPTIONS} value={[999]} limit={3} />);

    const list = screen.getByRole('list', { name: 'Chosen sub-regions' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['None chosen yet']);
  });
});

describe('SubRegionPicker parts: region header', () => {
  it('starts open only for the region holding a chosen pick, and says how many are chosen', () => {
    render(<SubRegionPicker options={OPTIONS} value={[12, 13]} limit={3} />);

    expect(north()).toHaveAttribute('aria-expanded', 'true');
    expect(north()).toHaveTextContent('2 chosen');
    expect(lakes()).toHaveAttribute('aria-expanded', 'false');
    expect(lakes()).toHaveTextContent('2 sub-regions');
  });

  it('toggles aria-expanded and the row list on each press', async () => {
    render(<SubRegionPicker options={OPTIONS} value={[]} limit={3} />);
    expect(lakes()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('checkbox', { name: /Keswick/ })).toBeNull();

    await userEvent.click(lakes());
    expect(lakes()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('checkbox').map((c) => c.getAttribute('data-testid')))
      .toEqual(['sub-region-picker-row-20', 'sub-region-picker-row-21']);

    await userEvent.click(lakes());
    expect(lakes()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryAllByRole('checkbox')).toEqual([]);
  });

  it('points aria-controls at the list it opens', async () => {
    render(<SubRegionPicker options={OPTIONS} value={[]} limit={3} />);
    await userEvent.click(lakes());

    const panelId = lakes().getAttribute('aria-controls');
    expect(document.getElementById(panelId)).toBe(
      within(screen.getByTestId('sub-region-picker-region-2')).getByRole('list'),
    );
  });
});

describe('SubRegionPicker parts: rows', () => {
  it('draws name, meta line and a tick for a chosen row', () => {
    render(<SubRegionPicker options={OPTIONS} value={[10]} limit={3} />);

    const row = screen.getByRole('checkbox', {
      name: 'Berwick & Holy Island12 locations · Berwick Pier, Lindisfarne Castle',
    });
    expect(row).toBeChecked();
    expect(row).not.toHaveAttribute('aria-disabled');
  });

  it('marks unchosen rows aria-disabled and describes them by the limit line at the limit', () => {
    render(<SubRegionPicker options={OPTIONS} value={[10, 11, 12]} limit={3} />);

    const row = screen.getByRole('checkbox', { name: /Newcastle & Durham/ });
    expect(row).toHaveAttribute('aria-disabled', 'true');
    expect(row).toHaveAccessibleDescription('Choose up to 3 — remove one to swap.');
  });

  it('shows the locked reason under a locked row when removal is tried, and describes it', async () => {
    render(
      <SubRegionPicker options={OPTIONS} value={[10]} limit={3} lockedIds={[10]} lockedReason="Pinned by your plan" />,
    );
    const row = screen.getByRole('checkbox', { name: /Berwick & Holy Island/ });
    expect(row).toHaveAccessibleDescription('Pinned by your plan');

    await userEvent.click(row);

    expect(screen.getByRole('status')).toHaveTextContent('Pinned by your plan');
  });
});

describe('SubRegionPicker parts: row box and tick', () => {
  // The drawn box is an aria-hidden span next to the sr-only checkbox: it has no role or accessible name,
  // so the adjacent sibling is the only handle on it.
  it('draws a tick and a solid strong box for a chosen editable row', () => {
    render(<SubRegionPicker options={OPTIONS} value={[10]} limit={3} />);

    const row = screen.getByRole('checkbox', { name: /Berwick & Holy Island/ });
    expect(row.nextElementSibling).not.toBeEmptyDOMElement();
    expect(row.nextElementSibling.innerHTML).toBe(
      '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" '
      + 'stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L20 7"></path></svg>',
    );
    expect(row.nextElementSibling).toHaveClass('bg-plex-text', 'border-plex-text', 'text-plex-bg');
  });

  it('draws no tick and a dashed box for an unchosen row at the limit', () => {
    render(<SubRegionPicker options={OPTIONS} value={[10, 11, 12]} limit={3} />);

    const row = screen.getByRole('checkbox', { name: /Newcastle & Durham/ });
    expect(row.nextElementSibling).toBeEmptyDOMElement();
    expect(row.nextElementSibling).toHaveClass('border-plex-border-light', 'border-dashed');
  });

  it('draws a free unchosen box solid', async () => {
    render(<SubRegionPicker options={OPTIONS} value={[]} limit={3} />);
    await userEvent.click(north());

    const row = screen.getByRole('checkbox', { name: /Newcastle & Durham/ });
    expect(row.nextElementSibling).toHaveClass('border-plex-border-light');
    expect(row.nextElementSibling).not.toHaveClass('border-dashed');
  });
});

describe('SubRegionCount', () => {
  it('reads "n of limit chosen" by default', () => {
    render(<SubRegionCount count={2} limit={3} />);

    expect(screen.getByTestId('sub-region-picker-count')).toHaveTextContent('2 of 3 chosen');
  });

  it('reads "n chosen" when read-only', () => {
    render(<SubRegionCount count={2} limit={3} read testId="zz" />);

    expect(screen.getByTestId('zz')).toHaveTextContent('2 chosen');
  });
});

describe('SubRegionPicker: locked-reason line and nudge reset', () => {
  it('adds the sr-only locked line, and points a locked row at it, only with a reason and a locked pick', () => {
    const { rerender } = render(<SubRegionPicker options={OPTIONS} value={[10]} limit={3} />);
    expect(screen.getByRole('checkbox', { name: /Berwick/ })).toHaveAccessibleDescription('');
    expect(screen.queryByText('Pinned')).toBeNull();

    rerender(<SubRegionPicker options={OPTIONS} value={[10]} limit={3} lockedReason="Pinned" />);
    expect(screen.getByRole('checkbox', { name: /Berwick/ })).toHaveAccessibleDescription('');
    expect(screen.queryByText('Pinned')).toBeNull();

    rerender(<SubRegionPicker options={OPTIONS} value={[10]} limit={3} lockedIds={[10]} />);
    expect(screen.getByRole('checkbox', { name: /Berwick/ })).toHaveAccessibleDescription('');

    rerender(<SubRegionPicker options={OPTIONS} value={[10]} limit={3} lockedIds={[10]} lockedReason="Pinned" />);
    expect(screen.getByRole('checkbox', { name: /Berwick/ })).toHaveAccessibleDescription('Pinned');
    expect(screen.getByText('Pinned')).toHaveClass('sr-only');
  });

  it('clears a showing nudge when a chip is removed', async () => {
    render(<SubRegionPicker options={OPTIONS} value={[10, 11, 12]} limit={3} onChange={() => {}} />);
    await userEvent.click(screen.getByRole('checkbox', { name: /Newcastle & Durham/ }));
    expect(screen.getByRole('status')).toHaveTextContent('Choose up to 3 — remove one to swap.');

    await userEvent.click(screen.getByRole('button', { name: 'Remove Alnwick & the Coquet Coast' }));

    expect(screen.queryByRole('status')).toBeNull();
  });
});
