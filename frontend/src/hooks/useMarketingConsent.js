import {
  useEffect, useId, useRef, useState,
} from 'react';
import { updateMarketingEmailOptIn } from '../api/authApi';
import { isFocusOrphaned } from '../utils/settingsLanding.js';

/**
 * The Settings dialog's marketing-email consent (UK GDPR Art 7(3): withdrawing must be as easy as
 * giving): the checkbox's state and its save. Seeded ONLY by the caller from the server's settings
 * payload, never from `AuthContext`, whose copy defaults to true when unknown. A missing field is
 * "not consented".
 *
 * <p>The caller's read of the settings must leave the value alone while `marketingSavingRef` is set:
 * a read that lands while a save is out must not overwrite the save's own answer.
 *
 * <p>{@link useMarketingRefocus} is its other half, called by the dialog where the effect has to run.
 *
 * @returns {object} the state, the two refs the checkbox and the read need, and the change handler
 */
export default function useMarketingConsent() {
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [marketingSaving, setMarketingSaving] = useState(false);
  const [marketingSaved, setMarketingSaved] = useState(false);
  const [marketingError, setMarketingError] = useState(false);
  const marketingBoxRef = useRef(null);
  const marketingErrorId = useId();
  // True when the checkbox held focus as a save began: a disabled control drops focus, so the
  // reader is put back once the save settles (see `useMarketingRefocus`).
  const marketingRefocusRef = useRef(false);
  const marketingSavingRef = useRef(false);

  /**
   * Saves the marketing-email consent. One save at a time: the checkbox is disabled while the request
   * is out. The state follows the SERVER's answer on success and reverts on failure.
   */
  const handleMarketingChange = async (e) => {
    if (marketingSavingRef.current) return;
    const next = e.target.checked;
    marketingRefocusRef.current = document.activeElement === marketingBoxRef.current;
    marketingSavingRef.current = true;
    // Optimistic: the box shows the pending value (disabled) while the request is out, so a failure's
    // revert below is a real change the reader sees, not a no-op.
    setMarketingOptIn(next);
    setMarketingSaving(true);
    setMarketingSaved(false);
    setMarketingError(false);
    try {
      const updated = await updateMarketingEmailOptIn(next);
      setMarketingOptIn(updated?.marketingEmailOptIn === true);
      setMarketingSaved(true);
    } catch {
      setMarketingOptIn(!next);
      setMarketingError(true);
    } finally {
      marketingSavingRef.current = false;
      setMarketingSaving(false);
    }
  };

  return {
    marketingOptIn,
    setMarketingOptIn,
    marketingSaving,
    marketingSaved,
    marketingError,
    marketingErrorId,
    marketingBoxRef,
    marketingRefocusRef,
    marketingSavingRef,
    handleMarketingChange,
  };
}

/**
 * The checkbox is enabled again: if it held focus when the save began, give it back.
 *
 * @param {boolean} marketingSaving whether a save is out
 * @param {{current: boolean}} marketingRefocusRef set when the box held focus as that save began
 * @param {{current: HTMLInputElement|null}} marketingBoxRef the checkbox
 */
export function useMarketingRefocus(marketingSaving, marketingRefocusRef, marketingBoxRef) {
  useEffect(() => {
    if (marketingSaving || !marketingRefocusRef.current) return;
    marketingRefocusRef.current = false;
    const box = marketingBoxRef.current;
    if (box && isFocusOrphaned(box.closest('[role="dialog"]'))) box.focus();
  }, [marketingSaving, marketingRefocusRef, marketingBoxRef]);
}
