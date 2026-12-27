import { ukDateStr } from './mapDates.js';

/**
 * Whether Ask is shown, and whether typed questions are on, from what the server has said
 * ({@code context/AskContext.jsx}'s {@code availability} and {@code typedDisabled}; their meanings are on
 * {@code AskContextValue}).
 *
 * @param {object} said
 * @param {boolean} said.serverOff a POST was 404: Ask is switched off
 * @param {object} said.allowance {@code useAskAllowance}'s value
 * @param {?{date: string}} said.blocked the UK day a "no typed questions today" refusal came on
 * @param {boolean} said.isPro PRO_USER or ADMIN
 * @returns {{availability: 'pending'|'on'|'off'|'down'|'locked', typedDisabled: boolean}}
 */
export default function askAvailability({
  serverOff, allowance, blocked, isPro,
}) {
  const blockedToday = blocked !== null && blocked.date === ukDateStr();
  let availability = 'on';
  if (serverOff || allowance.enabled === false) availability = 'off';
  else if (!allowance.loaded) availability = allowance.status === 'failed' ? 'down' : 'pending';
  // A reader who is not PRO or ADMIN sees Ask locked wherever it would otherwise be on (or down) —
  // never while pending (a flash on a flag-off server is the failure) and never over off.
  if (!isPro && (availability === 'on' || availability === 'down')) availability = 'locked';

  // Off whenever Ask is not known to be on — so a field reading only this is disabled while the
  // server has not answered, and when it cannot be reached, not just when the allowance is spent.
  const typedDisabled = availability !== 'on'
    || blockedToday
    || allowance.typedAvailable === false
    || (allowance.loaded && allowance.left <= 0);

  return { availability, typedDisabled };
}
