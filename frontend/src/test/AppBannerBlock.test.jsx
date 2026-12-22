import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import AppBannerBlock from '../components/app/AppBannerBlock.jsx';

/**
 * The banner block (shell-app-split-plan.md, step A9). The four banners it holds are stand-ins that print the props
 * they were given, so each gate (the rewind pill's, the aurora banner's two doors, the sighting banner's role test and
 * the backend-down notice's) is read off the stand-in. The block's order and its inert root are read off the DOM.
 */

const seen = vi.hoisted(() => ({ aurora: null, nlc: null, pill: null }));

vi.mock('../components/AuroraBannerRoot.jsx', () => ({
  default: (props) => {
    seen.aurora = props;
    return <div data-testid="aurora-stub" />;
  },
}));
vi.mock('../components/NlcSightingBanner.jsx', () => ({
  default: (props) => {
    seen.nlc = props;
    return <div data-testid="nlc-stub" />;
  },
}));
vi.mock('../components/RewindPill.jsx', () => ({
  default: (props) => {
    seen.pill = props;
    return <div data-testid="rewind-pill" />;
  },
}));
vi.mock('../components/app/BackendDownBanner.jsx', () => ({
  default: () => <div data-testid="backend-down-banner" />,
}));

const REWIND = { to: '2026-10-04T04:58:00Z' };
const viewOnMap = () => 'view on map';
const openOperations = () => 'open operations';

/** The block with every gate open, so a test names only what it changes. */
const block = (overrides = {}) => (
  <AppBannerBlock
    mapViewOpen={false}
    mapOffered
    isAdmin
    role="ADMIN"
    rewind={REWIND}
    isDown
    doors={{ handleAuroraViewOnMap: viewOnMap, openOperations }}
    {...overrides}
  />
);

describe('AppBannerBlock', () => {
  beforeEach(() => {
    seen.aurora = null;
    seen.nlc = null;
    seen.pill = null;
  });

  it('is the inert block while the map view is open', () => {
    render(block({ mapViewOpen: true }));

    expect(screen.getByTestId('app-banner-block')).toHaveAttribute('inert');
  });

  it('is not inert while the map view is closed', () => {
    render(block({ mapViewOpen: false }));

    expect(screen.getByTestId('app-banner-block')).not.toHaveAttribute('inert');
  });

  it('lists the rewind pill, the banners box and the backend-down notice, in that order', () => {
    render(block());

    const order = Array.from(screen.getByTestId('app-banner-block').children)
      .map((child) => child.dataset.testid ?? child.className);

    expect(order).toEqual(['rewind-pill', 'wf-banners max-w-4xl mx-auto px-4 mt-4', 'backend-down-banner']);
  });

  it('puts the aurora banner then the sighting slot inside the banners box', () => {
    render(block());

    const banners = screen.getByTestId('app-banner-block').children[1];

    expect(banners.children[0]).toBe(screen.getByTestId('aurora-stub'));
    expect(banners.children[1].className).toBe('mt-2');
    expect(banners.children[1].firstElementChild).toBe(screen.getByTestId('nlc-stub'));
    expect(banners.children).toHaveLength(2);
  });

  it('hands the pill the rewind for an admin who is rewound', () => {
    render(block());

    expect(seen.pill).toEqual({ rewind: REWIND });
  });

  it('shows no pill to an admin who is not rewound', () => {
    render(block({ rewind: null }));

    expect(screen.queryByTestId('rewind-pill')).toBeNull();
  });

  it('shows no pill to a reader who is not an admin, whatever the rewind', () => {
    render(block({ isAdmin: false, role: 'PRO_USER' }));

    expect(screen.queryByTestId('rewind-pill')).toBeNull();
  });

  it('shows the backend-down notice only while the backend is down', () => {
    const { rerender } = render(block({ isDown: false }));
    expect(screen.queryByTestId('backend-down-banner')).toBeNull();

    rerender(block({ isDown: true }));
    expect(screen.getByTestId('backend-down-banner')).toBeInTheDocument();
  });

  it('gives the aurora banner the map door when the map is offered', () => {
    render(block({ mapOffered: true }));

    expect(seen.aurora.onViewOnMap).toBe(viewOnMap);
  });

  it('withholds the aurora banner\'s map door when the map is not offered', () => {
    render(block({ mapOffered: false }));

    expect(seen.aurora.onViewOnMap).toBeUndefined();
  });

  it('gives an admin the aurora banner\'s Operations door', () => {
    render(block({ isAdmin: true }));

    expect(seen.aurora.onOpenSimulated).toBe(openOperations);
  });

  it('withholds the aurora banner\'s Operations door from a reader who is not an admin', () => {
    render(block({ isAdmin: false, role: 'PRO_USER' }));

    expect(seen.aurora.onOpenSimulated).toBeUndefined();
  });

  it.each([
    ['PRO_USER', true],
    ['ADMIN', true],
    ['LITE_USER', false],
    [null, false],
  ])('a %s reader makes the sighting banner eligible: %s', (role, eligible) => {
    render(block({ role, isAdmin: role === 'ADMIN' }));

    expect(seen.nlc).toEqual({ eligible });
  });
});
