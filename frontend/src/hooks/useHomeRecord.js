import { useState, useEffect } from 'react';
import useDriveTimeRefresh from './useDriveTimeRefresh.js';
import useHomeLocation from './useHomeLocation.js';
import useHomeWrites from './useHomeWrites.js';
import useLocalRadius, { DEFAULT_RADIUS_MILES } from './useLocalRadius.js';
import useSettingsRead from './useSettingsRead.js';

/**
 * Everything in the Settings dialog that reads or writes the one server record of a reader's home:
 * the settings, the write queue, drive times, the local radius, the home postcode, the read on
 * opening and the field the caller opened the dialog for.
 *
 * @param {object} options
 * @param {Function} options.setFocusRequest from `useFocusLanding`
 * @param {{current: boolean}} options.marketingSavingRef from `useMarketingConsent`
 * @param {Function} options.setMarketingOptIn from `useMarketingConsent`
 * @param {Function} [options.startSettingsRead] see `UserSettingsModal`
 * @param {Function} [options.onDriveTimesRefreshed] see `UserSettingsModal`
 * @param {Function} [options.onDriveTimesRecalculated] see `UserSettingsModal`
 * @param {Function} [options.onHomeSaved] see `UserSettingsModal`
 * @param {?string} options.focusField see `UserSettingsModal`
 * @returns {object} the settings and whether they are loading, the queue, and each part's own result
 */
export default function useHomeRecord({
  setFocusRequest, marketingSavingRef, setMarketingOptIn, startSettingsRead, onDriveTimesRefreshed,
  onDriveTimesRecalculated, onHomeSaved, focusField,
}) {
  const [settings, setSettings] = useState(null);
  const homeWrites = useHomeWrites(DEFAULT_RADIUS_MILES);
  // Drive times. Above the radius and the home save, which both forget which home the times are for.
  const drive = useDriveTimeRefresh({
    setFocusRequest, settings, setSettings, onDriveTimesRefreshed, onDriveTimesRecalculated,
  });
  const { setDriveTimesPostcode } = drive;
  // The local radius. It reads and writes the served settings, and its save can find the drive times gone.
  const localRadius = useLocalRadius({
    settings, setSettings, homeWrites, setDriveTimesPostcode,
  });
  const { setRadius, setRadiusError } = localRadius;
  // The home postcode. After the radius and drive times, whose state a home save writes.
  const home = useHomeLocation({
    homeWrites, setSettings, setRadiusError, setDriveTimesPostcode, setFocusRequest, onHomeSaved,
  });
  const { postcodeRef, setPostcode } = home;
  const loading = useSettingsRead({
    startSettingsRead, setSettings, marketingSavingRef, setMarketingOptIn, setPostcode, setRadius,
    homeWrites, setDriveTimesPostcode,
  });

  // Land on the field the caller opened the dialog for. The map's "centre on home" control, with
  // no postcode saved, is a signpost — it exists to say where the missing setting is — so it must
  // put the cursor there rather than leave the reader to find it among four sections.
  useEffect(() => {
    if (loading || focusField !== 'postcode') return;
    postcodeRef.current?.focus();
    postcodeRef.current?.select();
  }, [loading, focusField, postcodeRef]);

  return {
    settings, loading, homeWrites, drive, localRadius, home,
  };
}
