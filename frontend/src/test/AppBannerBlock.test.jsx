import React from 'react';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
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

/** Every gate open, so a test names only what it changes. */
const OPEN = {
  mapViewOpen: false,
  mapOffered: true,
  isAdmin: true,
  role: 'ADMIN',
  rewind: REWIND,
  isDown: true,
  doors: { handleAuroraViewOnMap: viewOnMap, openOperations },
};
const block = (overrides = {}) => <AppBannerBlock {...OPEN} {...overrides} />;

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

  it('shows the rewind pill, the backend-down notice, the aurora banner and the sighting slot, in that order', () => {
    render(block());

    const shown = screen.getAllByTestId(/^(rewind-pill|aurora-stub|nlc-stub|backend-down-banner)$/);

    expect(shown.map((el) => el.dataset.testid)).toEqual(['rewind-pill', 'backend-down-banner', 'aurora-stub', 'nlc-stub']);
    expect(screen.getByTestId('app-banner-block').children).toHaveLength(2);
  });

  it('puts the backend-down notice, the aurora banner then the sighting slot inside the banners box', () => {
    render(block());

    const banners = screen.getByTestId('app-banner-block').children[1];

    expect(banners.children[0]).toBe(screen.getByTestId('backend-down-banner'));
    expect(banners.children[1]).toBe(screen.getByTestId('aurora-stub'));
    expect(banners.children[2].className).toBe('mt-2');
    expect(banners.children[2].firstElementChild).toBe(screen.getByTestId('nlc-stub'));
    expect(banners.children).toHaveLength(3);
  });

  it('leads the banners box with the aurora banner when the backend is up', () => {
    render(block({ isDown: false }));

    const banners = screen.getByTestId('app-banner-block').children[1];

    expect(banners.children[0]).toBe(screen.getByTestId('aurora-stub'));
    expect(banners.children).toHaveLength(2);
  });

  it('caps the banners box at the shell\'s own WRAP_MAX_WIDTH plus its px-4', () => {
    const src = resolve(process.cwd(), 'src/components');
    const wrap = /const WRAP_MAX_WIDTH = '(\d+px)';/.exec(readFileSync(join(src, 'WindowFirstShell.jsx'), 'utf8'))[1];
    render(block());

    const banners = screen.getByTestId('app-banner-block').children[1];

    expect(banners).toHaveClass(`max-w-[calc(${wrap}+2rem)]`, 'px-4', 'mx-auto');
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
