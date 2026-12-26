import { useState } from 'react';
import PropTypes from 'prop-types';
import { vi } from 'vitest';
import StartRunPanel, { useStartRunState } from '../components/runs/StartRunPanel.jsx';

/** The panel as RunsView holds it: the status lives above it, and the reader can close and reopen it. */
export default function StartRunView({ onRunStarted = vi.fn(), onFinished, onClose = vi.fn() }) {
  const runState = useStartRunState();
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" data-testid="toggle-panel" onClick={() => setOpen((o) => !o)}>toggle</button>
      {open && (
        <StartRunPanel runState={runState} onRunStarted={onRunStarted} onFinished={onFinished} onClose={onClose} />
      )}
    </>
  );
}

StartRunView.propTypes = {
  onRunStarted: PropTypes.func,
  onFinished: PropTypes.func.isRequired,
  onClose: PropTypes.func,
};
