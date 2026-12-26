/** The admin Users screen's refused writes that answered after what sent them had gone ({@code refusalStore.js}). */
import createRefusalStore from './refusalStore.js';

const store = createRefusalStore();

export const subscribeUserRefusals = store.subscribe;
export const userRefusals = store.snapshot;
/** Called as a write is sent; its key is {@code what:userId} (Enable and Disable share {@code enabled}; an edit is keyed by the field sent), {@code add:username} or {@code limit}. */
export const beginUserWrite = store.begin;
export const keepUserRefusal = store.keep;
export const isNewestUserWrite = store.isNewest;
export const forgetUserRefusals = store.forget;

/** A refusal that has been dealt with: dismissed. */
export const dropUserRefusal = (key) => store.drop((other) => other === key);

/** A deleted account has nothing left to be told. */
export const dropUserRefusalsOf = (userId) => store.drop(
  (key) => !key.startsWith('add:') && key.endsWith(`:${userId}`),
);
