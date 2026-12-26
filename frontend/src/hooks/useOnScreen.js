import { useCallback, useEffect, useRef } from 'react';

/** @returns {() => boolean} a stable function that says whether the caller is still mounted */
export default function useOnScreen() {
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => { here.current = false; };
  }, []);
  return useCallback(() => here.current, []);
}
