import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import DispositionBreakdown from '../components/DispositionBreakdown.jsx';

vi.mock('../api/metricsApi', () => ({
  getDispositionBreakdown: vi.fn(),
}));

import { getDispositionBreakdown } from '../api/metricsApi';

const POPULATED_RESPONSE = {
  jobRunId: 348,
  totalCount: 255,
  countsByDisposition: {
    EVALUATED: 163,
    SKIPPED_HARD_CONSTRAINT: 48,
    SKIPPED_TRIAGED: 41,
    SKIPPED_CACHED: 2,
    SKIPPED_PAST_DATE: 1,
  },
  entries: [
    {
      locationId: 42, locationName: 'Durham UK',
      evaluationDate: '2026-05-26', eventType: 'SUNRISE',
      daysAhead: 1, disposition: 'EVALUATED', detail: null,
    },
    {
      locationId: 43, locationName: 'Newcastle',
      evaluationDate: '2026-05-26', eventType: 'SUNRISE',
      daysAhead: 1, disposition: 'SKIPPED_TRIAGED',
      detail: 'Solar horizon low cloud 94% — sun blocked',
    },
    {
      locationId: 44, locationName: 'Whitby',
      evaluationDate: '2026-05-26', eventType: 'SUNRISE',
      daysAhead: 1, disposition: 'SKIPPED_TRIAGED',
      detail: 'Heavy cloud',
    },
    {
      locationId: 45, locationName: 'Bamburgh',
      evaluationDate: '2026-05-26', eventType: 'SUNRISE',
      daysAhead: 1, disposition: 'SKIPPED_HARD_CONSTRAINT',
      detail: 'Tide mismatch',
    },
    {
      locationId: null, locationName: 'Cached Region Loc',
      evaluationDate: '2026-05-26', eventType: 'SUNRISE',
      daysAhead: 1, disposition: 'SKIPPED_CACHED',
      detail: 'Fresh cached evaluation within 6h (SETTLED)',
    },
    {
      locationId: null, locationName: 'Cached Region Loc 2',
      evaluationDate: '2026-05-26', eventType: 'SUNRISE',
      daysAhead: 1, disposition: 'SKIPPED_CACHED',
      detail: 'Fresh cached evaluation within 6h (SETTLED)',
    },
    {
      locationId: null, locationName: 'Past Loc',
      evaluationDate: '2026-05-23', eventType: 'SUNRISE',
      daysAhead: -2, disposition: 'SKIPPED_PAST_DATE',
      detail: 'Date in past',
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('DispositionBreakdown — visibility', () => {
  it('renders nothing while the API call is pending', () => {
    getDispositionBreakdown.mockReturnValue(new Promise(() => {}));
    const { container } = render(<DispositionBreakdown jobRunId={1} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when totalCount is zero', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: {
      jobRunId: 1, totalCount: 0, countsByDisposition: {}, entries: [],
    }});
    const { container } = render(<DispositionBreakdown jobRunId={1} />);
    await waitFor(() => {
      expect(getDispositionBreakdown).toHaveBeenCalledWith(1);
    });
    expect(container.firstChild).toBeNull();
  });

  it('renders nothing when the API call fails (silent failure)', async () => {
    getDispositionBreakdown.mockRejectedValue(new Error('500'));
    const { container } = render(<DispositionBreakdown jobRunId={1} />);
    await waitFor(() => {
      expect(getDispositionBreakdown).toHaveBeenCalledWith(1);
    });
    expect(container.firstChild).toBeNull();
  });

  it('ignores a response that arrives after the panel is gone (no report to the parent)', async () => {
    let resolve;
    getDispositionBreakdown.mockReturnValue(new Promise((r) => { resolve = r; }));
    const onLoaded = vi.fn();
    const { unmount } = render(<DispositionBreakdown jobRunId={1} onLoaded={onLoaded} />);
    unmount();
    resolve({ data: POPULATED_RESPONSE });
    await Promise.resolve();
    await Promise.resolve();
    expect(onLoaded).not.toHaveBeenCalled();
  });

  it('ignores a failure that arrives after the panel is gone', async () => {
    let reject;
    getDispositionBreakdown.mockReturnValue(new Promise((_, r) => { reject = r; }));
    const { unmount } = render(<DispositionBreakdown jobRunId={1} />);
    unmount();
    reject(new Error('late'));
    await Promise.resolve();
    await Promise.resolve();
    expect(getDispositionBreakdown).toHaveBeenCalledTimes(1);
  });

  it('renders the section when totalCount > 0', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: POPULATED_RESPONSE });
    render(<DispositionBreakdown jobRunId={348} />);
    await waitFor(() => {
      expect(screen.getByTestId('disposition-breakdown')).toBeInTheDocument();
    });
  });
});

