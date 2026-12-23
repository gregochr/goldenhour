/** The screen's own jumps. */
export default function useShellScreenJumps(input) {
  const { layers, ahead } = input;
  const { closeShellLayers } = layers;
  const { scrollToThisWeek, requestFurtherAheadFocus } = ahead;
  /**
   * A Further ahead entry's "plan" action: closes the shell's layers, then scrolls back up to This week
   * ({@code scrollToThisWeek} says why). {@code onGoToPlan} accepts a date, which nothing reads yet (§11.9).
   */
  const goToPlan = (date) => {
    void date;
    closeShellLayers();
    scrollToThisWeek();
  };
  /**
   * Opens Further ahead (one-screen-plan.md O2): the "Further ahead ↓" jump. Stores the focus request and takes the
   * dialogs down, in that order.
   */
  const openFurtherAhead = () => {
    requestFurtherAheadFocus();
    closeShellLayers();
  };
  return { openFurtherAhead, goToPlan };
}
