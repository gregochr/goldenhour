import React, { useState, useRef } from 'react';
import PropTypes from 'prop-types';
import { useAuth } from '../context/AuthContext.jsx';
import AuthShell from './auth/AuthShell.jsx';
import { STEPS } from '../utils/registerSteps.js';
import useRegisterForm from '../hooks/useRegisterForm.js';
import useRegisterSubRegions from '../hooks/useRegisterSubRegions.js';
import useResendCooldown from '../hooks/useResendCooldown.js';
import useSetPassword from '../hooks/useSetPassword.js';
import useVerifyLink from '../hooks/useVerifyLink.js';
import useWaitlistForm from '../hooks/useWaitlistForm.js';
import useWelcome from '../hooks/useWelcome.js';
import CheckEmailStep from './register/CheckEmailStep.jsx';
import HomeStep from './register/HomeStep.jsx';
import RegisterForm from './register/RegisterForm.jsx';
import SetPasswordStep from './register/SetPasswordStep.jsx';
import SubRegionsStep from './register/SubRegionsStep.jsx';
import VerifyStep from './register/VerifyStep.jsx';
import WaitlistStep from './register/WaitlistStep.jsx';
import WelcomeStep from './register/WelcomeStep.jsx';
import { DEFAULT_INTERESTS } from '../utils/interests.js';

/**
 * Multi-step self-registration component with internal state machine.
 *
 * <p>The password step signs the new account in ({@code completeRegistration}) and the flow carries
 * on with a token in place: {@code HOME} (the postcode, through {@code PostcodeCapture}), then the
 * {@code SUB_REGIONS} when enforcement is on and the account is Lite (sub-regions-plan §5.2: it skips
 * itself otherwise, so with the flag off the flow is exactly what it was), then the
 * Welcome step, whose two seconds end in {@code finishRegistration()} — no page reload. The page
 * stays mounted through those steps only because {@code AuthGate} reads {@code registrationPending}
 * (login-registration plan §2 #2); {@code RegisterPage} rendered alone cannot show that, which is why
 * the gate has its own test.
 */
export default function RegisterPage({ verifyToken = null, inviteToken = null, onBackToLogin }) {
  const { completeRegistration, finishRegistration, suppressPostcodePrompt } = useAuth();
  const [step, setStep] = useState(verifyToken ? STEPS.VERIFY : STEPS.REGISTER);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // What the reader shoots, held here so it survives Back from the sub-region step.
  const [interests, setInterests] = useState(DEFAULT_INTERESTS);
  const savedInterests = useState(null);
  const waitlist = useWaitlistForm({
    error, loading, setStep, setError, setLoading,
  });
  const form = useRegisterForm({
    email, error, loading, inviteToken, setStep, setError, setLoading, openWaitlist: waitlist.open,
  });
  const resendState = useResendCooldown({ email, setError });
  // True while the password save is in flight, so that a second link cannot release its button.
  const savingRef = useRef(false);
  const { setupToken, verifiedUsername } = useVerifyLink({
    verifyToken, setStep, setError, setLoading, savingRef,
  });
  const passwordForm = useSetPassword({
    setupToken, loading, setStep, setError, setLoading, completeRegistration, savingRef,
  });

  const subRegions = useRegisterSubRegions({ setStep, suppressPostcodePrompt });
  useWelcome({ step, finishRegistration });

  return (
    <AuthShell wide={step === STEPS.SUB_REGIONS}>
        {/* REGISTER step */}
        {step === STEPS.REGISTER && (
          <RegisterForm
            form={form}
            email={email}
            setEmail={setEmail}
            error={error}
            loading={loading}
            onBackToLogin={onBackToLogin}
          />
        )}

        {/* CHECK_EMAIL step */}
        {step === STEPS.CHECK_EMAIL && (
          <CheckEmailStep email={email} error={error} resendState={resendState} onBackToLogin={onBackToLogin} />
        )}

        {/* VERIFY step (loading spinner) */}
        {step === STEPS.VERIFY && (
          <VerifyStep loading={loading} error={error} onBackToLogin={onBackToLogin} />
        )}

        {/* SET_PASSWORD step */}
        {step === STEPS.SET_PASSWORD && (
          <SetPasswordStep
            form={passwordForm}
            verifiedUsername={verifiedUsername}
            error={error}
            loading={loading}
          />
        )}

        {/* HOME step — the account exists and is signed in; the postcode is optional */}
        {step === STEPS.HOME && (
          <HomeStep
            interests={interests}
            onInterestsChange={setInterests}
            savedState={savedInterests}
            onSaved={subRegions.continueAfterHome}
            onSkip={subRegions.skipHome}
          />
        )}

        {/* SUB_REGIONS step — only when enforcement is on and the account picks (skipped otherwise) */}
        {step === STEPS.SUB_REGIONS && subRegions.state && (
          <SubRegionsStep choice={subRegions} onBack={() => setStep(STEPS.HOME)} />
        )}

        {/* WAITLIST step */}
        {step === STEPS.WAITLIST && (
          <WaitlistStep waitlist={waitlist} error={error} loading={loading} onBackToLogin={onBackToLogin} />
        )}

        {/* SUCCESS step */}
        {step === STEPS.SUCCESS && <WelcomeStep />}

    </AuthShell>
  );
}

RegisterPage.propTypes = {
  verifyToken: PropTypes.string,
  inviteToken: PropTypes.string,
  onBackToLogin: PropTypes.func.isRequired,
};
