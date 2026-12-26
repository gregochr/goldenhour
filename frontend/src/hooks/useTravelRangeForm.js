import { useCallback, useEffect, useRef, useState } from 'react';
import { noAnswer } from '../utils/noAnswer.js';
import { placeServerError, validateRange } from '../utils/travelDays.js';

/**
 * The state both the Edit and the Add travel-range forms share: the three values, the message under each field, a
 * form-level message (a refusal that names no field), and the save. The dates are checked here first, with the
 * messages the screen has always used; a 400 from the server lands under the field it names.
 *
 * <p>The save is guarded by a ref set inside the call, so a double press never sends twice. Changing a field clears
 * that field's message.
 *
 * @param {{startDate: string, endDate: string, note: string}} initial the starting values
 * @param {(payload: {startDate: string, endDate: string, note: string|null}) => Promise<void>} save sends the range;
 *   rejects on failure
 * @param {string} failureText what to say when the server gave no usable sentence
 * @param {(saving: boolean) => void} [onSavingChange] told when a save starts and ends (and false if the form unmounts
 *   mid-save), so the view can refuse to close the panel on a save in flight
 * @param {object} [refusals]
 * @param {(message: string, sent: object, unanswered: boolean) => void} [refusals.onUnseenRefusal] told of a refusal
 *   that answers after the form has gone, with the values that were sent
 * @param {{text: string, read: () => void}} [refusals.lost] what to say of a save that had no answer, and how to read the list
 *   again, since it may have been made
 * @returns {{form: object, errors: object, formError: string, saving: boolean,
 *   set: (field: string, value: string) => void, follow: (field: string, value: string) => void,
 *   submit: () => Promise<boolean>, isShown: () => boolean, refused: ?{field: ?string}}} the form. {@code follow} takes a value the server now
 *   holds and leaves the messages alone; {@code isShown} is false once the form has gone
 */
export default function useTravelRangeForm(initial, save, failureText, onSavingChange = undefined, { onUnseenRefusal = undefined, lost = undefined } = {}) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState(null);
  const inFlight = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    onSavingChange?.(saving);
    return () => onSavingChange?.(false);
  }, [saving, onSavingChange]);

  const set = useCallback((field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
    setFormError('');
  }, []);

  const follow = useCallback((field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
  }, []);

  const isShown = useCallback(() => mounted.current, []);

  const submit = useCallback(async () => {
    if (inFlight.current) return false;
    const found = validateRange(form);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      setFormError('');
      return false;
    }
    inFlight.current = true;
    setErrors({});
    setFormError('');
    setSaving(true);
    // A press anywhere while the save is out says the reader has gone elsewhere, though focus is on the page either way.
    let pressedElsewhere = false;
    const notePress = () => { pressedElsewhere = true; };
    document.addEventListener('pointerdown', notePress, true);
    try {
      await save({ startDate: form.startDate, endDate: form.endDate, note: form.note.trim() || null });
      return true;
    } catch (err) {
      const unanswered = lost !== undefined && noAnswer(err);
      const placed = unanswered ? { field: null, message: lost.text } : placeServerError(err, failureText);
      if (!mounted.current) onUnseenRefusal?.(placed.message, form, unanswered);
      else if (unanswered) lost.read();
      if (!pressedElsewhere) setRefused({ field: placed.field });
      if (placed.field) setErrors({ [placed.field]: placed.message });
      else setFormError(placed.message);
      return false;
    } finally {
      document.removeEventListener('pointerdown', notePress, true);
      inFlight.current = false;
      setSaving(false);
    }
  }, [form, save, failureText, onUnseenRefusal, lost]);

  return {
    form, errors, formError, saving, set, follow, submit, isShown, refused,
  };
}
