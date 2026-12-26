/**
 * A store for writes refused after the screen or form that sent them had gone. Held by a module, not a component, so
 * that whatever the admin comes back to can say them.
 *
 * <p>⚠️ The one numbering rule: a write is numbered as it is <em>pressed</em>, by its key, and its answer counts only
 * while that is still the newest number for the key and nobody has signed out since ({@code isNewest}).
 *
 * @returns {object} {@code begin(key)} as a write is sent, {@code keep(token, message)} if it is refused,
 *   {@code isNewest(token)},
 *   {@code drop(matches)}, {@code markSaid()}, {@code forget()}, and {@code subscribe} and {@code snapshot}
 *   ({@code {key, message, said}} in the order kept; the same array until something changes)
 */
export default function createRefusalStore() {
  let kept = [];
  const tries = new Map();
  let session = 0;
  const listeners = new Set();

  const publish = (next) => {
    kept = next;
    listeners.forEach((listener) => listener());
  };
  const supersede = (key) => tries.set(key, (tries.get(key) ?? 0) + 1);

  /** Answers the refusals of these keys, and any older try of them still to be answered. */
  const drop = (matches) => {
    [...tries.keys()].filter((key) => matches(key)).forEach(supersede);
    const next = kept.filter((one) => !matches(one.key));
    if (next.length !== kept.length) publish(next);
  };

  const isNewest = ({ key, n, session: sentIn }) => sentIn === session && n === tries.get(key);

  return {
    isNewest,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => kept,
    drop,
    begin(key) {
      drop((other) => other === key);
      supersede(key);
      return { key, n: tries.get(key), session };
    },
    keep(token, message, about) {
      if (!isNewest(token)) return;
      const { key } = token;
      publish([...kept.filter((one) => one.key !== key), { key, message, about, said: false }]);
    },
    markSaid() {
      if (kept.some((one) => !one.said)) publish(kept.map((one) => ({ ...one, said: true })));
    },
    forget() {
      session += 1;
      publish([]);
    },
  };
}
