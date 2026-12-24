import { readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The files the Settings source scans read, as paths relative to `src/test`: the dialog, everything
 * under `components/settings/` at any depth (a new file there joins by itself), and the hooks and
 * util split out of the dialog, which are listed by hand: add a new one here.
 */
const HOOKS_AND_UTILS = [
  '../hooks/useFocusLanding.js',
  '../hooks/useHomeLocation.js',
  '../hooks/useHomeRecord.js',
  '../hooks/useSettingsRead.js',
  '../hooks/useMarketingConsent.js',
  '../hooks/useAccountDeletion.js',
  '../hooks/useDriveTimeRefresh.js',
  '../hooks/useMinuteClock.js',
  '../hooks/useLocalRadius.js',
  '../utils/settingsLanding.js',
];

// Built from this file's own path: Vite rewrites `new URL(…, import.meta.url)` in a module that is not a test.
const folder = resolve(dirname(fileURLToPath(import.meta.url)), '../components/settings');

export const SETTINGS_FOLDER = readdirSync(folder, { recursive: true })
  .filter((file) => /\.jsx?$/.test(file))
  .map((file) => `../components/settings/${file}`);

export const SETTINGS_SOURCES = [
  '../components/UserSettingsModal.jsx', ...SETTINGS_FOLDER, ...HOOKS_AND_UTILS,
];
