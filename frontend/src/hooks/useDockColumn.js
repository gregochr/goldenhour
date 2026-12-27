import useDockEdge from './useDockEdge.js';

/**
 * The docked column of the shell (`shell-app-split-plan.md` F7): whether there is one, and where it begins.
 *
 * @param {object} input
 * @param {*} input.askDockShown truthy while Ask's dock holds the column
 * @param {boolean} input.guideDockShown the docked guide holds it
 * @param {boolean} input.mapOpen only the map view needs to know where the column begins
 * @param {{current: ?Element}} input.shellRef the shell root the column lives in
 * @returns {{dockedRow: *, dockEdge: number}}
 */
export default function useDockColumn({
  askDockShown, guideDockShown, mapOpen, shellRef,
}) {
  /** One flag for the layout: either docked occupant makes the shell root a row. */
  const dockedRow = askDockShown || guideDockShown;
  /** Where the dock column begins, so the map view ends there and leaves the dock beside it, interactive (D12). */
  const dockEdge = useDockEdge(shellRef, mapOpen && dockedRow);
  return { dockedRow, dockEdge };
}
