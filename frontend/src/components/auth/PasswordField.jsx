import React from 'react';
import PropTypes from 'prop-types';
import PasswordInput from './PasswordInput.jsx';

/**
 * A labelled password field: the label and the {@link PasswordInput} it names. Every prop but
 * {@code label} is the input's.
 */
export default function PasswordField({
  id, label, testId, value, onChange, autoComplete, eyeLabel = undefined, disabled = false, readOnly = false,
}) {
  return (
    <div>
      <label className="block text-xs text-ink-2 mb-1" htmlFor={id}>{label}</label>
      <PasswordInput
        id={id}
        testId={testId}
        autoComplete={autoComplete}
        eyeLabel={eyeLabel}
        value={value}
        onChange={onChange}
        disabled={disabled}
        readOnly={readOnly}
      />
    </div>
  );
}

PasswordField.propTypes = {
  id: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  testId: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
  autoComplete: PropTypes.string.isRequired,
  eyeLabel: PropTypes.string,
  disabled: PropTypes.bool,
  readOnly: PropTypes.bool,
};
