import { useCallback, useRef, useState } from 'react';
import { lookupPostcode } from '../api/settingsApi.js';

/**
 * The typed postcode and which lookup of it still counts, for the home location in Settings and the
 * postcode capture.
 *
 * <p>An answer (found or not) is ignored if the field's text has changed since it was asked, or if a later
 * lookup, or {@code forget}, has replaced it. Different text can be looked up at once; {@code lookingUp} is
 * true only while the field holds the text being asked about.
 *
 * @returns {{postcode: string, fill: function(string): void, lookingUp: boolean,
 *            isOut: function(string): boolean, forget: function(): void,
 *            run: function(string, {found: function, failed: function}): Promise<void>}} {@code failed} is given what the
 *   lookup rejected with; {@code fill} sets the
 *   field's text; {@code isOut} says whether that text is the one the current lookup is asking about
 */
export default function useLatestLookup() {
  const [postcode, setText] = useState('');
  // The field's text as it is now, for an answer that arrives after it was asked.
  const textRef = useRef('');
  // The text the lookup that still counts is asking about, or null with none out.
  const [asking, setAsking] = useState(null);
  const lookingUp = asking !== null && postcode.trim() === asking;
  // The same, readable within one event, and the number that tells a replaced lookup's answer apart.
  const latestRef = useRef({ number: 0, asked: null });

  const fill = useCallback((text) => {
    textRef.current = text;
    setText(text);
  }, []);

  const ask = useCallback((asked) => {
    latestRef.current = { number: latestRef.current.number + 1, asked };
    setAsking(asked);
    return latestRef.current.number;
  }, []);

  const forget = useCallback(() => { ask(null); }, [ask]);

  const isOut = (asked) => asked === latestRef.current.asked;

  async function run(asked, { found, failed }) {
    const number = ask(asked);
    const replaced = () => number !== latestRef.current.number;
    const stale = () => replaced() || textRef.current.trim() !== asked;
    try {
      const answer = await lookupPostcode(asked);
      if (!stale()) found(answer);
    } catch (error) {
      if (!stale()) failed(error);
    } finally {
      if (!replaced()) forget();
    }
  }

  return {
    postcode, fill, lookingUp, isOut, forget, run,
  };
}
