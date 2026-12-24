import { useState, useEffect, useCallback, useRef } from 'react';
import { getSettings } from '../api/settingsApi';
import { DEFAULT_RADIUS_MILES } from './useLocalRadius.js';

/**
 * The Settings dialog's one read on opening, which seeds everything the dialog holds of the server's
 * record. Every writer is passed one by one and must be stable: the read is made once.
 *
 * @param {object} options
 * @param {Function} [options.startSettingsRead] told as the read is asked; returns what its answer is reported through
 * @param {Function} options.setSettings the served settings
 * @param {{current: boolean}} options.marketingSavingRef a consent save is out: the read must not overwrite it
 * @param {Function} options.setMarketingOptIn the consent box
 * @param {Function} options.setPostcode the postcode field
 * @param {Function} options.setRadius the slider
 * @param {object} options.homeWrites the dialog's one write queue
 * @param {Function} options.setDriveTimesPostcode which home the drive times are for
 * @returns {boolean} whether the read is still out
 */
export default function useSettingsRead({
  startSettingsRead, setSettings, marketingSavingRef, setMarketingOptIn, setPostcode, setRadius,
  homeWrites, setDriveTimesPostcode,
}) {
  // The read on opening starts through the newest callback without the read re-running when the
  // callback's identity changes — it is made once, from a mount effect.
  const startSettingsReadRef = useRef(startSettingsRead);
  useEffect(() => { startSettingsReadRef.current = startSettingsRead; }, [startSettingsRead]);
  const [loading, setLoading] = useState(true);

  const fetchSettings = useCallback(async () => {
    // Numbered by the page as it is ASKED, so an answer that lands after a newer one — this
    // dialog closed before it answered, then reopened and saved in — is dropped there.
    const report = startSettingsReadRef.current?.();
    try {
      const data = await getSettings();
      setSettings(data);
      if (!marketingSavingRef.current) setMarketingOptIn(data.marketingEmailOptIn === true);
      if (data.homePostcode) setPostcode(data.homePostcode);
      setRadius(data.localRadiusMiles ?? DEFAULT_RADIUS_MILES);
      // The hook keeps what the SERVER holds apart from the slider's display fallback. Without that the first
      // postcode save wrote 22 into the column V136 deliberately leaves NULL, converting "never chosen" into
      // "chose 22" and overriding the server-side default for a user who never touched the slider.
      homeWrites.load(data);
      if (data.driveTimesCalculatedAt && data.homePostcode) {
        setDriveTimesPostcode(data.homePostcode);
      }
      // A fresh read of the server, and how a home or its drive times changed elsewhere reach the
      // page. Nothing in THIS opening of the dialog can be saved until it has landed — the form is
      // not drawn before — but a save from an earlier opening can be, which is why it is numbered.
      report?.(data);
    } catch {
      // Settings fetch failed — modal will show skeleton state
    } finally {
      setLoading(false);
    }
  }, [
    homeWrites, marketingSavingRef, setDriveTimesPostcode, setMarketingOptIn, setPostcode, setRadius,
    setSettings,
  ]);

  useEffect(() => {
    void (async () => {
      await fetchSettings();
    })();
  }, [fetchSettings]);

  return loading;
}
