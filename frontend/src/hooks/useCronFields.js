import { useEffect, useRef, useState } from 'react';

/** How long the times field must sit idle before a format message is shown (or on blur): not one per keystroke. */
const MESSAGE_IDLE_MS = 600;

/**
 * What the admin types into the cron times editor: the times text, the chosen days, and whether the text field has
 * gone quiet. Opening puts focus in the field.
 *
 * @param {{times: string[], days: string[]|null}} model the stored schedule in UK time, read once
 * @returns {{rootRef: object, text: string, days: string[], messageIdle: boolean,
 *   handleText: (value: string) => void, handleBlur: () => void, toggleDay: (code: string) => void}}
 *   {@code rootRef} goes on the editor, whose first input takes focus
 */
export default function useCronFields(model) {
  const [text, setText] = useState(model.times.join(', '));
  const [days, setDays] = useState(model.days ?? []);
  const [messageIdle, setMessageIdle] = useState(true);
  const idleTimer = useRef(null);
  const rootRef = useRef(null);

  // Opening the editor replaces the row the reader pressed Edit on: put focus in its field.
  useEffect(() => {
    rootRef.current?.querySelector('input')?.focus();
    return () => clearTimeout(idleTimer.current);
  }, []);

  const handleText = (value) => {
    setText(value);
    setMessageIdle(false);
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => setMessageIdle(true), MESSAGE_IDLE_MS);
  };
  const handleBlur = () => {
    clearTimeout(idleTimer.current);
    setMessageIdle(true);
  };
  const toggleDay = (code) => {
    setDays((current) => (current.includes(code) ? current.filter((d) => d !== code) : [...current, code]));
  };

  return { rootRef, text, days, messageIdle, handleText, handleBlur, toggleDay };
}
