import { createContext } from 'react';

/** Says whether the Users screen is still up, for an answer that arrives after its own form has gone. */
export default createContext(() => true);

/** Adds a refusal to the Users toast beside any already showing; without it, refusals go to the panel's own toast. */
export const RefusalToastContext = createContext(null);
