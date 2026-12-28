import { useState, useCallback } from 'react';
import { readMapFilter, writeMapFilter, clearMapFilter } from '../utils/mapFilterStorage.js';
import { normaliseFloor } from '../utils/ratingFace.js';

const MIN_STARS_KEY = 'mapFilterMinStars';
const SHOW_STAND_DOWN_KEY = 'mapFilterShowStandDown';

/** The rating floor when the reader has chosen none (3★ and above). */
export const DEFAULT_MIN_STARS = 3;

function readInitialMinStars() {
  const saved = readMapFilter(MIN_STARS_KEY);
  const n = saved !== null ? Number.parseInt(saved, 10) : Number.NaN;
  return Number.isFinite(n) && n >= 1 && n <= 5 ? normaliseFloor(n) : DEFAULT_MIN_STARS;
}

/**
 * The map's reader filters and the two of them that persist: the place-type set, the rating floor
 * (`mapFilterMinStars`, one of the three "this and above" floors, `ratingFace.FLOORS`), the unrated
 * switch, the admin stand-down lens (`mapFilterShowStandDown`, '1' when on) and the dark-sky toggle.
 * Owns the state and the storage; the derived memos that read the values stay in `MapView`.
 *
 * @returns {object} The values, the raw setters and the named actions (each pairs a state change with
 *   its storage write or clear).
 */
export function useMapFilters() {
  const [activeTypeFilters, setActiveTypeFilters] = useState(() => new Set());
  const [minStars, setMinStars] = useState(readInitialMinStars);
  const [showUnrated, setShowUnrated] = useState(false);
  const [showStandDown, setShowStandDown] = useState(() => readMapFilter(SHOW_STAND_DOWN_KEY) === '1');
  const [darkSkyFilter, setDarkSkyFilter] = useState(false);

  /** Sets the floor and persists it. Every way in goes through {@link normaliseFloor}, so a door cannot set a 2 or a 5. */
  const setMinStarsPersisted = useCallback((n) => {
    const floor = normaliseFloor(n);
    setMinStars(floor);
    writeMapFilter(MIN_STARS_KEY, String(floor));
  }, []);

  /** Sets the floor for this session only; storage is untouched. */
  const setMinStarsInMemory = useCallback((n) => {
    setMinStars(normaliseFloor(n));
  }, []);

  /** Back to the default floor, and forgets the saved one. */
  const resetMinStars = useCallback(() => {
    setMinStars(DEFAULT_MIN_STARS);
    clearMapFilter(MIN_STARS_KEY);
  }, []);

  /** Flips the stand-down lens; the write or clear happens inside the updater, as it always has. */
  const toggleShowStandDown = useCallback(() => {
    setShowStandDown((v) => {
      const next = !v;
      if (next) writeMapFilter(SHOW_STAND_DOWN_KEY, '1');
      else clearMapFilter(SHOW_STAND_DOWN_KEY);
      return next;
    });
  }, []);

  /** Turns the stand-down lens off and forgets the saved choice. */
  const resetShowStandDown = useCallback(() => {
    setShowStandDown(false);
    clearMapFilter(SHOW_STAND_DOWN_KEY);
  }, []);

  /** Flips the unrated switch. */
  const toggleShowUnrated = useCallback(() => {
    setShowUnrated((v) => !v);
  }, []);

  /** Flips the dark-sky filter. */
  const toggleDarkSky = useCallback(() => {
    setDarkSkyFilter((v) => !v);
  }, []);

  return {
    activeTypeFilters,
    minStars,
    showUnrated,
    showStandDown,
    darkSkyFilter,
    setActiveTypeFilters,
    setShowUnrated,
    setDarkSkyFilter,
    setMinStarsPersisted,
    setMinStarsInMemory,
    resetMinStars,
    toggleShowStandDown,
    resetShowStandDown,
    toggleShowUnrated,
    toggleDarkSky,
  };
}
