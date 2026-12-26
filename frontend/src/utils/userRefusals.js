/** The admin Users screen's refused writes that answered after what sent them had gone ({@code refusalStore.js}). */
import createRefusalStore from './refusalStore.js';

const store = createRefusalStore();

export const subscribeUserRefusals = store.subscribe;
export const userRefusals = store.snapshot;
/** Called as a write is sent; its key is {@code action:userId}, {@code add:username} or {@code limit}. */
export const beginUserWrite = store.begin;
export const keepUserRefusal = store.keep;
export const isNewestUserWrite = store.isNewest;
export const forgetUserRefusals = store.forget;

/** An act that has made the last refusal of its opposite out of date. */
export const dropUserRefusal = (key) => store.drop((other) => other === key);

/** A deleted account has nothing left to be told. */
export const dropUserRefusalsOf = (userId) => store.drop(
  (key) => !key.startsWith('add:') && key.endsWith(`:${userId}`),
);
