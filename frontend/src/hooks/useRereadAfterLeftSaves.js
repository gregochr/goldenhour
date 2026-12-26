import { useEffect, useRef } from 'react';
import { notRefreshed } from '../utils/placeSentences.js';
import { placeNoticeSender, placeSavesOut } from '../utils/placeWrites.js';
import readInTime from '../utils/readInTime.js';

/**
 * A view opened while an earlier one's saves are still out may have read the lists before they landed: read them again
 * as each good one answers, and say so when that fails.
 *
 * @param {string} prefix which writes' keys to follow ({@code location:}, {@code region})
 * @param {...Function} reads the view's re-reads, stable ones
 */
export default function useRereadAfterLeftSaves(prefix, ...reads) {
  const latest = useRef(reads);
  useEffect(() => {
    let here = true;
    const report = placeNoticeSender();
    placeSavesOut(prefix).forEach(({ key, name, done }) => {
      void done.then(async ({ error }) => {
        if (!here || error) return;
        const answers = await Promise.all(latest.current.map((read) => readInTime(read)));
        if (here && answers.includes(false)) report(`stale:${key}`, name, notRefreshed(name));
      });
    });
    return () => { here = false; };
  }, [prefix]);
}
