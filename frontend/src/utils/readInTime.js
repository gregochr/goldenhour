/** How long a form waits for each re-read that follows its save, before it lets go. */
export const READ_LIMIT_MS = 15_000;

/**
 * A re-read after a good write, waited on for so long and no longer. A form is held for its writes; a list that is slow
 * or fails to come back must not keep it held, so the answer is whether the list was read.
 *
 * @param {() => (boolean|void|Promise<boolean|void>)} read the re-read; {@code false}, or a throw, means it failed
 * @returns {Promise<boolean>} false when it failed or took longer than {@link READ_LIMIT_MS}; never rejects
 */
export default function readInTime(read) {
  let timer;
  const limit = new Promise((resolve) => { timer = setTimeout(resolve, READ_LIMIT_MS, false); });
  const done = new Promise((resolve) => { resolve(read()); }).then((ok) => ok !== false, () => false);
  return Promise.race([done, limit]).finally(() => clearTimeout(timer));
}
