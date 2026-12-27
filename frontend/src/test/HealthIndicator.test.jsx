import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import HealthIndicator from '../components/HealthIndicator.jsx';

describe('HealthIndicator', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders nothing when status is null', () => {
    const { container } = render(<HealthIndicator status={null} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders UP text when status is UP', () => {
    render(<HealthIndicator status="UP" degraded={[]} checkedAt={new Date('2026-03-01T12:30:45')} />);
    expect(screen.getByText('UP')).toBeInTheDocument();
  });

  it('renders DOWN text when status is DOWN', () => {
    render(<HealthIndicator status="DOWN" degraded={[]} checkedAt={new Date('2026-03-01T12:30:45')} />);
    expect(screen.getByText('DOWN')).toBeInTheDocument();
  });

  it('renders DEGRADED text when status is DEGRADED', () => {
    render(<HealthIndicator status="DEGRADED" degraded={['mail']} checkedAt={new Date('2026-03-01T12:30:45')} />);
    expect(screen.getByText('DEGRADED')).toBeInTheDocument();
  });

  it('expands panel on click showing overall status', () => {
    render(<HealthIndicator status="UP" degraded={[]} checkedAt={new Date('2026-03-01T12:30:45')} />);
    fireEvent.click(screen.getByTestId('health-indicator'));
    const panel = screen.getByTestId('health-panel');
    expect(panel).toBeInTheDocument();
    expect(panel.textContent).toContain('UP');
  });

  it('shows database row in panel when provided', () => {
    render(
      <HealthIndicator
        status="UP" degraded={[]} checkedAt={new Date('2026-03-01T12:30:45')}
        database={{ status: 'UP' }}
      />,
    );
    fireEvent.click(screen.getByTestId('health-indicator'));
    const row = screen.getByTestId('health-database-row');
    expect(row.textContent).toContain('Database');
    expect(row.textContent).toContain('UP');
  });

  it('shows service rows with latency in panel', () => {
    render(
      <HealthIndicator
        status="UP" degraded={[]} checkedAt={new Date('2026-03-01T12:30:45')}
        services={{
          openMeteo: { status: 'UP', detail: null, latencyMs: 42 },
          tideCheck: { status: 'UP', detail: null, latencyMs: 118 },
          claudeApi: { status: 'UP', detail: null, latencyMs: 89 },
        }}
      />,
    );
    fireEvent.click(screen.getByTestId('health-indicator'));
    expect(screen.getByTestId('health-service-openMeteo').textContent).toContain('Open-Meteo');
    expect(screen.getByTestId('health-service-openMeteo').textContent).toContain('42ms');
    expect(screen.getByTestId('health-service-tideCheck').textContent).toContain('WorldTides');
    expect(screen.getByTestId('health-service-tideCheck').textContent).toContain('118ms');
    expect(screen.getByTestId('health-service-claudeApi').textContent).toContain('Claude API');
    expect(screen.getByTestId('health-service-claudeApi').textContent).toContain('89ms');
  });

  it('shows build info in panel when provided', () => {
    render(
      <HealthIndicator
        status="UP" degraded={[]} checkedAt={new Date('2026-03-01T12:30:45')}
        build={{ commitId: 'abc123', branch: 'main', commitTime: '2026-03-30T10:00:00Z', dirty: false }}
      />,
    );
    fireEvent.click(screen.getByTestId('health-indicator'));
    const buildSection = screen.getByTestId('health-build');
    expect(buildSection.textContent).toContain('abc123');
    expect(buildSection.textContent).toContain('main');
  });

  it('shows session info with login duration', () => {
    // Mock Date.now to return a fixed time 2h 15m after login
    const loginTime = '2026-03-30T10:00:00Z';
    const nowMs = new Date('2026-03-30T12:15:00Z').getTime();
    vi.spyOn(Date, 'now').mockReturnValue(nowMs);

    render(
      <HealthIndicator
        status="UP" degraded={[]} checkedAt={new Date('2026-03-30T12:15:00Z')}
        session={{ username: 'admin', role: 'ADMIN', loginTime }}
      />,
    );
    fireEvent.click(screen.getByTestId('health-indicator'));
    const sessionSection = screen.getByTestId('health-session');
    expect(sessionSection.textContent).toContain('admin');
    expect(sessionSection.textContent).toContain('ADMIN');
    expect(sessionSection.textContent).toContain('2h 15m ago');
  });

  it('shows backend started time when startedAt is provided', () => {
    render(
      <HealthIndicator
        status="UP" degraded={[]} checkedAt={new Date('2026-04-09T14:32:00')}
        startedAt="2026-04-09T14:32:00Z"
      />,
    );
    fireEvent.click(screen.getByTestId('health-indicator'));
    const startedAt = screen.getByTestId('health-started-at');
    expect(startedAt.textContent).toContain('Backend started');
    expect(startedAt.textContent).toMatch(/09.*Apr/);
  });

  it('does not show backend started row when startedAt is null', () => {
    render(
      <HealthIndicator status="UP" degraded={[]} checkedAt={new Date('2026-04-09T14:32:00')} />,
    );
    fireEvent.click(screen.getByTestId('health-indicator'));
    expect(screen.queryByTestId('health-started-at')).not.toBeInTheDocument();
  });

  it('shows last checked time in panel', () => {
    render(<HealthIndicator status="UP" degraded={[]} checkedAt={new Date('2026-03-30T14:32:05')} />);
    fireEvent.click(screen.getByTestId('health-indicator'));
    const checkedAt = screen.getByTestId('health-checked-at');
    expect(checkedAt.textContent).toContain('Last checked');
  });

  it('closes panel on click outside', () => {
    render(
      <div>
        <HealthIndicator status="UP" degraded={[]} checkedAt={new Date('2026-03-01T12:30:45')} />
        <div data-testid="outside">Outside</div>
      </div>,
    );
    fireEvent.click(screen.getByTestId('health-indicator'));
    expect(screen.getByTestId('health-panel')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByTestId('outside'));
    expect(screen.queryByTestId('health-panel')).not.toBeInTheDocument();
  });

  it('toggles panel off when pill is clicked again', () => {
    render(<HealthIndicator status="UP" degraded={[]} checkedAt={new Date('2026-03-01T12:30:45')} />);
    fireEvent.click(screen.getByTestId('health-indicator'));
    expect(screen.getByTestId('health-panel')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('health-indicator'));
    expect(screen.queryByTestId('health-panel')).not.toBeInTheDocument();
  });

  // Before this, the only way to close an open panel with a keyboard was re-pressing the toggle
  // button itself — no Escape route, unlike every dialog in the app.
  it('closes on Escape', () => {
    render(<HealthIndicator status="UP" degraded={[]} checkedAt={new Date('2026-03-01T12:30:45')} />);
    fireEvent.click(screen.getByTestId('health-indicator'));
    expect(screen.getByTestId('health-panel')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('health-panel')).not.toBeInTheDocument();
  });

  it('names the panel it expands via aria-controls', () => {
    render(<HealthIndicator status="UP" degraded={[]} checkedAt={new Date('2026-03-01T12:30:45')} />);
    const pill = screen.getByTestId('health-indicator');
    expect(pill).toHaveAttribute('aria-controls', 'health-panel');
    fireEvent.click(pill);
    expect(screen.getByTestId('health-panel')).toHaveAttribute('id', 'health-panel');
  });

  it('shows degraded component names in panel header', () => {
    render(
      <HealthIndicator status="DEGRADED" degraded={['openMeteo']} checkedAt={new Date('2026-03-01T12:30:45')} />,
    );
    fireEvent.click(screen.getByTestId('health-indicator'));
    const panel = screen.getByTestId('health-panel');
    expect(panel.textContent).toContain('openMeteo');
  });

  it('shows appVersion in pill when set to a real version string', () => {
    render(<HealthIndicator status="UP" degraded={[]} appVersion="v1.2.3" />);
    expect(screen.getByTestId('health-indicator').textContent).toContain('v1.2.3');
  });

  it('does not show appVersion in pill when value is dev', () => {
    render(<HealthIndicator status="UP" degraded={[]} appVersion="dev" />);
    expect(screen.getByTestId('health-indicator').textContent).not.toContain('dev');
  });

  it('does not show appVersion in pill when prop is absent', () => {
    render(<HealthIndicator status="UP" degraded={[]} />);
    expect(screen.getByTestId('health-indicator').textContent).toBe('UP');
  });

  it('shows DOWN status for a failed service', () => {
    render(
      <HealthIndicator
        status="DEGRADED" degraded={['openMeteo']} checkedAt={new Date('2026-03-01T12:30:45')}
        services={{
          openMeteo: { status: 'DOWN', detail: null, latencyMs: 5001 },
          claudeApi: { status: 'UP', detail: null, latencyMs: 89 },
        }}
      />,
    );
    fireEvent.click(screen.getByTestId('health-indicator'));
    expect(screen.getByTestId('health-service-openMeteo').textContent).toContain('DOWN');
    expect(screen.getByTestId('health-service-claudeApi').textContent).toContain('UP');
  });
});

