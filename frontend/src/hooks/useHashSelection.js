import { useCallback, useEffect, useState } from 'react';
import useSettledPress from './useSettledPress.js';
import { replaceAddress } from '../utils/addressWrite.js';
import followAddress from '../utils/followAddress.js';

/** The hash's path and its query, without the leading {@code #}. */
function splitHash() {
  const [path, ...query] = window.location.hash.replace('#', '').split('?');
  return { path, query: query.join('?') };
}

/** The inbound query as a suffix ({@code ?region=3}), or an empty string. */
function querySuffix() {
  const { query } = splitHash();
  return query === '' ? '' : `?${query}`;
}

/**
 * The selection in the URL hash for one Manage tab. With no {@code parse}, the default is numeric:
 * {@code #manage/{tab}/12} gives 12, and the tab's bare hash, a non-numeric id or another tab gives null. With a
 * {@code parse}, it receives <b>every path segment after the tab</b> ({@code ['job', '12']}) and returns the
 * selection, or null for a path that names nothing.
 *
 * @param {string} tab the Manage tab's key (e.g. {@code waitlist})
 * @param {((segments: string[]) => *)} [parse] reads the segments after the tab into a selection
 * @returns {*} the selection, or null
 */
export function selectionFromHash(tab, parse = undefined) {
  // A query (a cross-tab link's `?region=3`) is not part of the tab or the id.
  const [area, hashTab, ...segments] = splitHash().path.split('/');
  if (area !== 'manage' || hashTab !== tab) return null;
  if (parse) return parse(segments.filter((segment) => segment !== '')) ?? null;
  const id = segments[0];
  if (!/^\d+$/.test(id ?? '')) return null;
  return Number(id);
}

/** Writes a selection into the hash, the way the Manage tabs do, so it survives a reload and Back. */
function writeSelection(tab, path, keepQuery, replace = false) {
  const target = `${path == null ? `manage/${tab}` : `manage/${tab}/${path}`}${keepQuery ? querySuffix() : ''}`;
  if (replace) {
    // Rewrites the current entry (no history entry, no hashchange): the caller has already set its own state.
    replaceAddress(`#${target}`);
    return;
  }
  // Intentional browser navigation side effect, as ManageView does for its tabs.
  window.location.hash = target;
}

/** What a selection is written as in the hash; {@code null} for none. */
function pathFor(id, format) {
  if (id == null) return null;
  return format ? format(id) : id;
}

/** Whether two selections are the same value (an object a parser builds anew each time is not a change). */
function sameSelection(a, b) {
  return a === b || (a != null && b != null && typeof a === 'object' && JSON.stringify(a) === JSON.stringify(b));
}

/**
 * The selected row of a Manage list-and-panel tab, mirrored in the URL hash ({@code #manage/{tab}/{id}}).
 * Generalised from {@code UserManagementView}: the id is read at mount, written on {@code select} and
 * {@code clear} (each a history entry, so Back steps out of the panel), and followed when the hash moves
 * (Back, Forward, a pasted link, a cross-tab link while Manage is mounted).
 *
 * <p>A hash outside {@code manage/} (a one-time-token strip, another area writing the fragment) is ignored: the
 * selection stays as it was. {@code manage/{tab}} with no id, or another tab's hash, clears it.
 *
 * <p>The Runs tab passes {@code {parse, format}} because its hash is not one number ({@code job/12}, {@code start}):
 * {@code parse} reads the segments after the tab, and {@code format} turns a selection into that path. It also passes
 * {@code keepQuery}, so an inbound {@code ?range=&kind=&attention=} (the filters a link seeded) survives opening and
 * closing a panel. That is opt-in: Locations' {@code ?region=} is a filter the reader can change in the page, and a
 * query written back after they did would be read as a fresh link and put the old filter back.
 *
 * <p>A {@code select} or {@code clear} that adds a history entry goes through {@link useSettledPress}: straight after
 * a dialog closes it waits (state and address together) until the history has settled. A {@code replace} write is
 * the tab tidying itself and is made at once; a press that rewrites the entry wraps itself. A call that follows a
 * server's answer or an effect passes {@code {yielding: true}}, and does nothing when a reader's press is waiting.
 *
 * @param {string} tab the Manage tab's key (e.g. {@code waitlist})
 * @param {{parse?: (segments: string[]) => *, format?: (selection: *) => string, keepQuery?: boolean}} [options]
 *   a custom hash shape (the default is a single numeric id), and whether {@code select} and {@code clear} keep an
 *   inbound {@code ?query} (the default is not)
 * @returns {{selectedId: *, select: (id: *, options?: {replace?: boolean, yielding?: boolean}) => void,
 *   clear: (options?: {replace?: boolean, yielding?: boolean}) => void}}
 */
export default function useHashSelection(tab, options = undefined) {
  const parse = options?.parse;
  const format = options?.format;
  const keepQuery = options?.keepQuery === true;
  const [selectedId, setSelectedId] = useState(() => selectionFromHash(tab, parse));

  const press = useSettledPress();
  // The hash as first rendered, so that a move made before the listening starts is still followed.
  const [seenHash] = useState(() => window.location.hash);

  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash.replace('#', '').split('/')[0].split('?')[0] !== 'manage') return;
      const next = selectionFromHash(tab, parse);
      setSelectedId((current) => (sameSelection(current, next) ? current : next));
    };
    return followAddress(seenHash, onHashChange);
  }, [tab, parse, seenHash]);

  const select = useCallback((id, selectOptions) => {
    // `{replace: true}` rewrites the current entry: for a selection that has to give way to another (a nested batch
    // the server no longer has, back to its cycle) so Back does not land on the dead address.
    const replace = selectOptions?.replace === true;
    const write = () => {
      setSelectedId(id);
      writeSelection(tab, pathFor(id, format), keepQuery, replace);
    };
    if (replace) write();
    else press(write, selectOptions);
  }, [tab, format, keepQuery, press]);

  const clear = useCallback((clearOptions) => {
    // `{replace: true}` rewrites the current entry instead of adding one: for a selection that has vanished (a
    // removed row, a pasted id that is not on the list), so Back does not land on a dead `#manage/{tab}/{id}`.
    // A click handler passes its event here, so only a literal `true` counts.
    if (clearOptions?.replace === true) {
      setSelectedId(null);
      replaceAddress(`#manage/${tab}${keepQuery ? querySuffix() : ''}`);
    } else {
      press(() => {
        setSelectedId(null);
        writeSelection(tab, null, keepQuery);
      }, clearOptions);
    }
  }, [tab, keepQuery, press]);

  return { selectedId, select, clear };
}
