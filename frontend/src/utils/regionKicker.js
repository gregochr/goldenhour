/**
 * The kicker that names the owner of borrowed region prose, e.g. {@code "Northumberland overall · "}.
 *
 * <p>"Overall", not "sky": the prose is a region median and may not be about the sky over the place a reader is
 * looking at (ux-findings-plan.md F2).
 *
 * @param {string} regionName the region the prose is about
 * @returns {string} the kicker, with its trailing separator
 */
export function regionKicker(regionName) {
  return `${regionName} overall · `;
}