describe('DispositionBreakdown — summary reconciliation', () => {
  it('shows the total candidate count', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: POPULATED_RESPONSE });
    render(<DispositionBreakdown jobRunId={348} />);
    await waitFor(() => {
      expect(screen.getByTestId('disposition-summary')).toHaveTextContent(
        '255 candidates'
      );
    });
  });

  it('uses singular form when totalCount is 1', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: {
      jobRunId: 1, totalCount: 1,
      countsByDisposition: { SKIPPED_PAST_DATE: 1 },
      entries: [{
        locationId: null, locationName: 'Loc',
        evaluationDate: '2026-05-23', eventType: 'SUNRISE',
        daysAhead: -2, disposition: 'SKIPPED_PAST_DATE', detail: 'Date in past',
      }],
    }});
    render(<DispositionBreakdown jobRunId={1} />);
    await waitFor(() => {
      expect(screen.getByTestId('disposition-summary')).toHaveTextContent(
        '1 candidate'
      );
    });
  });
});

describe('DispositionBreakdown — per-category rows', () => {
  it('shows each disposition category with its count', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: POPULATED_RESPONSE });
    render(<DispositionBreakdown jobRunId={348} />);
    await waitFor(() => {
      expect(screen.getByTestId('disposition-row-EVALUATED')).toHaveTextContent('163');
    });
    expect(screen.getByTestId('disposition-row-SKIPPED_HARD_CONSTRAINT'))
      .toHaveTextContent('48');
    expect(screen.getByTestId('disposition-row-SKIPPED_TRIAGED'))
      .toHaveTextContent('41');
    expect(screen.getByTestId('disposition-row-SKIPPED_CACHED'))
      .toHaveTextContent('2');
    expect(screen.getByTestId('disposition-row-SKIPPED_PAST_DATE'))
      .toHaveTextContent('1');
  });

  it('shows human-readable labels, not raw enum names, for each category', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: POPULATED_RESPONSE });
    render(<DispositionBreakdown jobRunId={348} />);
    await waitFor(() => {
      expect(screen.getByText('Evaluated')).toBeInTheDocument();
    });
    expect(screen.getByText('Hard constraint')).toBeInTheDocument();
    expect(screen.getByText('Triaged')).toBeInTheDocument();
    expect(screen.getByText('Cached')).toBeInTheDocument();
    expect(screen.getByText('Past date')).toBeInTheDocument();
  });

  it('hides categories with zero count', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: {
      jobRunId: 1, totalCount: 10,
      countsByDisposition: { EVALUATED: 10 },
      entries: Array.from({ length: 10 }, (_, i) => ({
        locationId: i, locationName: `Loc${i}`,
        evaluationDate: '2026-05-26', eventType: 'SUNRISE',
        daysAhead: 1, disposition: 'EVALUATED', detail: null,
      })),
    }});
    render(<DispositionBreakdown jobRunId={1} />);
    await waitFor(() => {
      expect(screen.getByTestId('disposition-row-EVALUATED')).toBeInTheDocument();
    });
    // Other categories with 0 count must NOT render
    expect(screen.queryByTestId('disposition-row-SKIPPED_TRIAGED')).not.toBeInTheDocument();
    expect(screen.queryByTestId('disposition-row-SKIPPED_HARD_CONSTRAINT')).not.toBeInTheDocument();
    expect(screen.queryByText('Triaged')).not.toBeInTheDocument();
  });

  it('shows SUBMISSION_FAILED with its count, human label, and detail — right after '
    + 'EVALUATED and BEFORE a SKIPPED_* row, since it means a request this cycle meant to send '
    + 'never reached Claude, closer kin to EVALUATED than to a triage skip',
  async () => {
    getDispositionBreakdown.mockResolvedValue({ data: {
      jobRunId: 249, totalCount: 512,
      countsByDisposition: { EVALUATED: 1, SUBMISSION_FAILED: 510, SKIPPED_TRIAGED: 1 },
      entries: [
        {
          locationId: 42, locationName: 'Durham UK',
          evaluationDate: '2026-09-29', eventType: 'SUNRISE',
          daysAhead: 0, disposition: 'EVALUATED', detail: null,
        },
        {
          locationId: 43, locationName: 'Newcastle',
          evaluationDate: '2026-09-29', eventType: 'SUNRISE',
          daysAhead: 0, disposition: 'SUBMISSION_FAILED',
          detail: 'near-term inland batch submission failed',
        },
        {
          locationId: 44, locationName: 'Whitby',
          evaluationDate: '2026-09-29', eventType: 'SUNRISE',
          daysAhead: 0, disposition: 'SKIPPED_TRIAGED', detail: 'Heavy cloud',
        },
      ],
    }});
    render(<DispositionBreakdown jobRunId={249} />);
    await waitFor(() => {
      expect(screen.getByTestId('disposition-row-SUBMISSION_FAILED')).toBeInTheDocument();
    });
    expect(screen.getByTestId('disposition-row-SUBMISSION_FAILED')).toHaveTextContent('510');
    expect(screen.getByText('Submission failed')).toBeInTheDocument();

    // Row order: EVALUATED, then SUBMISSION_FAILED, THEN the SKIPPED_* row — proven against a
    // fixture that actually has a SKIPPED_* row, not merely asserted in prose.
    const rows = screen.getAllByTestId(/^disposition-row-/);
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual([
      'disposition-row-EVALUATED',
      'disposition-row-SUBMISSION_FAILED',
      'disposition-row-SKIPPED_TRIAGED',
    ]);

    fireEvent.click(screen.getByRole('button', { name: /Submission failed/ }));
    const entriesPanel = screen.getByTestId('disposition-entries-SUBMISSION_FAILED');
    expect(entriesPanel).toHaveTextContent('Newcastle');
    expect(entriesPanel).toHaveTextContent('near-term inland batch submission failed');
  });
});

