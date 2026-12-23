import React, { useCallback, useEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useAuth } from '../context/AuthContext.jsx';
import { register, resendVerification, verifyEmail, setPasswordForNewUser, submitWaitlist } from '../api/authApi.js';
import TurnstileWidget from './TurnstileWidget.jsx';
import AuthShell from './auth/AuthShell.jsx';
import AuthHeading from './auth/AuthHeading.jsx';
import PasswordInput from './auth/PasswordInput.jsx';
import PasswordChecklist from './auth/PasswordChecklist.jsx';
import PostcodeCapture from './auth/PostcodeCapture.jsx';
import { markPostcodePromptDismissed } from '../api/settingsApi.js';
import { getSubRegions } from '../api/subRegionApi.js';
import SubRegionStepCard from './subregions/SubRegionStepCard.jsx';
import { persistSubRegions } from '../utils/subRegionSave.js';
import { pickerApplies, SAVE_FAILED } from '../utils/subRegionCopy.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { BUSY_BUTTON, BUSY_BUTTON_SECONDARY } from '../utils/busyButton.js';
const STEPS = { REGISTER: 'REGISTER', CHECK_EMAIL: 'CHECK_EMAIL', VERIFY: 'VERIFY', SET_PASSWORD: 'SET_PASSWORD', HOME: 'HOME', SUB_REGIONS: 'SUB_REGIONS', SUCCESS: 'SUCCESS', WAITLIST: 'WAITLIST' };

/**
 * The steps a reader counts through when the sub-region step is shown, in order: the registration form,
 * the emailed link, the password, home, sub-regions, the welcome. The step skips itself (flag off, or a
 * Pro or Admin default role), and when it is shown it is always the fifth of these six, so the kicker is
 * read off this list rather than typed.
 */
const SUB_REGION_FLOW = ['REGISTER', 'VERIFY_EMAIL', 'SET_PASSWORD', 'HOME', 'SUB_REGIONS', 'WELCOME'];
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

