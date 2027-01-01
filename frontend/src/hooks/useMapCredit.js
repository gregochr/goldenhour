import { useMemo, useState } from 'react';
import { creditFor } from '../utils/warningCredit.js';

/**
 * What the map's credit bar owes, and how tall it then stands. The credit is owed while a warning chip or a region label's
 * warning line is on the map (a warning applies to the window) or the lens strip is (a picked-out warning).
 *
 * @param {object} args the served warnings, the ones that apply to the window, whether the window carries warnings, and
 *     the lens's warning
 * @returns {{credit: ?{line: string, url: string}, creditHeight: number, setCreditHeight: function(number): void}}
 *     {@code creditHeight} is 0 while there is no credit, so every figure built on it is exactly as without one
 */
export function useMapCredit({
  served, warnings, applies, lensWarning,
}) {
  const [height, setCreditHeight] = useState(0);
  const onShow = [...(applies ? warnings : []), ...(lensWarning ? [lensWarning] : [])];
  const line = onShow.length > 0 ? creditFor(onShow, served.attribution) : null;
  const url = served.metOfficeUrl;
  const credit = useMemo(() => (line ? { line, url } : null), [line, url]);
  return { credit, creditHeight: credit ? height : 0, setCreditHeight };
}