describe('DispositionBreakdown — drill-down expansion', () => {
  it('does not show entries by default (collapsed)', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: POPULATED_RESPONSE });
    render(<DispositionBreakdown jobRunId={348} />);
    await waitFor(() => {
      expect(screen.getByTestId('disposition-row-SKIPPED_TRIAGED')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('disposition-entries-SKIPPED_TRIAGED')).not.toBeInTheDocument();
  });

  it('expands the category on click, showing each entry with detail', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: POPULATED_RESPONSE });
    render(<DispositionBreakdown jobRunId={348} />);
    await waitFor(() => {
      expect(screen.getByTestId('disposition-row-SKIPPED_TRIAGED')).toBeInTheDocument();
    });
    // Click the TRIAGED row's expand button
    const triagedRow = screen.getByTestId('disposition-row-SKIPPED_TRIAGED');
    fireEvent.click(triagedRow.querySelector('button'));

    const entriesPanel = screen.getByTestId('disposition-entries-SKIPPED_TRIAGED');
    expect(entriesPanel).toHaveTextContent('Newcastle');
    expect(entriesPanel).toHaveTextContent('Solar horizon low cloud 94% — sun blocked');
    expect(entriesPanel).toHaveTextContent('Whitby');
    expect(entriesPanel).toHaveTextContent('Heavy cloud');
  });

  it('collapses an expanded category on second click', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: POPULATED_RESPONSE });
    render(<DispositionBreakdown jobRunId={348} />);
    await waitFor(() => {
      expect(screen.getByTestId('disposition-row-EVALUATED')).toBeInTheDocument();
    });
    const button = screen.getByTestId('disposition-row-EVALUATED').querySelector('button');
    fireEvent.click(button);
    expect(screen.getByTestId('disposition-entries-EVALUATED')).toBeInTheDocument();
    fireEvent.click(button);
    expect(screen.queryByTestId('disposition-entries-EVALUATED')).not.toBeInTheDocument();
  });

  it('only one category expanded at a time — expanding a second collapses the first', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: POPULATED_RESPONSE });
    render(<DispositionBreakdown jobRunId={348} />);
    await waitFor(() => {
      expect(screen.getByTestId('disposition-row-EVALUATED')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('disposition-row-EVALUATED').querySelector('button'));
    expect(screen.getByTestId('disposition-entries-EVALUATED')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('disposition-row-SKIPPED_TRIAGED').querySelector('button'));
    expect(screen.queryByTestId('disposition-entries-EVALUATED')).not.toBeInTheDocument();
    expect(screen.getByTestId('disposition-entries-SKIPPED_TRIAGED')).toBeInTheDocument();
  });

  it('omits the detail line when the entry has no detail (EVALUATED case)', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: POPULATED_RESPONSE });
    render(<DispositionBreakdown jobRunId={348} />);
    await waitFor(() => {
      expect(screen.getByTestId('disposition-row-EVALUATED')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('disposition-row-EVALUATED').querySelector('button'));
    const panel = screen.getByTestId('disposition-entries-EVALUATED');
    expect(panel).toHaveTextContent('Durham UK');
    expect(panel).toHaveTextContent('Tue 26 May');
    // No detail rendered because EVALUATED entries have detail=null
    expect(within(panel).queryByTestId('disposition-detail')).not.toBeInTheDocument();
    // The entry reads "{location} · {day} · {event}", the event in lower case.
    expect(panel).toHaveTextContent('Durham UK · Tue 26 May · sunrise');
  });
});

