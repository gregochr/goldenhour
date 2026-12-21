import React from 'react';

/**
 * The notice shown while the backend's health stream reports DOWN. Its root is the banner `<div>` itself, so the
 * app's banner block is unchanged by the extraction (shell-app-split-plan.md A2); the inline `style` is verbatim.
 *
 * @returns {React.ReactElement} the banner
 */
export default function BackendDownBanner() {
  return (
    <div
      className="bg-danger/15 border-b border-danger py-3"
      data-testid="backend-down-banner"
      style={{ width: '100%', boxSizing: 'border-box', overflow: 'hidden' }}
    >
      <p className="max-w-4xl mx-auto px-4 text-sm text-danger-2 text-center">
        Service is temporarily unavailable. Data shown may be stale.
      </p>
    </div>
  );
}
