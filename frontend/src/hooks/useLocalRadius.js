import { useState } from 'react';

/**
 * Slider fallback when the user has never chosen a radius. Display only — the value is not sent
 * unless the user actually moves the control, so the server keeps deciding what null means.
 */
export const DEFAULT_RADIUS_MILES = 22;

/**
 * The Settings dialog's local radius: the slider's value and the save of it.
 *
 * <p>Kept separate from the postcode's lookup/save cycle because the radius can be changed on its
 * own. `radius` is null until settings load, when the caller sets the saved value or the default.
 * It is NOT defaulted here: a client-side default gets written back on the next save and would
 * silently override a server-configured one for a user who never touched the slider.
 *
 * @param {object} options
 * @param {object|null} options.settings the served settings, as this render holds them
 * @param {Function} options.setSettings their writer
 * @param {object} options.homeWrites the dialog's one `useHomeWrites` queue
 * @param {Function} options.setDriveTimesPostcode forgets which home the drive times are for
 * @returns {object} the value, its save state, their writers and the commit handler
 */
export default function useLocalRadius({
  settings, setSettings, homeWrites, setDriveTimesPostcode,
}) {
  const [radius, setRadius] = useState(null);
  const [radiusSaving, setRadiusSaving] = useState(false);
  const [radiusError, setRadiusError] = useState(false);

  /**
   * Persists the radius on its own.
   *
   * Requires a saved home, because the radius is measured FROM it — the field is disabled without
   * one. Sends the stored postcode back unchanged rather than inventing a radius-only endpoint:
   * the two settings belong to the same record and the same screen — and so the two writes take
   * turns (`useHomeWrites`).
   */
  const handleRadiusCommit = async (next, save = homeWrites.saveRadius) => {
    if (!settings?.homePostcode || settings.homeLatitude == null) return;
    // Moving the slider IS choosing.
    const write = save(next);
    if (!write) return;
    setRadiusSaving(true);
    setRadiusError(false);
    try {
      const updated = await write.done;
      if (!updated) return;
      // Merge rather than replace: saveHome's response carries no resolved place name (it does
      // not geocode), so assigning it wholesale blanked the "Durham, County Durham" line the
      // user was looking at.
      setSettings((prev) => ({ ...prev, ...updated, homePlaceName: updated?.homePlaceName
        ?? prev?.homePlaceName, driveTimesCalculatedAt: updated?.driveTimesCalculatedAt ?? null }));
      // As after a home save: a radius save finds the drive times cleared when the home moved elsewhere, or when
      // an earlier save's answer was lost.
      if (!updated?.driveTimesCalculatedAt) setDriveTimesPostcode(null);
      // Trust the server's echo over the local value — it clamps to 10-50.
      if (write.isLatest() && updated?.localRadiusMiles != null) setRadius(updated.localRadiusMiles);
    } catch {
      // Surfaced, not swallowed. A silent failure left the slider showing a value that was never
      // persisted, so the setting looked applied and the panel disagreed with it.
      if (write.isLatest()) setRadiusError(true);
    } finally {
      if (write.isLatest()) setRadiusSaving(false);
    }
  };

  return {
    radius, setRadius, radiusSaving, radiusError, setRadiusError, handleRadiusCommit,
  };
}