describe('DispositionBreakdown — forward compatibility', () => {
  it('renders an unknown future disposition with its raw key as a label', async () => {
    // The bar from the spec: "the enum/column accepts an unknown future value
    // (NO_REFRESH_NEEDED) without breaking read or display."
    // The frontend KNOWS about SKIPPED_NO_REFRESH_NEEDED (it's in the
    // CATEGORY_DISPLAY list as "No refresh needed"), so to test true
    // forward-compat we use a value not present in CATEGORY_DISPLAY at all.
    getDispositionBreakdown.mockResolvedValue({ data: {
      jobRunId: 500, totalCount: 1,
      countsByDisposition: { SKIPPED_FUTURE_CATEGORY_X: 1 },
      entries: [{
        locationId: 42, locationName: 'Durham UK',
        evaluationDate: '2026-05-26', eventType: 'SUNRISE',
        daysAhead: 0, disposition: 'SKIPPED_FUTURE_CATEGORY_X',
        detail: 'A future skip reason',
      }],
    }});
    render(<DispositionBreakdown jobRunId={500} />);
    await waitFor(() => {
      expect(screen.getByTestId('disposition-row-SKIPPED_FUTURE_CATEGORY_X'))
        .toBeInTheDocument();
    });
    // Unknown key falls back to displaying the raw key as the label
    expect(screen.getByText('SKIPPED_FUTURE_CATEGORY_X')).toBeInTheDocument();
  });
});


