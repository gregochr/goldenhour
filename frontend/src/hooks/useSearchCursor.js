import { useState } from 'react';
import { firstSelectable, nextSelectable } from '../utils/planSearch.js';

/**
 * Find's cursor over the flattened rows, and the keys that drive it.
 *
 * <p>Re-anchored whenever the QUERY changes, never carried across it: an index into a list that has
 * just been re-filtered points at a different row, so Enter would open something the reader never
 * looked at.
 *
 * <p>⚠️ Keyed on the query, <b>not</b> on {@code rows} identity. {@code rows} derives from the
 * {@code windows}/{@code regions}/{@code locations} props, which are provider memos that rebuild
 * when the ratings fetch resolves, when travel days land, and on every ten-minute poll — so an
 * identity check snapped the cursor back to the top mid-keystroke, and Enter then opened a
 * different row from the one highlighted a frame earlier.
 *
 * <p>The clamp is the other half: an upstream rebuild CAN shorten the list without the query
 * changing, and an index past the end would leave {@code aria-activedescendant} pointing at
 * nothing. It only ever moves the cursor when the row it named has gone.
 *
 * <p>Adjusted DURING the render rather than in an effect — React's own "adjusting state when a
 * prop changes" pattern. In an effect it would be a cascading render, and worse, there would be
 * one commit in which the cursor pointed at a row belonging to the previous query.
 *
 * @param {string} query what the field holds
 * @param {object[]} rows every row in order
 * @param {Function} choose called with the row under the cursor on Enter
 * @returns {{selected: number, setSelected: Function, onKeyDown: Function, activeId: (string|undefined)}}
 *   the cursor, its setter for hover, the field's key handler and the active row's element id
 */
export function useSearchCursor(query, rows, choose) {
  const [selected, setSelected] = useState(() => firstSelectable(rows));
  const [querySeen, setQuerySeen] = useState(query);
  if (querySeen === query) {
    if (selected >= rows.length || rows[selected]?.disabled) {
      const next = firstSelectable(rows);
      if (next !== selected) setSelected(next);
    }
  } else {
    setQuerySeen(query);
    setSelected(firstSelectable(rows));
  }

  const onKeyDown = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelected((current) => nextSelectable(rows, current, 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelected((current) => nextSelectable(rows, current, -1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(rows[selected]);
    }
  };

  const activeId = rows[selected] ? `plan-search-row-${rows[selected].key}` : undefined;

  return { selected, setSelected, onKeyDown, activeId };
}