/**
 * The window-first masthead's palette — Kodachrome tones rather than Tailwind's own green/amber/red.
 * This used to be an opt-in `variant` prop; the v1 header it used to also serve is gone, so the
 * component now wears this palette unconditionally and there is nothing left to opt into.
 *
 * <p>Colours are asserted as the literal token or rgba the component sets, not as a computed value:
 * jsdom resolves no custom properties, so {@code var(--color-ok)} is exactly what a style
 * read returns. That is enough to catch the failure this palette exists to prevent — a Tailwind
 * green creeping back onto a Kodachrome masthead — and the contrast ratios behind the choice are
 * recorded where the values are, since jsdom cannot compute one.
 */
describe('HealthIndicator — status palette', () => {
  it('wears the palette green for UP, and none of the old header classes', () => {
    render(<HealthIndicator status="UP" degraded={[]} appVersion="v2.18.4" />);
    const pill = screen.getByTestId('health-indicator');

    expect(pill.style.color).toBe('var(--color-ok)');
    expect(pill.style.backgroundColor).toBe('color-mix(in srgb, var(--color-ok) 14%, transparent)');
    expect(pill.style.borderColor).toBe('color-mix(in srgb, var(--color-ok) 50%, transparent)');
    // The old Tailwind tones must be gone rather than merely overridden — an inline style hides a
    // class without removing it, and the next refactor that drops the inline style would restore it.
    expect(pill).not.toHaveClass('bg-green-900/30');
    expect(pill).not.toHaveClass('text-green-400');
  });

  it('wears the palette amber for DEGRADED', () => {
    render(<HealthIndicator status="DEGRADED" degraded={['mail']} />);
    const pill = screen.getByTestId('health-indicator');
    expect(pill.style.color).toBe('var(--color-caution)');
    expect(pill.style.backgroundColor).toBe('color-mix(in srgb, var(--color-caution) 14%, transparent)');
    expect(pill).not.toHaveClass('bg-amber-900/30');
  });

  it('wears the palette red for DOWN', () => {
    render(<HealthIndicator status="DOWN" degraded={[]} />);
    const pill = screen.getByTestId('health-indicator');
    expect(pill.style.color).toBe('var(--color-danger)');
    expect(pill.style.backgroundColor).toBe('color-mix(in srgb, var(--color-danger) 12%, transparent)');
    expect(pill).not.toHaveClass('bg-red-900/30');
  });

  // The tone has to follow the resolved label rather than the raw status, or the pill reads DOWN
  // in words and green in colour.
  it('gives an unrecognised status the DOWN tone, matching the word it prints', () => {
    render(<HealthIndicator status="SOMETHING_NEW" degraded={[]} />);
    const pill = screen.getByTestId('health-indicator');
    expect(pill).toHaveTextContent('DOWN');
    expect(pill.style.color).toBe('var(--color-danger)');
  });

  // The controls standard (screen-spec.md §3 Controls, C7): the pill's type and corner come from the scale by
  // name (`text-meta` 11px, `rounded-ctl` 9px) and its padding from classes, so no size is set inline. Only the
  // status tone (a dynamic colour) stays in the style attribute.
  it('takes its type, radius and padding from the scale, with only the tone inline', () => {
    render(<HealthIndicator status="UP" degraded={[]} />);
    const pill = screen.getByTestId('health-indicator');
    expect(pill).toHaveClass('tabular-nums', 'text-meta', 'rounded-ctl', 'px-2.5', 'py-[5px]');
    expect(pill).not.toHaveClass('text-sm');
    expect(pill.style.fontSize).toBe('');
    expect(pill.style.borderRadius).toBe('');
    expect(pill.style.padding).toBe('');
    expect(pill.style.color).not.toBe('');
  });

  it('keeps the disclosure contract', () => {
    render(<HealthIndicator status="UP" degraded={[]} />);
    const pill = screen.getByRole('button', { name: 'System status: UP' });
    expect(pill).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(pill);
    expect(pill).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('health-panel')).toBeInTheDocument();
  });

  it('opens a panel on the window-first surface, not the frame background', () => {
    render(<HealthIndicator status="UP" degraded={[]} checkedAt={new Date('2026-03-01T12:30:45')} />);
    fireEvent.click(screen.getByTestId('health-indicator'));
    const panel = screen.getByTestId('health-panel');
    expect(panel).toHaveClass('bg-chip');
    expect(panel).toHaveClass('tabular-nums');
    expect(panel).not.toHaveClass('bg-surface');
  });

  // Muted measures 3.55:1 at this size and fails AA — a correction this project has now made six
  // times. The panel is 11px, so it must not also go quieter.
  it('inks the panel with secondary rather than the muted grey that fails AA', () => {
    render(
      <HealthIndicator
        status="UP" degraded={[]} checkedAt={new Date('2026-03-01T12:30:45')}
        startedAt="2026-03-01T06:00:00"
      />,
    );
    fireEvent.click(screen.getByTestId('health-indicator'));
    expect(screen.getByTestId('health-started-at')).toHaveClass('text-ink-2');
    expect(screen.getByTestId('health-started-at')).not.toHaveClass('text-ink-3');
  });

  it('inks each service badge from the palette, per service and not per pill', () => {
    render(
      <HealthIndicator
        status="DEGRADED" degraded={['openMeteo']} checkedAt={new Date('2026-03-01T12:30:45')}
        services={{
          openMeteo: { status: 'DOWN', detail: null, latencyMs: 5001 },
          claudeApi: { status: 'UP', detail: null, latencyMs: 89 },
        }}
      />,
    );
    fireEvent.click(screen.getByTestId('health-indicator'));

    const down = screen.getByText('DOWN');
    const up = screen.getByText('UP');
    expect(down.style.color).toBe('var(--color-danger)');
    expect(up.style.color).toBe('var(--color-ok)');
    // The pill above them reads DEGRADED; a badge that inherited the pill's tone would make every
    // row on a degraded backend look amber.
    expect(down.style.color).not.toBe('var(--color-caution)');
  });

  /**
   * The panel's left edge, which is the one thing about this pill that the masthead broke.
   *
   * <p>The panel is right-anchored to the PILL, so how far off the left it hangs depends on what
   * sits to the pill's right. In the masthead the cog and Sign out follow the pill, so at 390px
   * the panel opened at left −45 with every label clipped. Measured on the running app before the
   * clamp: the left column read "nd started", "ase", "Tides".
   *
   * <p>The clamp is asserted at a wide-desktop width too, because it cannot fire where the anchor
   * was already correct — that case is asserted below rather than assumed.
   */
  describe('panel placement on a narrow viewport', () => {
    const PANEL_WIDTH = 288;
    const MARGIN = 8;
    const REAL_INNER_WIDTH = window.innerWidth;

    // `vi.restoreAllMocks` puts the rect spy back but knows nothing about a plain assignment, and a
    // 240px `innerWidth` leaking into the next file is the kind of cross-test dependency this
    // suite's standards call out by name.
    afterEach(() => { window.innerWidth = REAL_INNER_WIDTH; });

    /**
     * jsdom gives every element a zero rect, so the pill's own position has to be stubbed. The
     * panel is measured through the style the component sets, since jsdom lays nothing out.
     */
    const openAt = ({ innerWidth, pillRight }) => {
      window.innerWidth = innerWidth;
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
        bottom: 84, right: pillRight, top: 56, left: pillRight - 48, width: 48, height: 28,
      });
      render(<HealthIndicator status="UP" degraded={[]} />);
      fireEvent.click(screen.getByTestId('health-indicator'));
      const right = parseFloat(screen.getByTestId('health-panel').style.right);
      return { right, left: innerWidth - right - PANEL_WIDTH };
    };

    it('keeps the panel on screen when two controls sit to the right of the pill', () => {
      // The real measurement: a 390px phone, the pill ending at 243 with the cog and Sign out
      // beyond it. Anchoring alone gives right: 147, i.e. left: -45.
      const { left } = openAt({ innerWidth: 390, pillRight: 243 });
      expect(left).toBeGreaterThanOrEqual(MARGIN);
    });

    // The pill IS the rightmost element on a wide desktop viewport: the clamp must be inert, or
    // the panel would drift left of the control it belongs to.
    it('leaves a pill at the right edge anchored exactly where it was', () => {
      const { right } = openAt({ innerWidth: 1280, pillRight: 1264 });
      expect(right).toBe(16);
    });

    // Exactly wide enough for panel plus both margins — the clamp's boundary, where it must produce
    // the margin itself rather than a negative inset that pushes the panel off the other side.
    it('pins to the margin at the width where the panel only just fits', () => {
      const { right, left } = openAt({ innerWidth: PANEL_WIDTH + MARGIN * 2, pillRight: 200 });
      expect(right).toBe(MARGIN);
      expect(left).toBe(MARGIN);
    });

    // Narrower than the panel itself. Nothing can keep both edges on screen, but the inset must
    // never go negative — that would push the panel off the RIGHT as well, losing the status word.
    it('never computes a negative inset on a viewport narrower than the panel', () => {
      const { right } = openAt({ innerWidth: 240, pillRight: 200 });
      expect(right).toBe(MARGIN);
    });
  });

  it('falls back to secondary ink for a service status it has no colour for', () => {
    render(
      <HealthIndicator
        status="UP" degraded={[]} checkedAt={new Date('2026-03-01T12:30:45')}
        services={{ openMeteo: { status: 'PENDING', detail: null, latencyMs: null } }}
      />,
    );
    fireEvent.click(screen.getByTestId('health-indicator'));
    expect(screen.getByText('PENDING').style.color).toBe('var(--color-ink-2)');
  });
});

