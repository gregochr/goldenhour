import { useState } from 'react';

/**
 * Closing a panel that a calendar day opened puts focus back on that day (the grid, with its cursor there). The request
 * is made while rendering, as the panel closes.
 *
 * @param {boolean} panelOpen whether a panel is open
 * @returns {{focusRequest: ({iso: string, seq: number}|null), setOriginIso: (iso: (string|null)) => void}} the request
 *   for the calendar, and the day that opened the open panel (null when something else did)
 */
export default function useReturnToDay(panelOpen) {
  const [originIso, setOriginIso] = useState(null);
  const [focusRequest, setFocusRequest] = useState(null);
  const [wasPanelOpen, setWasPanelOpen] = useState(false);
  if (wasPanelOpen !== panelOpen) {
    setWasPanelOpen(panelOpen);
    if (wasPanelOpen && !panelOpen && originIso != null) {
      setFocusRequest((current) => ({ iso: originIso, seq: (current?.seq ?? 0) + 1 }));
      setOriginIso(null);
    }
  }
  return { focusRequest, setOriginIso };
}
