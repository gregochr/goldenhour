/**
 * The pure derivations of Ask PhotoCast's entry (shell-app-split-plan.md W9a): which entry the shell draws, whether
 * the docked surface has one, the kind the upsell hangs from and whether that upsell is open. The shell keeps consts
 * of the same names over these; where each entry shows is documented there.
 */

/**
 * The modal-sheet surface's entry: the phone's bar or the tablet's field, or null. {@code askDocked} surfaces
 * answer null: from 1024px the entry is the dock's ({@link askDockEntryFor}).
 *
 * @param {object} input
 * @param {string} input.availability the server's Ask availability
 * @param {boolean} input.askLocked {@code availability === 'locked'}: false for a LITE reader while Ask is off or pending
 * @param {string} input.askSurface the width band
 * @param {boolean} input.operationsShown
 * @param {boolean} input.mapOpen
 * @returns {('bar'|'field'|null)}
 */
export function askEntryFor({
  availability, askLocked, askSurface, operationsShown, mapOpen,
}) {
  if (availability !== 'on' && availability !== 'down' && !askLocked) return null;
  // Operations has no Ask entry at all. The phone's map view has its own entry in the peek; the bar belongs to the
  // screen under it.
  if (askSurface === 'phone') return !operationsShown && !mapOpen ? 'bar' : null;
  if (askSurface === 'tablet') return !operationsShown ? 'field' : null;
  return null;
}

/**
 * The docked surface: from 1024px.
 *
 * @param {string} askSurface the width band
 * @returns {boolean}
 */
export function isAskDocked(askSurface) {
  return askSurface === 'desktop' || askSurface === 'wide';
}

/**
 * The docked surface's entry: the same tabs as the tablet's field, from 1024px. "Is there a dock to
 * open" — {@code askDockOpen} is "is it open".
 *
 * @param {object} input
 * @param {string} input.availability the server's Ask availability
 * @param {boolean} input.askLocked
 * @param {boolean} input.askDocked
 * @param {boolean} input.operationsShown
 * @returns {boolean}
 */
export function askDockEntryFor({
  availability, askLocked, askDocked, operationsShown,
}) {
  return (availability === 'on' || availability === 'down' || askLocked)
    && askDocked && !operationsShown;
}

/**
 * The kind of entry the upsell would hang from now.
 *
 * @param {?string} askEntry from {@link askEntryFor}
 * @param {boolean} askDockEntry from {@link askDockEntryFor}
 * @returns {('bar'|'field'|'dock-field'|null)}
 */
export function askEntryKindFor(askEntry, askDockEntry) {
  return askEntry ?? (askDockEntry ? 'dock-field' : null);
}

/**
 * Whether the upsell is open: for THAT kind of entry, while the reader is still locked and nothing blocks the
 * control. Anything else lets the state go during render (the {@code askSheetOpen} shape): a breakpoint change that
 * removes or swaps the entry, Operations, a shell dialog or settings opening, or the role turning PRO. A state left
 * set would bring the popover back unasked, or hold it on an entry that is not the one that was pressed.
 *
 * @param {object} input
 * @param {?string} input.askUpsellFor the kind that opened it, or null
 * @param {?string} input.askEntryKind from {@link askEntryKindFor}
 * @param {boolean} input.askLocked
 * @param {boolean} input.askBlocked the control is really disabled
 * @returns {boolean}
 */
export function isAskUpsellOpen({
  askUpsellFor, askEntryKind, askLocked, askBlocked,
}) {
  return askUpsellFor !== null && askUpsellFor === askEntryKind && askLocked && !askBlocked;
}

/**
 * The four answers about Ask's entry that the shell reads each render: whether the reader is locked, the modal sheet's
 * entry ({@link askEntryFor}), whether this width docks, and whether there is a dock to open ({@link askDockEntryFor}).
 *
 * @param {object} input
 * @param {string} input.availability the server's Ask availability
 * @param {string} input.askSurface the width band
 * @param {boolean} input.operationsShown
 * @param {boolean} input.mapOpen
 * @returns {{askLocked: boolean, askEntry: ('bar'|'field'|null), askDocked: boolean, askDockEntry: boolean}}
 */
export function askEntriesFor({
  availability, askSurface, operationsShown, mapOpen,
}) {
  // A reader who is not PRO or ADMIN sees every entry LOCKED: a live trigger with a "Pro" pill inside it that
  // opens the worded upsell (docs/engineering/ask-upsell-plan.md). `locked` draws wherever `on` and `down` do;
  // the sheet and the dock openers and the `/` key still refuse it, so nothing of Ask itself is reachable.
  const askLocked = availability === 'locked';
  const askEntry = askEntryFor({
    availability, askLocked, askSurface, operationsShown, mapOpen,
  });
  const askDocked = isAskDocked(askSurface);
  const askDockEntry = askDockEntryFor({
    availability, askLocked, askDocked, operationsShown,
  });
  return {
    askLocked, askEntry, askDocked, askDockEntry,
  };
}
