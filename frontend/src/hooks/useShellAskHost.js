import { useId, useRef } from 'react';
import { useAsk } from '../context/AskContext.jsx';
import { useGuide } from '../context/GuideContext.jsx';
import useAskChoiceSuperseded from './useAskChoiceSuperseded.js';
import useAskSurface from './useAskSurface.js';

/**
 * What `WindowFirstShell` holds of Ask and the guide before anything reads them: the refs and ids of Ask's surfaces,
 * the conversation, which was pressed later (an Ask pick or a door onto the map), the width band and the guide
 * (`shell-app-split-plan.md` F6).
 *
 * @param {object} input
 * @param {?{nonce: number}} [input.mapHandoff] what the Map was last handed
 * @returns {object} the refs, the id, the conversation, the overtaken nonces, the band and the guide
 */
export default function useShellAskHost({ mapHandoff }) {
  /** The Ask bar or field that is on screen, where closing the sheet or the dock returns focus. */
  const askTriggerRef = useRef(null);
  const askUpsellId = useId();
  const askUpsellRootRef = useRef(null);
  /** The dock's question field, so `/` can focus it when the dock is already open. */
  const askDockInputRef = useRef(null);
  const ask = useAsk();
  // Which was pressed later, an Ask pick or a door onto the map. Held here because the map pane can mount later.
  const { overtakenNonce, overtakenAnswerId, overtake } = useAskChoiceSuperseded(
    mapHandoff?.nonce ?? null, ask.latestSelectionNonce, ask.latestAnswerId,
  );
  const askSurface = useAskSurface();
  /** The in-app guide (G2): its door here is the ☰ menu's Guide row. */
  const guide = useGuide();
  const { guideModal } = guide;
  return {
    askTriggerRef, askUpsellId, askUpsellRootRef, askDockInputRef, ask, overtakenNonce, overtakenAnswerId, overtake,
    askSurface, guide, guideModal,
  };
}
