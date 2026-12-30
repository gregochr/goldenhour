/**
 * What a place card must still know after it is swapped for the other card (the phone's sheet and the docked panel are
 * two components, so unfolding a phone remounts it): the view, the scroll, the open boxes and where focus was. Kept for
 * one place at a time; writing for another place forgets the last. `MapView` owns it and clears it when the selection is.
 *
 * @returns {{read: function(?*): object, write: function(?*, object): void, clear: function(): void}}
 */
export function createCardMemory() {
  let kept = null;
  return {
    read: (key) => (kept && kept.key === key ? kept : {}),
    write: (key, patch) => {
      if (!kept || kept.key !== key) kept = { key };
      Object.assign(kept, patch);
    },
    clear: () => { kept = null; },
  };
}

/** A memory that remembers nothing, for a card drawn with no owner. */
export const NO_CARD_MEMORY = { read: () => ({}), write: () => {}, clear: () => {} };

/** The parts of a focused control that its twin in the other card shares. */
export function describeControl(node) {
  return {
    testId: node.getAttribute('data-testid'),
    evId: node.getAttribute('data-ev-id'),
    label: node.getAttribute('aria-label'),
  };
}

/** The control in `root` that stands where the described one did, or null. */
export function findControl(root, { testId, evId, label }) {
  if (testId) {
    const alike = [...root.querySelectorAll(`[data-testid="${testId}"]`)]
      .filter((el) => el.getAttribute('data-ev-id') === evId);
    if (alike.length === 1) return alike[0];
  }
  return label ? [...root.querySelectorAll('[aria-label]')].find((el) => el.getAttribute('aria-label') === label) ?? null : null;
}
