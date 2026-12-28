import { useSyncExternalStore } from 'react';
import { PHONE_QUERY } from '../utils/phoneLayout.js';

const TABLET_QUERY = '(max-width: 1023px)';
const WIDE_QUERY = '(min-width: 1180px)';

/** Calls {@code onChange} as the viewport crosses any of the band edges. */
function subscribe(onChange) {
  const lists = [PHONE_QUERY, TABLET_QUERY, WIDE_QUERY].map((query) => window.matchMedia(query));
  lists.forEach((list) => list.addEventListener('change', onChange));
  return () => lists.forEach((list) => list.removeEventListener('change', onChange));
}

/** The band the viewport is in now, from all three queries read together. */
function currentBand() {
  const holds = (query) => window.matchMedia(query).matches;
  if (holds(PHONE_QUERY)) return 'phone';
  if (holds(TABLET_QUERY)) return 'tablet';
  return holds(WIDE_QUERY) ? 'wide' : 'desktop';
}

/**
 * Which of Ask PhotoCast's four width bands the viewport is in (plan §2.6's surface table):
 * {@code 'phone'} for the phone layout — the same query as {@code useIsMobile}'s, so the two agree about
 * where the phone ends — {@code 'tablet'} from there to 1023px, {@code 'desktop'} from
 * 1024 to 1179px (a 360px dock beside a 260px field) and {@code 'wide'} from 1180px (a 380px dock
 * beside a 340px field with the {@code /} key hint).
 *
 * <p>One hook for the band rather than a query per component, so the bar, the field, the sheet and
 * the dock all read one answer. The first two bands draw the phone's bar and the sheet-opening field
 * and are unchanged by F2; the last two are the docked column's, and what separates them is only the
 * widths — the dock is the same surface from 1024px up.
 *
 * <p>⚠️ The band is read from the live queries, never held as one state per query: a resize across two
 * edges at once delivers one {@code change} event at a time with a render between, and separate states
 * would draw a band the viewport was never in (390 to 1280px passed through {@code 'tablet'}, and focus
 * repaired onto that band's Ask field was lost with it).
 *
 * <p>Needs {@code matchMedia}, as {@code useIsMobile} does: jsdom has none, and
 * `test/setup.js` supplies a default that matches nothing — the {@code 'desktop'} band, the narrower of
 * the two docked ones.
 *
 * @returns {'phone'|'tablet'|'desktop'|'wide'}
 */
export default function useAskSurface() {
  return useSyncExternalStore(subscribe, currentBand);
}
