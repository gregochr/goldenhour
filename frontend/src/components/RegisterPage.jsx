import React, { useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useAuth } from '../context/AuthContext.jsx';
import { resendVerification } from '../api/authApi.js';
import AuthShell from './auth/AuthShell.jsx';
import AuthHeading from './auth/AuthHeading.jsx';
import PostcodeCapture from './auth/PostcodeCapture.jsx';
import { markPostcodePromptDismissed } from '../api/settingsApi.js';
import { getSubRegions } from '../api/subRegionApi.js';
import SubRegionStepCard from './subregions/SubRegionStepCard.jsx';
import { persistSubRegions } from '../utils/subRegionSave.js';
import { pickerApplies, SAVE_FAILED } from '../utils/subRegionCopy.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { BUSY_BUTTON_SECONDARY } from '../utils/busyButton.js';
import { STEPS, SUB_REGIONS_KICKER } from '../utils/registerSteps.js';
import useRegisterForm from '../hooks/useRegisterForm.js';
import useSetPassword from '../hooks/useSetPassword.js';
import useVerifyLink from '../hooks/useVerifyLink.js';
import useWaitlistForm from '../hooks/useWaitlistForm.js';
import RegisterForm from './register/RegisterForm.jsx';
import SetPasswordStep from './register/SetPasswordStep.jsx';
import VerifyStep from './register/VerifyStep.jsx';
import WaitlistStep from './register/WaitlistStep.jsx';
/** How long registration waits for the sub-region read before carrying on to the Welcome without the step. */
const SUB_REGION_READ_MS = 4000;

