/** The steps of the registration page's state machine. */
export const STEPS = { REGISTER: 'REGISTER', CHECK_EMAIL: 'CHECK_EMAIL', VERIFY: 'VERIFY', SET_PASSWORD: 'SET_PASSWORD', HOME: 'HOME', SUB_REGIONS: 'SUB_REGIONS', SUCCESS: 'SUCCESS', WAITLIST: 'WAITLIST' };

/**
 * The steps a reader counts through when the sub-region step is shown, in order: the registration form,
 * the emailed link, the password, home, sub-regions, the welcome. The step skips itself (flag off, or a
 * Pro or Admin default role), and when it is shown it is always the fifth of these six, so the kicker is
 * read off this list rather than typed.
 */
const SUB_REGION_FLOW = ['REGISTER', 'VERIFY_EMAIL', 'SET_PASSWORD', 'HOME', 'SUB_REGIONS', 'WELCOME'];

/** The "Step n of m" line above the sub-region step. */
export const SUB_REGIONS_KICKER = `Step ${SUB_REGION_FLOW.indexOf('SUB_REGIONS') + 1} of ${SUB_REGION_FLOW.length}`;
