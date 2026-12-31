import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { fetchSeasons } from '../api/seasons.js';

const NONE = Object.freeze([]);
const SeasonsContext = createContext({ seasons: NONE, reload: () => {} });

/**
 * The served season list for the card, the map chips and the filter. A failed read shows no seasons (or keeps the
 * ones already shown) and breaks nothing. `reload` re-reads after Operations changes a season or a place's ticks.
 */
export function SeasonsProvider({ children }) {
  const [seasons, setSeasons] = useState(NONE);
  // Only the newest answer lands, so a slow early read cannot undo a later one.
  const asked = useRef(0);
  const reload = useCallback(async () => {
    asked.current += 1;
    const mine = asked.current;
    try {
      const served = await fetchSeasons();
      if (mine === asked.current && Array.isArray(served)) setSeasons(served);
    } catch {
      // Keep what was shown.
    }
  }, []);
  useEffect(() => {
    void (async () => {
      await reload();
    })();
  }, [reload]);
  // Read again when the reader comes back: a first read that failed must not hide seasons for the whole visit.
  useEffect(() => {
    const again = () => {
      if (document.visibilityState !== 'hidden') void reload();
    };
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => {
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', again);
    };
  }, [reload]);
  const value = useMemo(() => ({ seasons, reload }), [seasons, reload]);
  return <SeasonsContext.Provider value={value}>{children}</SeasonsContext.Provider>;
}

SeasonsProvider.propTypes = { children: PropTypes.node };

/** The served seasons and a way to re-read them. */
export function useSeasons() {
  return useContext(SeasonsContext);
}
