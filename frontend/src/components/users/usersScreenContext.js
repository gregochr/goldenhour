import { createContext } from 'react';

/** Says whether the Users screen is still up, for an answer that arrives after its own form has gone. */
export default createContext(() => true);
