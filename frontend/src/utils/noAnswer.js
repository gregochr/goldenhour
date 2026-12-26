/** What a write that was sent and never answered is said to be, in the words every screen starts with. */
export const NO_ANSWER = 'No answer came back';

/** A request that was sent and never answered: it may or may not have been applied. */
export const isLost = (err) => Boolean(err?.request) && !err.response;