describe('DispositionBreakdown: categories the server added', () => {
  const entry = (n, disposition, over = {}) => ({
    locationId: n, locationName: `Loc${n}`, evaluationDate: '2026-05-26', eventType: 'SUNRISE',
    daysAhead: 1, disposition, detail: null, ...over,
  });

  it('words SKIPPED_TRAVEL_DAY as "Travel day" and FORCE_EVALUATED as "Force evaluated"', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: {
      jobRunId: 1, totalCount: 3,
      countsByDisposition: { EVALUATED: 1, FORCE_EVALUATED: 1, SKIPPED_TRAVEL_DAY: 1 },
      entries: [entry(1, 'EVALUATED'), entry(2, 'FORCE_EVALUATED'), entry(3, 'SKIPPED_TRAVEL_DAY')],
    } });
    render(<DispositionBreakdown jobRunId={1} />);
    expect(await screen.findByText('Travel day')).toBeInTheDocument();
    expect(screen.getByText('Force evaluated')).toBeInTheDocument();
    expect(screen.queryByText('SKIPPED_TRAVEL_DAY')).not.toBeInTheDocument();
    expect(screen.queryByText('FORCE_EVALUATED')).not.toBeInTheDocument();
  });

  it('puts FORCE_EVALUATED right after EVALUATED and Travel day after Past date', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: {
      jobRunId: 1, totalCount: 5,
      countsByDisposition: {
        SKIPPED_TRAVEL_DAY: 1, SKIPPED_PAST_DATE: 1, FORCE_EVALUATED: 1, EVALUATED: 1, SKIPPED_STABILITY: 1,
      },
      entries: [],
    } });
    render(<DispositionBreakdown jobRunId={1} />);
    await screen.findByTestId('disposition-breakdown');
    expect(screen.getAllByTestId(/^disposition-row-/).map((r) => r.getAttribute('data-testid'))).toEqual([
      'disposition-row-EVALUATED',
      'disposition-row-FORCE_EVALUATED',
      'disposition-row-SKIPPED_PAST_DATE',
      'disposition-row-SKIPPED_TRAVEL_DAY',
      'disposition-row-SKIPPED_STABILITY',
    ]);
  });
});

