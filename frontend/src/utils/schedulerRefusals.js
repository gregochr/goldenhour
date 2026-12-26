/**
 * The Scheduler's refused writes that answered after the screen was left ({@code refusalStore.js}). The key is the job's
 * for Pause and Resume, {@code run:jobKey} for Run now (a Pause pressed later says nothing about it) and
 * {@code save:jobKey} for a schedule change.
 */
import createRefusalStore from './refusalStore.js';

const store = createRefusalStore();

export const subscribeSchedulerRefusals = store.subscribe;
export const schedulerRefusals = store.snapshot;
export const beginSchedulerWrite = store.begin;
export const keepSchedulerRefusal = store.keep;
export const isNewestSchedulerWrite = store.isNewest;
export const markSchedulerRefusalsSaid = store.markSaid;
export const forgetSchedulerRefusals = store.forget;

/** The key a schedule change of this job is kept under. */
export const scheduleSaveKey = (jobKey) => `save:${jobKey}`;

/** The key a Run now of this job is kept under. */
export const runNowKey = (jobKey) => `run:${jobKey}`;

/** The job a kept key belongs to. */
export const jobOfRefusal = (key) => key.replace(/^(save|run):/, '');

/** @returns {string|null} what is kept under this key */
export const refusalUnder = (kept, key) => kept.find((one) => one.key === key)?.message ?? null;
