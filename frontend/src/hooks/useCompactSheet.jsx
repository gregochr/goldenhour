import { useId } from 'react';
import SheetMore from '../components/map/SheetMore.jsx';
import { useMediaQuery } from './useMediaQuery.js';
import { COMPACT_QUERY, SPLIT_SHEET_QUERY } from '../utils/phoneLayout.js';

/**
 * Whether the phone's place sheet is in the compact shape (under 620px tall), and then the ⌄ its head carries beside ✕.
 * That shape and the split (a folding phone held open) are short of height, which the sheet's `data-tight` says.
 *
 * @param {object} sheet the sheet's view state (`useSheetExpansion`)
 * @returns {object} that state, plus `compact`, the full view's `restId`, the head's `more` and the sheet's `attrs`
 */
export function useCompactSheet(sheet) {
  const { expanded, toggle } = sheet;
  const restId = useId();
  const compact = useMediaQuery(COMPACT_QUERY);
  const split = useMediaQuery(SPLIT_SHEET_QUERY);
  return {
    ...sheet,
    restId,
    compact,
    more: compact ? <SheetMore expanded={expanded} onToggle={toggle} restId={restId} /> : null,
    attrs: {
      'data-view': expanded ? 'full' : 'first',
      'data-compact': compact || undefined,
      'data-tight': compact || split || undefined,
    },
  };
}
