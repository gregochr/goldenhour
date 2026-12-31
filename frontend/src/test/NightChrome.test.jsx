import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import NightChrome from '../components/map/NightChrome.jsx';
import { MapListContext } from '../context/MapListContext.jsx';
import { auroraBlock, darkSkyBlock, night } from './nightFixtures.js';

const mockUseAuth = vi.fn();
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => mockUseAuth() }));

const DATE = '2026-12-31';

const navFor = (n, { eventType = n.aurora ? 'AURORA' : 'ASTRO', scored = true } = {}) => ({
  mode: 'night', nightOffered: true, nightEmpty: false, status: 'ready', nights: [n], layer: eventType,
  activeRow: {
    date: n.date, label: 'Tonight', eventType, scored, night: n, nightEvent: n.nightEvent,
  },
  setMode: vi.fn(), setLayer: vi.fn(), showDarkSky: vi.fn(), retry: vi.fn(),
});

const draw = (nightNav, props = {}) => render(
  <NightChrome nightNav={nightNav} todayStr={DATE} {...props} />,
);

beforeEach(() => mockUseAuth.mockReturnValue({ role: 'PRO_USER' }));

describe('NightChrome: the night on screen', () => {
  it('offers Aurora and Dark sky on an aurora night, and switches layer', () => {
    const nightNav = navFor(night(DATE, { aurora: auroraBlock() }));
    draw(nightNav);
    expect(screen.getByRole('group', { name: 'Night layer' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aurora' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Dark sky' }));
    expect(nightNav.setLayer).toHaveBeenCalledWith('ASTRO');
  });

  it('offers no chips on a night with no aurora', () => {
    draw(navFor(night(DATE)));
    expect(screen.queryByTestId('wf-night-layer')).toBeNull();
    expect(screen.queryByTestId('night-note-unscored')).toBeNull();
  });

  it('gives a Lite reader the Pro door in the chips\' place, on an aurora night only', () => {
    mockUseAuth.mockReturnValue({ role: 'LITE_USER' });
    const { unmount } = draw(navFor(night(DATE, { nightEvent: { kind: 'AURORA', label: 'Aurora' } })));
    expect(screen.queryByTestId('wf-night-layer')).toBeNull();
    expect(screen.getByRole('button', { name: /Aurora.*tonight/i })).toBeInTheDocument();
    unmount();
    draw(navFor(night(DATE, { nightEvent: { kind: 'METEOR', label: 'Meteors' } })));
    expect(screen.queryByRole('button', { name: /Aurora/ })).toBeNull();
  });

  it('prints the served lines and says when the night is not scored yet', () => {
    const hotTopics = [{
      type: 'METEOR', date: DATE, showerName: 'Quadrantids', glance: { value: '~80 at peak' },
    }];
    draw(navFor(night(DATE, { darkSky: darkSkyBlock({ scored: false }) }), { scored: false }), { hotTopics });
    expect(screen.getByTestId('night-line')).toHaveTextContent('Quadrantids · ~80 at peak');
    expect(screen.getByTestId('night-note-unscored')).toHaveTextContent('Tonight isn’t scored yet');
  });
});

describe('NightChrome: the open List', () => {
  it('hands the shell the night\'s card, and never a solar window\'s', () => {
    const refreshCard = vi.fn();
    const nightNav = navFor(night(DATE));
    const card = { key: `night:${DATE}`, isNight: true };
    const element = (listCard) => (
      <MapListContext.Provider value={{ openList: vi.fn(), refreshCard }}>
        <NightChrome nightNav={nightNav} todayStr={DATE} listCard={listCard} />
      </MapListContext.Provider>
    );
    const { rerender } = render(element(card));
    expect(refreshCard).toHaveBeenCalledWith(card);
    refreshCard.mockClear();
    rerender(element({ key: 'solar' }));
    expect(refreshCard).not.toHaveBeenCalled();
  });
});

describe('NightChrome: an aurora layer not rated yet', () => {
  const unratedNight = (darkSky) => night(DATE, { aurora: { ...auroraBlock(), scored: false }, darkSky });

  it('says the alert has just come in, pointing to Dark sky only where that is scored', () => {
    const { unmount } = draw(navFor(unratedNight(darkSkyBlock()), { scored: false }));
    const note = screen.getByTestId('night-note-unscored');
    expect(note).toHaveTextContent('Tonight’s aurora isn’t rated yet');
    expect(note).toHaveTextContent('Dark sky has stargazing scores for this night.');
    unmount();
    draw(navFor(unratedNight(darkSkyBlock({ scored: false })), { scored: false }));
    expect(screen.getByTestId('night-note-unscored')).not.toHaveTextContent('Dark sky has');
  });

  it('asks the nights again, once, when live ratings land', () => {
    const nightNav = navFor(unratedNight(darkSkyBlock()), { scored: false });
    const element = (auroraScores) => (
      <NightChrome nightNav={{ ...nightNav }} todayStr={DATE} auroraScores={auroraScores} liveAuroraOnScreen />
    );
    const { rerender } = render(element({}));
    expect(nightNav.retry).not.toHaveBeenCalled();
    rerender(element({ Kielder: { stars: 4 } }));
    rerender(element({ Kielder: { stars: 5 } }));
    expect(nightNav.retry).toHaveBeenCalledTimes(1);
  });
});

describe('NightChrome: focus when a control goes away under it', () => {
  const pill = () => {
    const button = document.createElement('button');
    document.body.appendChild(button);
    return { current: button };
  };
  const element = (nightNav, pillRef) => <NightChrome nightNav={nightNav} todayStr={DATE} pillRef={pillRef} />;

  it.each([
    ['Show dark-sky forecast is answered', { nightEmpty: true, activeRow: null }, 'Show dark-sky forecast', { nightEmpty: false }],
    ['Try again succeeds', { status: 'failed', activeRow: null }, 'Try again', { status: 'ready' }],
  ])('goes to the window pill when %s', (_case, before, name, after) => {
    const nightNav = { ...navFor(night(DATE)), ...before };
    const pillRef = pill();
    const { rerender } = render(element(nightNav, pillRef));
    screen.getByRole('button', { name }).focus();
    rerender(element({ ...nightNav, ...after }, pillRef));
    expect(pillRef.current).toHaveFocus();
    pillRef.current.remove();
  });

  it('goes to the window pill when the chips go as an alert ends', () => {
    const pillRef = pill();
    const { rerender } = render(element(navFor(night(DATE, { aurora: auroraBlock() })), pillRef));
    screen.getByRole('button', { name: 'Aurora' }).focus();
    rerender(element(navFor(night(DATE)), pillRef));
    expect(pillRef.current).toHaveFocus();
    pillRef.current.remove();
  });
});
