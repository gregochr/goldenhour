import React from 'react';
import PropTypes from 'prop-types';
import useBackLayer from '../hooks/useBackLayer.js';
import DialogFallback from './shared/DialogFallback.jsx';

/**
 * Stand-in for the settings dialog while its chunk loads: a {@link DialogFallback}, which says why.
 *
 * <p>It is a Back layer too (`back-closes-dialogs-plan.md`): a reader who presses Back while the chunk
 * loads closes Settings, as they will once it has arrived. The real dialog mounts in the commit this
 * leaves in, so it takes over this layer's history entry (a same-depth swap) rather than pushing another.
 *
 * @param {object} props
 * @param {function(): void} props.onBack what Back and Escape do: close Settings
 */
export default function SettingsFallback({ onBack }) {
  useBackLayer({ open: true, onBack });
  return <DialogFallback label="Settings" onClose={onBack} data-testid="settings-fallback" />;
}

SettingsFallback.propTypes = { onBack: PropTypes.func.isRequired };
