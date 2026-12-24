import { SCREEN_GUIDE } from './guide.js';

/**
 * The ☰ menu's Guide row (`shell-app-split-plan.md` F7): the guide page for the screen in force, none on Operations,
 * and what pressing the row does.
 *
 * @param {object} input
 * @param {boolean} input.operationsShown
 * @param {boolean} input.mapOpen
 * @param {{open: boolean, openGuide: function, closeGuide: function}} input.guide
 * @param {{current: ?HTMLElement}} input.menuBtnRef
 * @returns {{guideScreenPage: ?string, toggleGuide: function(): void}}
 */
export default function shellGuideRow({
  operationsShown, mapOpen, guide, menuBtnRef,
}) {
  const guideScreenPage = operationsShown ? null : (SCREEN_GUIDE[mapOpen ? 'map' : 'plan'] ?? null);
  /** Open the screen's page, or close the guide if it is already up. */
  const toggleGuide = () => {
    if (guide.open) guide.closeGuide();
    // Safari does not focus a button on click, so there may be no focused door to return to: name the menu's.
    else if (guideScreenPage) guide.openGuide(guideScreenPage, '', { returnFocus: () => menuBtnRef.current });
  };
  return { guideScreenPage, toggleGuide };
}
