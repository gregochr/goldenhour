import { useEffect } from 'react';

/**
 * Keeps the Map List door's ref pointed at this render's guard (`shell-app-split-plan.md` W7c). The door handed to the
 * Map pane is one stable callback (the pane is `React.memo`'d) that calls through this ref, so the guard it reaches
 * always reads the latest render: the open dialogs, the cards and the sheet state. The effect has no deps array and
 * runs after every commit, as it did in the shell. The ref comes in from the shell, which also builds the stable
 * callback over it; the guard itself ({@code tryOpenMapList}) stays in the shell, beside the state it reads.
 *
 * @param {{current: ?function}} openMapListRef the ref the stable door reads
 * @param {function} tryOpenMapList this render's guard: takes the Map's request, returns whether the list opened
 */
export default function useMapListDoorRef(openMapListRef, tryOpenMapList) {
  useEffect(() => { openMapListRef.current = tryOpenMapList; });
}
