import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import BrandLockup from '../../components/shared/BrandLockup.jsx';

describe('BrandLockup', () => {
  it('renders the wordmark as the page h1 with exactly "PhotoCast" as its accessible name', () => {
    // Pinned deliberately: src/test/e2e/forecast.spec.js finds the signed-in app by
    // getByRole('heading', { name: /PhotoCast/ }). Demoting the wordmark out of a heading, or
    // letting the kicker/tagline/spine leak into its accessible name, breaks that e2e — and the
    // e2e does not run in CI, so this is the assertion that would actually catch it.
    render(<BrandLockup />);
    expect(screen.getByRole('heading', { level: 1, name: 'PhotoCast' })).toBeInTheDocument();
  });

  it('renders the wordmark exactly once', () => {
    // A second (sr-only or aria-hidden) copy of the word would turn LoginPage.test.jsx's
    // getByText('PhotoCast') into "Found multiple elements" — getByText ignores only script/style.
    render(<BrandLockup />);
    expect(screen.getAllByText('PhotoCast')).toHaveLength(1);
  });

  it('compact keeps the wordmark a heading and drops only the prose', () => {
    // The window-first masthead is ~50px against the header variant's ~90px, and that budget is
    // the point of the redesign — but the spine is the whole visual device, so what goes is the
    // prose. The heading must survive at every size or the e2e locator above breaks.
    render(<BrandLockup variant="compact" />);

    expect(screen.getByRole('heading', { level: 1, name: 'PhotoCast' })).toBeInTheDocument();
    expect(screen.queryByTestId('brand-lockup-spine')).not.toBeInTheDocument();
    expect(screen.queryByText('For landscape photographers')).not.toBeInTheDocument();
    expect(screen.queryByText(/Golden hour, forecast/)).not.toBeInTheDocument();
  });

  it('auth keeps both the kicker and the tagline — drops nothing', () => {
    // The component's own docblock used to claim the tagline was header-only; the JSX says
    // otherwise — it is gated on `!isCompact && !isMasthead`, which `auth` satisfies. This pins the
    // real gating against a future "cleanup" that trusts the docblock again.
    render(<BrandLockup variant="auth" />);
    expect(screen.getByText('For landscape photographers')).toBeInTheDocument();
    expect(screen.getByText('Golden hour, forecast and ranked by AI')).toBeInTheDocument();
  });

  it('names the audience on the auth variant, and only there', () => {
    // A stranger on the sign-in screen has no landing-page context, so this is the one surface
    // where a kicker says who the app is for. Verbatim the landing page's own eyebrow. The
    // signed-in variants carry no kicker at all: the reader already knows ("Field guide to light"
    // left the masthead with the Fell type pass).
    const { rerender } = render(<BrandLockup variant="auth" />);
    expect(screen.getByText('For landscape photographers')).toBeInTheDocument();

    rerender(<BrandLockup />);
    expect(screen.queryByText('For landscape photographers')).not.toBeInTheDocument();
    expect(screen.queryByText('Field guide to light')).not.toBeInTheDocument();
  });

  describe('masthead', () => {
    it('carries the wordmark alone: no kicker and no tagline', () => {
      // The whole point of the variant: presence without height. The kicker went with the Fell type
      // pass and the tagline is the line that costs a full row and says least to someone signed in.
      render(<BrandLockup variant="masthead" />);

      expect(screen.getByRole('heading', { level: 1, name: 'PhotoCast' })).toBeInTheDocument();
      expect(screen.queryByText('Field guide to light')).not.toBeInTheDocument();
      expect(screen.queryByText(/Golden hour, forecast/)).not.toBeInTheDocument();
    });

    it('scales the wordmark across the three widths and never below the 21px floor', () => {
      // jsdom resolves no media query, so the class list is the only place these three sizes are
      // observable. Asserted as a set because dropping any one of them silently pins the wordmark
      // to whichever width happens to remain.
      render(<BrandLockup variant="masthead" />);
      const wordmark = screen.getByRole('heading', { level: 1 });

      // 21px is stacked under `phone:` over a 25px base, because a custom variant would otherwise beat `lg:`.
      expect(wordmark.className).toContain('phone:text-[21px]');
      expect(wordmark.className).toContain('text-[25px]');
      expect(wordmark.className).toContain('lg:text-[28px]');
      expect(wordmark.className).not.toContain('text-[20px]');

      const sizes = [...wordmark.className.matchAll(/text-\[(\d+)px\]/g)].map((m) => Number(m[1]));
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(21);
    });
  });

  it('drops the logo image — the lockup is type and texture, no bitmap', () => {
    const { container } = render(<BrandLockup />);
    expect(container.querySelector('img')).toBeNull();
  });

  it('draws no perforation spine (retired with the tick line, Fell F5c)', () => {
    render(<BrandLockup />);
    expect(screen.queryByTestId('brand-lockup-spine')).not.toBeInTheDocument();
  });

  it('carries the auth kicker in secondary ink, not in the wordmark\'s ink and not in a colour', () => {
    // Fell: the only warm colour is good light, so the kicker is quiet slate, one step under the wordmark.
    render(<BrandLockup variant="auth" />);
    expect(screen.getByText('For landscape photographers').className).toContain('text-ink-2');
  });

  it('sets the wordmark in the heading weight with the Fell track', () => {
    render(<BrandLockup />);
    const wordmark = screen.getByRole('heading', { level: 1 });
    expect(wordmark.className).toContain('font-extrabold');
    expect(wordmark.className).toContain('tracking-[-0.015em]');
    expect(wordmark.className).not.toContain('font-serif');
  });

  it('sizes the auth variant wordmark', () => {
    render(<BrandLockup variant="auth" />);
    const wordmark = screen.getByRole('heading', { level: 1 });
    expect(wordmark.className).toContain('text-[34px]');
    expect(wordmark.className).not.toContain('text-[21px]');
  });

  it('defaults to the masthead variant', () => {
    render(<BrandLockup />);
    expect(screen.getByTestId('brand-lockup')).toHaveAttribute('data-variant', 'masthead');
    expect(screen.getByRole('heading', { level: 1 }).className).toContain('text-[21px]');
  });
});