describe('HealthIndicator, the pill a narrow masthead row shrinks to its dot', () => {
  it.each([
    ['UP', 'UP'],
    ['DOWN', 'DOWN'],
    ['DEGRADED', 'DEGRADED'],
  ])('carries the %s status as data, its words marked for hiding, its name unchanged', (status, label) => {
    render(<HealthIndicator status={status} degraded={[]} checkedAt={new Date('2026-03-01T12:30:45')} appVersion="v2.45.10" />);
    const pill = screen.getByTestId('health-indicator');
    expect(pill).toHaveClass('wf-mast-pill');
    expect(pill).toHaveAttribute('data-status', label);
    expect(pill).toHaveAttribute('title', `${label} v2.45.10`);
    expect(pill).toHaveAccessibleName(`System status: ${label}`);
    expect(screen.getByText(label)).toHaveClass('wf-mast-pill-word');
    expect(pill.querySelector('.wf-mast-pill-disc')).not.toBeNull();
    expect(screen.getByText('v2.45.10')).toHaveClass('wf-mast-pill-word');
  });

  it('titles the pill with the status alone on a build with no release version', () => {
    render(<HealthIndicator status="UP" degraded={[]} checkedAt={new Date('2026-03-01T12:30:45')} appVersion="dev" />);
    expect(screen.getByTestId('health-indicator')).toHaveAttribute('title', 'UP');
  });
});
