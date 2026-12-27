/**
 * Keeps an older read of a list from landing over a newer one.
 *
 * @returns {{start: () => (() => boolean), overtake: () => void}} {@code start} numbers a read and returns what says,
 *   once it lands, whether to use it (false when a newer one has already been used); {@code overtake} is a write put
 *   into the list by hand, which every read already out is older than
 */
export default function readOrder() {
  let issued = 0;
  let used = 0;
  return {
    start() {
      issued += 1;
      const mine = issued;
      return () => {
        if (mine < used) return false;
        used = mine;
        return true;
      };
    },
    overtake() {
      issued += 1;
      used = issued;
    },
  };
}