describe('DispositionBreakdown: the handoff layout', () => {
  const many = (n) => Array.from({ length: n }, (_, i) => ({
    locationId: i, locationName: `Loc${i}`, evaluationDate: '2026-05-26', eventType: 'SUNRISE',
    daysAhead: 1, disposition: 'SKIPPED_TRIAGED', detail: `Reason ${i}`,
  }));

  beforeEach(() => {
    getDispositionBreakdown.mockResolvedValue({ data: {
      jobRunId: 1, totalCount: 5, countsByDisposition: { SKIPPED_TRIAGED: 5 }, entries: many(5),
    } });
  });

  it('draws a stacked bar with a segment per category, decorative to assistive tech', async () => {
    render(<DispositionBreakdown jobRunId={1} />);
    const bar = await screen.findByTestId('disposition-bar');
    expect(bar).toHaveAttribute('aria-hidden', 'true');
    expect(bar.children).toHaveLength(1);
  });

  it('lists only the first three entries of an opened category, then "+{n} more"', async () => {
    render(<DispositionBreakdown jobRunId={1} />);
    await screen.findByTestId('disposition-row-SKIPPED_TRIAGED');
    fireEvent.click(screen.getByTestId('disposition-row-SKIPPED_TRIAGED').querySelector('button'));
    const panel = screen.getByTestId('disposition-entries-SKIPPED_TRIAGED');
    expect(within(panel).getByText('Loc0')).toBeInTheDocument();
    expect(within(panel).getByText('Loc2')).toBeInTheDocument();
    expect(within(panel).queryByText('Loc3')).not.toBeInTheDocument();
    expect(screen.getByTestId('disposition-more-SKIPPED_TRIAGED')).toHaveTextContent('+2 more');
  });

  it('expands the full list in place when "+{n} more" is pressed', async () => {
    render(<DispositionBreakdown jobRunId={1} />);
    await screen.findByTestId('disposition-row-SKIPPED_TRIAGED');
    fireEvent.click(screen.getByTestId('disposition-row-SKIPPED_TRIAGED').querySelector('button'));
    fireEvent.click(screen.getByTestId('disposition-more-SKIPPED_TRIAGED'));
    const panel = screen.getByTestId('disposition-entries-SKIPPED_TRIAGED');
    expect(within(panel).getByText('Loc4')).toBeInTheDocument();
    expect(screen.queryByTestId('disposition-more-SKIPPED_TRIAGED')).not.toBeInTheDocument();
  });

  it('shows no "+{n} more" for a category of three or fewer', async () => {
    getDispositionBreakdown.mockResolvedValue({ data: {
      jobRunId: 1, totalCount: 3, countsByDisposition: { SKIPPED_TRIAGED: 3 }, entries: many(3),
    } });
    render(<DispositionBreakdown jobRunId={1} />);
    await screen.findByTestId('disposition-row-SKIPPED_TRIAGED');
    fireEvent.click(screen.getByTestId('disposition-row-SKIPPED_TRIAGED').querySelector('button'));
    expect(screen.queryByTestId('disposition-more-SKIPPED_TRIAGED')).not.toBeInTheDocument();
  });

  it('reports the total to its parent once loaded, so the panel can tell whether it has anything to show', async () => {
    const onLoaded = vi.fn();
    render(<DispositionBreakdown jobRunId={1} onLoaded={onLoaded} />);
    await screen.findByTestId('disposition-breakdown');
    expect(onLoaded).toHaveBeenCalledWith(5);
  });

  it('moves focus to the first newly shown entry when "+{n} more" is pressed (the button is gone)', async () => {
    render(<DispositionBreakdown jobRunId={1} />);
    await screen.findByTestId('disposition-row-SKIPPED_TRIAGED');
    fireEvent.click(screen.getByTestId('disposition-row-SKIPPED_TRIAGED').querySelector('button'));
    fireEvent.click(screen.getByTestId('disposition-more-SKIPPED_TRIAGED'));

    const revealed = within(screen.getByTestId('disposition-entries-SKIPPED_TRIAGED')).getAllByTestId('disposition-entry')[3];
    expect(revealed).toHaveTextContent('Loc3');
    await waitFor(() => expect(revealed).toHaveFocus());
  });

  it('sizes each bar segment through a CSS variable only, not a width or flex style', async () => {
    render(<DispositionBreakdown jobRunId={1} />);
    const segment = (await screen.findByTestId('disposition-bar')).children[0];
    expect(segment.getAttribute('style')).toBe('--n: 5;');
    expect(segment.className).toContain('grow-(--n)');
    expect(segment.className).toContain('basis-0');
  });

  it('lets a long location or detail wrap rather than overflow a 390px panel', async () => {
    render(<DispositionBreakdown jobRunId={1} />);
    await screen.findByTestId('disposition-row-SKIPPED_TRIAGED');
    fireEvent.click(screen.getByTestId('disposition-row-SKIPPED_TRIAGED').querySelector('button'));
    expect(screen.getAllByTestId('disposition-entry')[0].className).toContain('break-words');
    expect(screen.getAllByTestId('disposition-entry')[0].className).toContain('min-w-0');
  });

  it('marks an open row expanded for assistive tech', async () => {
    render(<DispositionBreakdown jobRunId={1} />);
    await screen.findByTestId('disposition-row-SKIPPED_TRIAGED');
    const button = screen.getByTestId('disposition-row-SKIPPED_TRIAGED').querySelector('button');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
  });
});
