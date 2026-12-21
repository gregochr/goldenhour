import React from 'react';
import PropTypes from 'prop-types';

/**
 * The pane's status line: the loading sentence (with its slow clause) or the "No forecast to show." one.
 *
 * @param {object} props
 * @param {boolean} props.loading whether the briefing is in flight
 * @param {boolean} props.empty whether the pane has no items to show
 * @param {boolean} props.pendingSlow whether the first load has run longer than usual
 */
export default function PaneStatus({ loading, empty, pendingSlow }) {
  /* ⚠️ The WRAPPER is always mounted and carries `role="status"`; the line inside is what
      comes and goes — the same shape `WindowFirstComingUp`'s own status wrapper uses, and
      for the identical reason (`docs/engineering/window-first-redesign-plan.md` §5f):
      a live region inserted in the same commit as the CONTENT IT THEN CHANGES TO is
      unreliably announced — the wrapper has to already be on screen before the pending→slow
      and pending→settled TRANSITIONS it exists to announce. Before this wrapper existed, the
      pane rendered NOTHING at all while `loading` was true and nothing had arrived yet — no
      matrix, no count line, no sentence here — which is what made the 2026-09-30
      slow-briefing incident (a `GET /api/briefing` request that never completed in
      production, fixed in #957) read as a blank pane rather than a pane still working.

      `wf-pane-status` cancels the `.wf-body` flex gap (index.css, beside the `.wf-body` rule)
      when this wrapper is empty — i.e. whenever there ARE cards, which is what every reader
      sees almost all the time — so the matrix is not followed by a stray 10px gap from an
      always-mounted but usually empty node. */
  return (
    <div role="status" data-testid="window-first-pane-status" className="wf-pane-status">
      {loading && empty && (
        <p
          data-testid="window-first-pane-pending"
          className="tabular-nums text-meta text-ink-2"
        >
          {pendingSlow
            ? 'Still loading the forecast — taking longer than usual.'
            : 'Loading the forecast…'}
        </p>
      )}

      {!loading && empty && (
        <p
          data-testid="window-first-pane-empty"
          className="tabular-nums text-meta text-ink-2"
        >
          No forecast to show.
        </p>
      )}
    </div>
  );
}

PaneStatus.propTypes = {
  // Optional only because existing test mocks of the briefing context omit it (the plan forbids editing them).
  loading: PropTypes.bool,
  empty: PropTypes.bool.isRequired,
  pendingSlow: PropTypes.bool.isRequired,
};
