import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { renderShellWithCtx } from './renderShellWithCtx.jsx';

/**
 * The hazard notice above the matrix (plan-tab.md): its exact words and when it draws. The derivation has its own
 * suite (`shellDerivations.test.js`); this pins what the shell puts on screen from it.
 */

vi.mock('../api/almanacApi.js', () => ({ getAlmanac: vi.fn(), ALMANAC_DAYS: 90 }));

const HAZARD = 'Never look at the sun without a certified filter.';

const eclipse = (safetyNote) => ({
  type: 'ECLIPSE', label: 'Partial eclipse', detail: null, facts: [], eventTime: null, rarityRank: 1, safetyNote,
});

const renderWith = (card) => renderShellWithCtx({ windowCards: [card] });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the hazard notice', () => {
  it('reads the warning sign, the window and the note, joined by a dash', async () => {
    await renderWith({ key: 'k', kicker: 'Tonight', when: 'Sunset', allBadges: [eclipse(HAZARD)] });
    const note = screen.getByTestId('window-first-safety');
    expect(note.tagName).toBe('P');
    expect(note).toHaveTextContent(`⚠ Tonight Sunset — ${HAZARD}`);
  });

  it('hides the warning sign from assistive tech, so the accessible text is the sentence alone', async () => {
    await renderWith({ key: 'k', kicker: 'Tonight', when: 'Sunset', allBadges: [eclipse(HAZARD)] });
    const sign = screen.getByTestId('window-first-safety').querySelector('[aria-hidden="true"]');
    expect(sign).toHaveTextContent('⚠');
  });

  it('states the note alone when its window has no name', async () => {
    await renderWith({ key: 'k', allBadges: [eclipse(HAZARD)] });
    expect(screen.getByTestId('window-first-safety')).toHaveTextContent(`⚠ ${HAZARD}`);
    expect(screen.getByTestId('window-first-safety')).not.toHaveTextContent('—');
  });

  it('draws nothing when no badge carries a note', async () => {
    await renderWith({ key: 'k', kicker: 'Tonight', when: 'Sunset', allBadges: [eclipse(null)] });
    expect(screen.queryByTestId('window-first-safety')).toBeNull();
  });
});
