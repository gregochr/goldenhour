import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './fonts.js';
import './index.css';
import { takeLinkToken } from './utils/oneTimeLinkToken.js';
import { takeInviteToken } from './utils/inviteLinkToken.js';
import { initAppearance } from './utils/appearance.js';

// Lift a one-time link token out of the address before any component (or its effects) runs.
// AuthGate's initialiser would strip too; this is belt and braces so the address is clean before ANY
// component effect (e.g. RegisterPage's verify POST) runs. Not covered by tests by design.
takeLinkToken();
// A waitlist invitation (`/register#invite=`) is lifted the same way, into memory, before React renders.
takeInviteToken();
// The appearance store writes data-theme and the theme-color meta before the first render (the inline boot script in
// index.html has already painted the first frame; this makes a blocked script end right).
initAppearance();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
