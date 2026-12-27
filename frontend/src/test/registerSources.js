import { readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The files the registration source scans read, as paths relative to `src/test`: the page, everything
 * under `components/register/` at any depth (a new file there joins by itself), and the hooks and util
 * split out of the page, which are listed by hand: add a new one here.
 */
const HOOKS_AND_UTILS = [
  '../hooks/useRegisterForm.js',
  '../hooks/useRegisterSubRegions.js',
  '../hooks/useResendCooldown.js',
  '../hooks/useSetPassword.js',
  '../hooks/useTurnstileSlot.js',
  '../hooks/useVerifyLink.js',
  '../hooks/useWaitlistForm.js',
  '../hooks/useWelcome.js',
  '../utils/passwordChecks.js',
  '../utils/registerSteps.js',
];

// Built from this file's own path: Vite rewrites `new URL(…, import.meta.url)` in a module that is not a test.
const folder = resolve(dirname(fileURLToPath(import.meta.url)), '../components/register');

export const REGISTER_FOLDER = readdirSync(folder, { recursive: true })
  .filter((file) => /\.jsx?$/.test(file))
  .map((file) => `../components/register/${file}`);

export const REGISTER_SOURCES = [
  '../components/RegisterPage.jsx', ...REGISTER_FOLDER, ...HOOKS_AND_UTILS,
];