const SUB_REGIONS_KICKER = `Step ${SUB_REGION_FLOW.indexOf('SUB_REGIONS') + 1} of ${SUB_REGION_FLOW.length}`;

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
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // The ROTATED setup token returned by verify, not the emailed link and not the user id, identifies the
  // account when the password is set. React state only: never storage, never the URL.
  const [setupToken, setSetupToken] = useState(null);
  // The verified account's name, for a password manager to file the new password under. Null from a server that
  // does not send it.
  const [verifiedUsername, setVerifiedUsername] = useState(null);
  // True once a verify has succeeded. StrictMode fires the verify effect twice in dev (a double click can
  // in prod): the second call loses the server's compare-and-set and fails with "already used", which
  // must not overwrite the password step the first one opened.
  const verifiedRef = useRef(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  // Marketing consent is an active opt-in (UK PECR/GDPR): unticked until the reader ticks it.
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  // The Turnstile script never loaded (blocked, or the domain is not whitelisted). Unlike sign-in,
  // registration has NO server-side fallback (login-registration plan §4 #1): the form says so and
  // the submit cannot send (`disabled`, or held after a refusal).
  const [turnstileLoadFailed, setTurnstileLoadFailed] = useState(false);
  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [waitlistSubmitted, setWaitlistSubmitted] = useState(false);
  // The waitlist step has its OWN Turnstile: the register step's token is spent by the failed register
  // call, and the two widgets are never mounted together. Strict like registration: no token, no submit.
  const [waitlistTurnstileToken, setWaitlistTurnstileToken] = useState('');
  const [waitlistTurnstileResetKey, setWaitlistTurnstileResetKey] = useState(0);
  const [waitlistTurnstileLoadFailed, setWaitlistTurnstileLoadFailed] = useState(false);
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

  // Auto-verify when verifyToken is provided
  const handleVerify = useCallback(async (token) => {
    setStep(STEPS.VERIFY);
    setLoading(true);
    setError('');
    try {
      const data = await verifyEmail(token);
      verifiedRef.current = true;
      setSetupToken(data?.setupToken ?? null);
      setVerifiedUsername(data?.username ?? null);
      setError('');
      setStep(STEPS.SET_PASSWORD);
    } catch (err) {
      if (verifiedRef.current) return; // a late failure of a duplicate verify, after SET_PASSWORD opened
      setError(err?.response?.data?.error ?? 'Verification failed. The link may be invalid or expired.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (verifyToken) {
      (async () => {
        await handleVerify(verifyToken);
      })();
    }
  }, [verifyToken, handleVerify]);

  const usernamePattern = /^[a-zA-Z0-9_-]{3,30}$/;
  const usernameValid = usernamePattern.test(username);
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const emailValid = emailPattern.test(email);

  async function handleRegister(event) {
    event.preventDefault();
    // A held button (see `registerHeld`) still submits: refused here, so the server's reason stays on screen.
    if (registerHeld) return;
    if (!emailValid) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!usernameValid) {
      setError('Username must be 3-30 characters: letters, numbers, hyphens, or underscores.');
      return;
    }
    if (!turnstileToken) {
      setError('Please complete the verification challenge.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await register(username, email, turnstileToken, marketingOptIn, termsAccepted, inviteToken);
      setStep(STEPS.CHECK_EMAIL);
    } catch (err) {
      if (err?.response?.status === 403) {
        setWaitlistEmail(email);
        setWaitlistTurnstileToken('');
        setStep(STEPS.WAITLIST);
      } else {
        setError(err?.response?.data?.error ?? 'Registration failed. Please try again.');
        setTurnstileToken('');
        setTurnstileResetKey((k) => k + 1);
      }
    } finally {
      setLoading(false);
    }
  }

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

  const checks = [
    { label: 'At least 8 characters', ok: password.length >= 8 },
    { label: 'One uppercase letter', ok: /[A-Z]/.test(password) },
    { label: 'One lowercase letter', ok: /[a-z]/.test(password) },
    { label: 'One number', ok: /[0-9]/.test(password) },
    { label: 'One special character', ok: /[^A-Za-z0-9]/.test(password) },
    { label: 'Passwords match', ok: confirmPassword.length > 0 && password === confirmPassword },
  ];
  const allPassed = checks.every((c) => c.ok);
  // A button the reader has just pressed is never made `disabled` under them (utils/busyButton.js): it is held with
  // `aria-disabled` while its request is out, and after a refusal while the fresh challenge is still being solved.
  const registerHeld = loading || (!!error && !turnstileToken);
  const waitlistHeld = loading || (!!error && !waitlistTurnstileToken);

  async function handleSetPassword(event) {
    event.preventDefault();
    if (loading || !allPassed) return;
    setError('');
    setLoading(true);
    try {
      const data = await setPasswordForNewUser(setupToken, password);
      completeRegistration(data);
      setStep(STEPS.HOME);
    } catch (err) {
      setError(err?.response?.data?.error ?? 'Failed to set password. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleWaitlistSubmit(event) {
    event.preventDefault();
    if (loading || !waitlistTurnstileToken) return;
    setError('');
    setLoading(true);
    try {
      await submitWaitlist(waitlistEmail, waitlistTurnstileToken);
      setWaitlistSubmitted(true);
    } catch (err) {
      setError(err?.response?.data?.error ?? 'Something went wrong. Please try again.');
      setWaitlistTurnstileToken('');
      setWaitlistTurnstileResetKey((k) => k + 1);
    } finally {
      setLoading(false);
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
          <form onSubmit={handleRegister} className="card flex flex-col gap-4" data-testid="register-form">
            <AuthHeading>Create an account</AuthHeading>

            <div>
              <label className="block text-xs text-ink-2 mb-1" htmlFor="reg-email">Email</label>
              <input
                id="reg-email"
                type="email"
                data-testid="reg-email"
                autoComplete="email"
                aria-describedby="reg-email-hint"
                className={`field ${email.length > 0 && !emailValid ? 'field-error' : ''}`}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                readOnly={loading}
                required
              />
              <p
                id="reg-email-hint"
                className={`text-xs mt-1 ${email.length > 0 && !emailValid ? 'text-danger' : 'text-ink-2'}`}
              >
                {email.length > 0 && !emailValid
                  ? 'Please enter a valid email address'
                  : "We'll send a link to confirm it."}
              </p>
            </div>

            <div>
              <label className="block text-xs text-ink-2 mb-1" htmlFor="reg-username">Username</label>
              <input
                id="reg-username"
                type="text"
                data-testid="reg-username"
                autoComplete="username"
                aria-describedby="reg-username-hint"
                className={`field ${username.length > 0 && !usernameValid ? 'field-error' : ''}`}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                readOnly={loading}
                required
              />
              <p
                id="reg-username-hint"
                className={`text-xs mt-1 ${username.length > 0 && !usernameValid ? 'text-danger' : 'text-ink-2'}`}
              >
                3–30 letters, numbers, - or _
              </p>
            </div>

            <label className="flex items-start gap-2 cursor-pointer text-xs text-ink-2">
              <input
                type="checkbox"
                data-testid="reg-terms-accepted"
                checked={termsAccepted}
                onChange={(e) => { if (!loading) setTermsAccepted(e.target.checked); }}
                aria-disabled={loading || undefined}
                className="mt-0.5 accent-on aria-disabled:opacity-40"
              />
              {/* All three `{' '}`s in this span are LOAD-BEARING in a browser: the text and both
                  links are plain inline content, so removing any one glues two words in the
                  checkbox's accessible name ("…Conditions andPrivacy Policy") — measured for one
                  on 2026-09-11 and for all three on 2026-09-14, confirmed against Chromium's
                  native accessibility tree. */}
              <span>
                I agree to the{' '}
                <a href="https://photocast.online/terms.html" target="_blank" rel="noopener noreferrer" className="text-on underline underline-offset-2 hover:decoration-2">
                  Terms &amp; Conditions
                </a>{' '}
                and{' '}
                <a href="https://photocast.online/privacy.html" target="_blank" rel="noopener noreferrer" className="text-on underline underline-offset-2 hover:decoration-2">
                  Privacy Policy
                </a>
              </span>
            </label>

            <label className="flex items-start gap-2 cursor-pointer text-xs text-ink-2">
              <input
                type="checkbox"
                data-testid="reg-marketing-opt-in"
                checked={marketingOptIn}
                onChange={(e) => { if (!loading) setMarketingOptIn(e.target.checked); }}
                aria-disabled={loading || undefined}
                className="mt-0.5 accent-on aria-disabled:opacity-40"
              />
              <span>Send me occasional emails about new features and photography tips</span>
            </label>

            {!turnstileLoadFailed && (
              <TurnstileWidget
                key={`reg-${turnstileResetKey}`}
                onVerify={(token) => setTurnstileToken(token)}
                onExpire={() => setTurnstileToken('')}
                onLoadFail={() => setTurnstileLoadFailed(true)}
              />
            )}
            {turnstileLoadFailed && (
              <p className="text-xs text-ink-2" role="status" data-testid="turnstile-unavailable">
                Security check couldn&apos;t load. Try another browser, or turn off your ad-blocker for this page.
              </p>
            )}

            {error && (
              <p className="text-xs text-danger" role="alert" data-testid="reg-error">{error}</p>
            )}

            <button
              type="submit"
              data-testid="reg-submit"
              className={`btn-primary ${BUSY_BUTTON}`}
              disabled={!termsAccepted || (!registerHeld && !turnstileToken)}
              aria-disabled={registerHeld || undefined}
              aria-describedby={termsAccepted ? undefined : 'reg-terms-hint'}
            >
              {loading ? 'Creating account…' : 'Create account'}
            </button>
            {!termsAccepted && (
              <p
                id="reg-terms-hint"
                className="text-xs text-ink-2 text-center -mt-2"
                data-testid="reg-terms-hint"
              >
                Agree to the terms to continue
              </p>
            )}

            <div className="text-center">
              <button
                type="button"
                className="text-xs text-ink-2 hover:text-ink"
                onClick={onBackToLogin}
                data-testid="reg-back-to-login"
              >
                Already have an account? Sign in
              </button>
            </div>

          </form>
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
          <div className="card flex flex-col gap-4" data-testid="verify-step">
            {loading && (
              <p className="text-sm text-ink-2 animate-pulse">Verifying your email…</p>
            )}
            {!loading && error && (
              <>
                <AuthHeading>Verification failed</AuthHeading>
                <p className="text-xs text-ink-2" data-testid="verify-error">{error}</p>
                <button
                  type="button"
                  className="text-xs text-ink-2 hover:text-ink underline"
                  onClick={onBackToLogin}
                >
                  Request a new verification email
                </button>
              </>
            )}
          </div>
        )}

        {/* SET_PASSWORD step */}
        {step === STEPS.SET_PASSWORD && (
          <form onSubmit={handleSetPassword} className="card flex flex-col gap-4" data-testid="set-password-form">
            <div>
              <AuthHeading>Set your password</AuthHeading>
              <p className="text-xs text-ink-2 mt-1">
                Your email has been verified. Choose a password to complete registration.
              </p>
            </div>

            {/* The standard pattern for password managers: present in the form and filled, but not on screen, not
                in the tab order and not announced. `display: none` or `hidden` would be skipped by some. */}
            {verifiedUsername && (
              <input
                type="text"
                name="username"
                autoComplete="username"
                value={verifiedUsername}
                readOnly
                tabIndex={-1}
                aria-hidden="true"
                className="sr-only"
                data-testid="sp-username"
              />
            )}

            <div>
              <label className="block text-xs text-ink-2 mb-1" htmlFor="sp-password">Password</label>
              <PasswordInput
                id="sp-password"
                testId="sp-password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                readOnly={loading}
              />
            </div>

            <div>
              <label className="block text-xs text-ink-2 mb-1" htmlFor="sp-confirm">Confirm password</label>
              <PasswordInput
                id="sp-confirm"
                testId="sp-confirm"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                readOnly={loading}
              />
            </div>

            <PasswordChecklist checks={checks} testId="sp-checklist" />

            {error && (
              <p className="text-xs text-danger" role="alert" data-testid="sp-error">{error}</p>
            )}

            <button
              type="submit"
              data-testid="sp-submit"
              className={`btn-primary ${BUSY_BUTTON}`}
              disabled={!loading && !allPassed}
              aria-disabled={loading || undefined}
            >
              {loading ? 'Setting up…' : 'Complete registration'}
            </button>
          </form>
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
          <div className="card flex flex-col gap-4" data-testid="waitlist-step">
            {!waitlistSubmitted ? (
              <form onSubmit={handleWaitlistSubmit} className="flex flex-col gap-4">
                <AuthHeading>Early access is full</AuthHeading>
                <p className="text-xs text-ink-2">
                  We&apos;re currently at capacity. Leave your email and we&apos;ll email you an invitation when a
                  place opens.
                </p>
                <div>
                  <label className="block text-xs text-ink-2 mb-1" htmlFor="waitlist-email">Email</label>
                  <input
                    id="waitlist-email"
                    type="email"
                    data-testid="waitlist-email"
                    autoComplete="email"
                    className="field"
                    value={waitlistEmail}
                    onChange={(e) => setWaitlistEmail(e.target.value)}
                    placeholder="you@example.com"
                    readOnly={loading}
                    required
                  />
                </div>
                {!waitlistTurnstileLoadFailed && (
                  <TurnstileWidget
                    key={`wait-${waitlistTurnstileResetKey}`}
                    onVerify={(token) => setWaitlistTurnstileToken(token)}
                    onExpire={() => setWaitlistTurnstileToken('')}
                    onLoadFail={() => setWaitlistTurnstileLoadFailed(true)}
                  />
                )}
                {waitlistTurnstileLoadFailed && (
                  <p className="text-xs text-ink-2" role="status" data-testid="waitlist-turnstile-unavailable">
                    Security check couldn&apos;t load. Try another browser, or turn off your ad-blocker for this page.
                  </p>
                )}
                {error && (
                  <p className="text-xs text-danger" role="alert" data-testid="waitlist-error">{error}</p>
                )}
                <button
                  type="submit"
                  className={`btn-primary ${BUSY_BUTTON}`}
                  data-testid="waitlist-submit"
                  disabled={!waitlistHeld && !waitlistTurnstileToken}
                  aria-disabled={waitlistHeld || undefined}
                >
                  {loading ? 'Submitting…' : 'Notify me'}
                </button>
              </form>
            ) : (
              <>
                <AuthHeading>You&apos;re on the list</AuthHeading>
                <p className="text-xs text-ink-2" data-testid="waitlist-success">
                  We&apos;ll email you an invitation when a place opens.
                </p>
              </>
            )}
            <button
              type="button"
              className="text-xs text-ink-2 hover:text-ink"
              onClick={onBackToLogin}
            >
              Back to sign in
            </button>
          </div>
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
