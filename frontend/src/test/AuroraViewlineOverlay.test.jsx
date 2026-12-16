import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import AuroraViewlineOverlay from '../components/AuroraViewlineOverlay';

vi.mock('react-leaflet', () => ({
  Polygon: ({ pathOptions }) => (
    <div data-testid="viewline-polygon" data-fill-color={pathOptions?.fillColor} data-fill-opacity={pathOptions?.fillOpacity} data-interactive={String(pathOptions?.interactive)} />
  ),
  Polyline: ({ pathOptions, children, 'data-testid': tid }) => (
    <div data-testid={tid === 'aurora-viewline-casing' ? 'viewline-casing' : 'viewline-polyline'} data-weight={pathOptions?.weight} data-color={pathOptions?.color} data-opacity={pathOptions?.opacity} data-dash-array={pathOptions?.dashArray} data-interactive={String(pathOptions?.interactive)}>
      {children}
    </div>
  ),
  Tooltip: ({ children }) => <div data-testid="viewline-tooltip">{children}</div>,
}));

const activeViewline = {
  points: [
    { longitude: -5, latitude: 54 },
    { longitude: -3, latitude: 55 },
    { longitude: 0, latitude: 54 },
    { longitude: 2, latitude: 56 },
  ],
  summary: 'Visible as far south as northern England',
  southernmostLatitude: 54,
  forecastTime: '2026-04-01T22:00:00Z',
  active: true,
  isForecast: false,
  kp: null,
  asOf: '2026-04-01T21:55:00Z',
};

const forecastViewline = {
  points: [
    { longitude: -12, latitude: 54 },
    { longitude: 4, latitude: 54 },
  ],
  summary: 'Visible as far south as northern England',
  southernmostLatitude: 54,
  forecastTime: '2026-04-01T22:00:00Z',
  active: true,
  isForecast: true,
  kp: 6.67,
  asOf: '2026-07-01T18:40:00Z',
};

