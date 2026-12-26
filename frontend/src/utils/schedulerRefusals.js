/**
 * The Scheduler's refused writes that answered after the screen was left ({@code refusalStore.js}). The key is the job's
 * for Run now, Pause and Resume, and {@code save:jobKey} for a schedule change.
 */
import createRefusalStore from './refusalStore.js';

const store = createRefusalStore();

export const subscribeSchedulerRefusals = store.subscribe;
export const schedulerRefusals = store.snapshot;
export const beginSchedulerWrite = store.begin;
export const keepSchedulerRefusal = store.keep;
export const markSchedulerRefusalsSaid = store.markSaid;
export const forgetSchedulerRefusals = store.forget;

/** The key a schedule change of this job is kept under. */
export const scheduleSaveKey = (jobKey) => `save:${jobKey}`;

/** The job a kept key belongs to. */
export const jobOfRefusal = (key) => key.replace(/^save:/, '');

/** @returns {string|null} what is kept under this key */
export const refusalUnder = (kept, key) => kept.find((one) => one.key === key)?.message ?? null;
