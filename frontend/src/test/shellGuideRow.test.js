import { describe, it, expect, vi } from 'vitest';
import shellGuideRow from '../utils/shellGuideRow.js';
import { SCREEN_GUIDE } from '../utils/guide.js';

const row = (over = {}) => {
  const guide = { open: false, openGuide: vi.fn(), closeGuide: vi.fn(), ...over.guide };
  const menuBtnRef = { current: { name: 'menu' } };
  return {
    guide,
    menuBtnRef,
    ...shellGuideRow({
      operationsShown: false, mapOpen: false, menuBtnRef, ...over, guide,
    }),
  };
};

describe('shellGuideRow', () => {
  it.each([
    ['the screen', {}, SCREEN_GUIDE.plan],
    ['the map view', { mapOpen: true }, SCREEN_GUIDE.map],
    ['Operations', { operationsShown: true, mapOpen: true }, null],
  ])('names the page for %s', (_name, over, page) => {
    expect(row(over).guideScreenPage).toBe(page);
  });

  it('opens the page and names the menu button to come back to', () => {
    const { guide, menuBtnRef, toggleGuide } = row();

    toggleGuide();

    expect(guide.openGuide).toHaveBeenCalledWith(SCREEN_GUIDE.plan, '', { returnFocus: expect.any(Function) });
    expect(guide.openGuide.mock.calls[0][2].returnFocus()).toBe(menuBtnRef.current);
  });

  it('closes a guide that is up, and does nothing with no page', () => {
    const up = row({ guide: { open: true } });
    up.toggleGuide();
    expect(up.guide.closeGuide).toHaveBeenCalledTimes(1);
    expect(up.guide.openGuide).not.toHaveBeenCalled();

    const none = row({ operationsShown: true });
    none.toggleGuide();
    expect(none.guide.openGuide).not.toHaveBeenCalled();
  });
});
