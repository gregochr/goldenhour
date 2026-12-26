/**
 * Runs a step that follows a good write (a re-read, telling the rest of the app). Its failure is logged, never thrown:
 * the write has been made, and must not be reported as refused or be sent again.
 *
 * <p>The step is called at once, in the same tick, so a caller that does not wait keeps its order.
 *
 * @param {() => (void|Promise<*>)} step what to run
 * @returns {Promise<void>} settles when the step has; never rejects
 */
export default async function quietly(step) {
  try {
    await step();
  } catch (err) {
    console.error('A refresh after a save failed:', err);
  }
}
