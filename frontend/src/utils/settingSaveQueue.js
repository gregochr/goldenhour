/**
 * One line of saves for a single per-reader setting (today: the map's tide mode).
 *
 * <p><b>Why a line.</b> A reader can change a setting again before the first save has landed. Two
 * requests in flight can commit in either order, and the server could end on the choice the reader
 * moved away from. So saves go out one at a time, in the order the choices were made.
 *
 * <p><b>The rules.</b> When a save's turn comes, it is skipped if a newer choice has been queued
 * behind it (that one says what the reader wants now), so the newest choice is always the last one
 * written. A save that fails does not stop the ones behind it. A save made while the line is idle
 * starts at once, in the same task as the choice.
 *
 * <p><b>The line ends with its owner.</b> A line that outlives its page would send a waiting choice
 * after the reader signed out, and the axios interceptor reads the token as each request STARTS, so
 * the choice could be written to another account. An owner holds its line open with
 * {@link keepSettingSaveLineOpen} for as long as it is mounted: once the line has ended, no waiting
 * choice is sent, and a save already out reports nothing when it lands. The request itself cannot
 * be recalled; it went out under the session that made it.
 *
 * <p>The line keeps {@code pending} (the newest choice that has not finished, or null), {@code
 * newest} (that choice's turn, the promise {@link saveSettingInTurn} returned for it), and {@code
 * landed} and {@code saved} (how many saves have landed, and the newest one's choice), so an
 * opening that did not make a choice can still see how it goes.
 *
 * @returns {{tail: Promise<void>, latest: number, outstanding: number, pending: ?string,
 *           newest: ?Promise<string>, landed: number, saved: ?string, ended: boolean}}
 */
export function createSettingSaveQueue() {
  return {
    tail: Promise.resolve(), latest: 0, outstanding: 0, pending: null, newest: null, landed: 0, saved: null,
    ended: false,
  };
}

/**
 * Holds a line open for as long as its owner is mounted, and returns what ends it — the shape of an
 * effect, so an owner writes `useEffect(() => keepSettingSaveLineOpen(line), [line])`. Opening again
 * in the setup is what survives StrictMode's development re-run, which runs the cleanup and then
 * the setup on a component that stays mounted.
 *
 * @param {object} queue a line from {@link createSettingSaveQueue}
 * @returns {function(): void} ends the line
 */
export function keepSettingSaveLineOpen(queue) {
  queue.ended = false;
  return () => { queue.ended = true; };
}

/**
 * Queues one choice on the line, and says how its turn ended.
 *
 * @param {object} queue a line from {@link createSettingSaveQueue}
 * @param {string} choice the choice the reader made
 * @param {object} handlers
 * @param {function(string): Promise<object>} handlers.save sends the choice; resolves with the saved
 *        settings
 * @param {function(?object, string)} [handlers.onSaved] called with the save's response and the
 *        choice, when a save lands — after the dialog has closed, too, but never once the line has
 *        ended
 * @returns {Promise<'saved'|'failed'|'superseded'|'ended'>} settles when this choice's turn is over
 */
export function saveSettingInTurn(queue, choice, { save, onSaved }) {
  queue.latest += 1;
  const turn = queue.latest;
  queue.pending = choice;

  const attempt = async () => {
    try {
      // Its owner has gone — for `App`'s line, the reader signed out, and a request started now
      // would carry whichever token is stored by then.
      if (queue.ended) return 'ended';
      if (turn !== queue.latest) return 'superseded';
      let updated;
      try {
        updated = await save(choice);
      } catch {
        return 'failed';
      }
      // Ended while this save was out: nothing to report it to.
      if (queue.ended) return 'ended';
      // Before the reporter, so one that throws cannot leave the line believing nothing landed.
      queue.landed += 1;
      queue.saved = choice;
      onSaved?.(updated, choice);
      return 'saved';
    } finally {
      queue.outstanding -= 1;
      if (turn === queue.latest) queue.pending = null;
    }
  };

  const idle = queue.outstanding === 0;
  queue.outstanding += 1;
  const run = idle ? attempt() : queue.tail.then(attempt);
  queue.newest = run;
  // The line keeps moving whatever a turn does — even a reporter that throws.
  queue.tail = run.then(() => {}, () => {});
  return run;
}
