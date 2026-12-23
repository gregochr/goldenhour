import { useEffect } from 'react';
import { STEPS } from '../utils/registerSteps.js';

/**
 * Ends registration from the Welcome: clears the verification token from the URL, and ends the pending
 * registration two seconds after the Welcome shows. The gate then mounts the app on the session that is
 * already stored — no reload.
 *
 * @param {object} page the page's {@code step} and {@code finishRegistration} from the auth context
 */
export default function useWelcome({ step, finishRegistration }) {
  useEffect(() => {
    if (step === STEPS.SUCCESS) {
      window.history.replaceState({}, '', window.location.pathname);
      const timer = setTimeout(finishRegistration, 2000);
      return () => clearTimeout(timer);
    }
  }, [step, finishRegistration]);
}
