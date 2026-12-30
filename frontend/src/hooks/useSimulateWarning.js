import { useState } from 'react';
import { simulateWarning } from '../api/warningsAdminApi.js';

const DEFAULT_FORM = {
  level: 'Amber',
  weatherTypes: 'WIND',
  headline: '',
  durationHours: '6',
  latitude: '',
  longitude: '',
};

/** The longest a simulated warning may last. */
export const MAX_HOURS = 72;

/** Whether a number-ish form value is a finite number. */
function isNumber(value) {
  // Trimmed first: Number('   ') is 0.
  return value.trim() !== '' && Number.isFinite(Number(value));
}

/** The first problem with the simulate form, or null when it can be sent. */
function formProblem(form) {
  if (!isNumber(form.latitude) || Math.abs(Number(form.latitude)) > 90) {
    return 'Latitude must be a number between -90 and 90';
  }
  if (!isNumber(form.longitude) || Math.abs(Number(form.longitude)) > 180) {
    return 'Longitude must be a number between -180 and 180';
  }
  const hours = Number(form.durationHours);
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_HOURS) {
    return `Duration must be a whole number of hours between 1 and ${MAX_HOURS}`;
  }
  return null;
}

/** The request body for the simulate endpoint. */
function toRequest(form) {
  const types = form.weatherTypes.split(',').map((t) => t.trim().toUpperCase()).filter(Boolean);
  return {
    level: form.level,
    weatherTypes: types.length > 0 ? types : ['WIND'],
    headline: form.headline.trim() || undefined,
    durationHours: Number(form.durationHours),
    latitude: Number(form.latitude),
    longitude: Number(form.longitude),
  };
}

/**
 * The simulate form's typed values and what came of the last send. Called by the panel, not the form, so that
 * both survive the form being taken down by a failed reload.
 *
 * @param {() => Promise<void>} load re-reads the status once a warning has been stored
 * @param {{current: boolean}} sendingRef true while any action on simulated warnings is out; shared with clearing
 */
export default function useSimulateWarning(load, sendingRef) {
  const [form, setForm] = useState(DEFAULT_FORM);
  const [formError, setFormError] = useState(null);
  const [created, setCreated] = useState(null);
  const [busy, setBusy] = useState(false);
  const setField = (name) => (event) => setForm((f) => ({ ...f, [name]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    if (sendingRef.current) return;
    const problem = formProblem(form);
    setCreated(null);
    setFormError(problem);
    if (problem) return;
    sendingRef.current = true;
    setBusy(true);
    try {
      const stored = await simulateWarning(toRequest(form));
      setCreated(stored.warningId);
      await load();
    } catch {
      setFormError('The warning could not be simulated');
    } finally {
      sendingRef.current = false;
      setBusy(false);
    }
  };

  const forgetOutcome = () => {
    setCreated(null);
    setFormError(null);
  };

  return { form, setField, submit, busy, formError, created, forgetOutcome };
}