/** The sub-region state, or null when the read fails or is slower than {@code ms}. Never rejects. */
function readSubRegionsWithin(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    getSubRegions().then(
      (answer) => { clearTimeout(timer); resolve(answer); },
      () => { clearTimeout(timer); resolve(null); },
    );
  });
}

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
  const waitlist = useWaitlistForm({
    error, loading, setStep, setError, setLoading,
  });
  const form = useRegisterForm({
    email, error, loading, inviteToken, setStep, setError, setLoading, openWaitlist: waitlist.open,
  });
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  // The SUB_REGIONS step: the GET's answer, the ids chosen so far (client state; nothing is saved until
  // Continue), and whether the reader has edited them, which stops a returning Back from re-suggesting.
  const [subState, setSubState] = useState(null);
  const [subSelected, setSubSelected] = useState([]);
  const subEditedRef = useRef(false);
  const [subError, setSubError] = useState('');
  const [subBusy, setSubBusy] = useState(false);

  // Resend cooldown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const { setupToken, verifiedUsername } = useVerifyLink({
    verifyToken, setStep, setError, setLoading,
  });
  const passwordForm = useSetPassword({
    setupToken, loading, setStep, setError, setLoading, completeRegistration,
  });

  async function handleResend() {
    // One request per press: the cooldown only starts once the server has answered.
    if (resending || resendCooldown > 0) return;
    setResending(true);
    setError('');
    try {
      await resendVerification(email);
      setResendCooldown(60);
    } catch (err) {
      if (err?.response?.status === 429) {
        setResendCooldown(60);
        setError('Too many requests. Please wait before trying again.');
      } else {
        setError(err?.response?.data?.error ?? 'Failed to resend. Please try again.');
      }
    } finally {
      setResending(false);
    }
  }

  // After HOME (saved or skipped): ask the server whether there is anything to choose. Skipped silently
  // when enforcement is off, the account is Pro or Admin, or the read fails: a reader is never held at
  // registration for a step that cannot be shown. The pre-selection is the server's suggestion (nearest
  // to home) and is recalculated on a return from Back unless the reader has already edited it.
  async function continueAfterHome() {
    // The caller (PostcodeCapture) awaits this, so HOME's buttons stay held for the read; a read that
    // fails or takes longer than the timeout is "nothing to choose", never a reader stuck on HOME.
    const state = await readSubRegionsWithin(SUB_REGION_READ_MS);
    if (!pickerApplies(state)) {
      setStep(STEPS.SUCCESS);
      return;
    }
    setSubState(state);
    if (!subEditedRef.current) {
      setSubSelected(state.picks.length > 0 ? state.picks.map((p) => p.areaId) : state.suggested);
    }
    setSubError('');
    setStep(STEPS.SUB_REGIONS);
  }

  async function handleSubRegionsContinue() {
    setSubError('');
    setSubBusy(true);
    try {
      await persistSubRegions(subSelected);
      setStep(STEPS.SUCCESS);
    } catch (err) {
      setSubError(apiErrorMessage(err, SAVE_FAILED));
    } finally {
      setSubBusy(false);
    }
  }

  // "Skip for now" IS the reader's dismissal of the postcode prompt. Suppressed first, in memory, so
  // a PUT that fails cannot bring the prompt overlay back over the Welcome or the app this session
  // (the server flag stays due and the next page load asks again — the safe direction); then the
  // dismissal is recorded, a failure ignored, and the Welcome shows.
  async function handleSkipHome() {
    suppressPostcodePrompt();
    try {
      await markPostcodePromptDismissed();
    } catch {
      // The reader is signed in and skipping; nothing here is worth stopping them for.
    }
    await continueAfterHome();
  }

  // Clear the verification token from the URL, and end the pending registration two seconds after the
  // Welcome shows. The gate then mounts the app on the session that is already stored — no reload.
  useEffect(() => {
    if (step === STEPS.SUCCESS) {
      window.history.replaceState({}, '', window.location.pathname);
      const timer = setTimeout(finishRegistration, 2000);
      return () => clearTimeout(timer);
    }
  }, [step, finishRegistration]);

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
          <div className="card flex flex-col gap-4" data-testid="check-email">
            <AuthHeading>Check your email</AuthHeading>
            <p className="text-sm text-ink-2">
              We&apos;ve sent a verification link to <strong className="text-ink">{email}</strong>
            </p>
            <p className="text-xs text-ink-2">
              Click the link in the email to verify your address and complete registration.
            </p>

            {error && (
              <p className="text-xs text-danger" role="alert" data-testid="resend-error">{error}</p>
            )}

            <button
              type="button"
              className={`btn-secondary text-xs ${BUSY_BUTTON_SECONDARY}`}
              onClick={handleResend}
              aria-disabled={resending || resendCooldown > 0 || undefined}
              // The visible count changes every second and the button keeps focus: a steady name, so that a
              // screen reader is not told it sixty times.
              aria-label={resendCooldown > 0 ? 'Resend in a moment' : undefined}
              data-testid="resend-button"
            >
              {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend verification email'}
            </button>

            <button
              type="button"
              className="text-xs text-ink-2 hover:text-ink"
              onClick={onBackToLogin}
            >
              Back to sign in
            </button>
          </div>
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
          <div className="card" data-testid="home-step">
            <PostcodeCapture
              heading="Where's home?"
              sub="Your postcode sets the sunrise and sunset times shown at the top of the app."
              primaryLabel="Save and continue"
              secondaryLabel="Skip for now"
              onSaved={continueAfterHome}
              onSkip={handleSkipHome}
              // A component prop, not the DOM attribute: PostcodeCapture honours it only under a fine pointer
              // (plan §5 #10), which is the very hazard the rule exists for.
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus
              testIdPrefix="home"
            />
          </div>
        )}

        {/* SUB_REGIONS step — only when enforcement is on and the account picks (skipped otherwise) */}
        {step === STEPS.SUB_REGIONS && subState && (
          <SubRegionStepCard
            state={subState}
            selected={subSelected}
            onChange={(ids) => { subEditedRef.current = true; setSubSelected(ids); }}
            kicker={SUB_REGIONS_KICKER}
            sub={`Pick up to ${subState.limit} areas. You'll see forecast ratings for every location inside them.`}
            onContinue={handleSubRegionsContinue}
            onBack={() => setStep(STEPS.HOME)}
            error={subError}
            busy={subBusy}
            testIdPrefix="sub-regions-step"
          />
        )}

        {/* WAITLIST step */}
        {step === STEPS.WAITLIST && (
          <WaitlistStep waitlist={waitlist} error={error} loading={loading} onBackToLogin={onBackToLogin} />
        )}

        {/* SUCCESS step */}
        {step === STEPS.SUCCESS && (
          <div className="card flex flex-col gap-4" data-testid="success-step">
            <AuthHeading>Welcome to PhotoCast!</AuthHeading>
            <p className="text-xs text-ink-2 animate-pulse">Redirecting…</p>
          </div>
        )}

    </AuthShell>
  );
}

RegisterPage.propTypes = {
  verifyToken: PropTypes.string,
  inviteToken: PropTypes.string,
  onBackToLogin: PropTypes.func.isRequired,
};