describe('AuroraViewlineOverlay', () => {
  it('renders_polygon_when_active', () => {
    render(<AuroraViewlineOverlay viewline={activeViewline} />);
    expect(screen.getByTestId('viewline-polygon')).toBeInTheDocument();
  });

  it('hidden_when_inactive', () => {
    const inactive = { ...activeViewline, active: false };
    const { container } = render(<AuroraViewlineOverlay viewline={inactive} />);
    expect(container.innerHTML).toBe('');
  });

  it('hidden_when_null', () => {
    const { container } = render(<AuroraViewlineOverlay viewline={null} />);
    expect(container.innerHTML).toBe('');
  });

  it('hidden_when_no_points', () => {
    const empty = { ...activeViewline, points: [] };
    const { container } = render(<AuroraViewlineOverlay viewline={empty} />);
    expect(container.innerHTML).toBe('');
  });

  it('non_interactive', () => {
    render(<AuroraViewlineOverlay viewline={activeViewline} />);
    expect(screen.getByTestId('viewline-polygon')).toHaveAttribute('data-interactive', 'false');
    expect(screen.getByTestId('viewline-polyline')).toHaveAttribute('data-interactive', 'false');
  });

  // ---------------------------------------------------------------------------
  // Live viewline (isForecast: false)
  // ---------------------------------------------------------------------------

  it('live line is solid pale cream, not green, at .85', () => {
    render(<AuroraViewlineOverlay viewline={activeViewline} />);
    expect(screen.getByTestId('viewline-polygon')).toHaveAttribute('data-fill-color', '#EDF2F7');
    expect(screen.getByTestId('viewline-polyline')).toHaveAttribute('data-color', '#EDF2F7');
    expect(screen.getByTestId('viewline-polyline')).toHaveAttribute('data-opacity', '0.85');
  });

  it('live line has no dash array (solid)', () => {
    render(<AuroraViewlineOverlay viewline={activeViewline} />);
    const polyline = screen.getByTestId('viewline-polyline');
    expect(polyline.getAttribute('data-dash-array')).toBeNull();
  });

  it('live line fill opacity is 0.08', () => {
    render(<AuroraViewlineOverlay viewline={activeViewline} />);
    expect(screen.getByTestId('viewline-polygon')).toHaveAttribute('data-fill-opacity', '0.08');
  });

  it('live label is "Live" and the UK clock time of the OVATION run — April is BST', () => {
    render(<AuroraViewlineOverlay viewline={activeViewline} />);
    expect(screen.getByTestId('viewline-tooltip')).toHaveTextContent(/^Live · 22:55$/);
  });

  it('live label has no Kp, even if one is present', () => {
    render(<AuroraViewlineOverlay viewline={{ ...activeViewline, kp: 5 }} />);
    expect(screen.getByTestId('viewline-tooltip')).toHaveTextContent(/^Live · 22:55$/);
  });

  it('live label is just "Live" when the response carries no asOf', () => {
    render(<AuroraViewlineOverlay viewline={{ ...activeViewline, asOf: null }} />);
    expect(screen.getByTestId('viewline-tooltip')).toHaveTextContent(/^Live$/);
  });

  // ---------------------------------------------------------------------------
  // Forecast viewline (isForecast: true)
  // ---------------------------------------------------------------------------

  it('forecast line is cream too, never amber', () => {
    render(<AuroraViewlineOverlay viewline={forecastViewline} />);
    expect(screen.getByTestId('viewline-polygon')).toHaveAttribute('data-fill-color', '#EDF2F7');
    expect(screen.getByTestId('viewline-polyline')).toHaveAttribute('data-color', '#EDF2F7');
  });

  it('forecast line is dashed (9, 6)', () => {
    render(<AuroraViewlineOverlay viewline={forecastViewline} />);
    const polyline = screen.getByTestId('viewline-polyline');
    expect(polyline).toHaveAttribute('data-dash-array', '9, 6');
  });

  it('draws a 6px solid #0E141B casing under a 2.5px core, for live and forecast alike (Fell F4c)', () => {
    [activeViewline, forecastViewline].forEach((v) => {
      const { unmount } = render(<AuroraViewlineOverlay viewline={v} />);
      const casing = screen.getByTestId('viewline-casing');
      expect(casing).toHaveAttribute('data-color', '#0E141B');
      expect(casing).toHaveAttribute('data-weight', '6');
      expect(casing).toHaveAttribute('data-opacity', '1');
      expect(casing.getAttribute('data-dash-array')).toBeNull();
      expect(casing).toHaveAttribute('data-interactive', 'false');
      expect(screen.getByTestId('viewline-polyline')).toHaveAttribute('data-weight', '2.5');
      unmount();
    });
  });

  it('forecast fill opacity is 0.04', () => {
    render(<AuroraViewlineOverlay viewline={forecastViewline} />);
    expect(screen.getByTestId('viewline-polygon')).toHaveAttribute('data-fill-opacity', '0.04');
  });

  it('forecast line is full opacity', () => {
    render(<AuroraViewlineOverlay viewline={forecastViewline} />);
    expect(screen.getByTestId('viewline-polyline')).toHaveAttribute('data-opacity', '1');
  });

  it('forecast label is "Forecast · Kp 6.7 · 19:40" — Kp to one decimal, UK time (July is BST)', () => {
    render(<AuroraViewlineOverlay viewline={forecastViewline} />);
    expect(screen.getByTestId('viewline-tooltip')).toHaveTextContent(/^Forecast · Kp 6\.7 · 19:40$/);
  });

  it('forecast label leaves out the Kp and the time when the response carries neither', () => {
    render(<AuroraViewlineOverlay viewline={{ ...forecastViewline, kp: null, asOf: null }} />);
    expect(screen.getByTestId('viewline-tooltip')).toHaveTextContent(/^Forecast$/);
  });

  // ---------------------------------------------------------------------------
  // Backwards compatibility (no isForecast field = live)
  // ---------------------------------------------------------------------------

  it('treats missing isForecast as live (cream, solid)', () => {
    const legacyViewline = { ...activeViewline };
    delete legacyViewline.isForecast;
    render(<AuroraViewlineOverlay viewline={legacyViewline} />);
    expect(screen.getByTestId('viewline-polyline')).toHaveAttribute('data-color', '#EDF2F7');
    expect(screen.getByTestId('viewline-polyline').getAttribute('data-dash-array')).toBeNull();
  });
});
