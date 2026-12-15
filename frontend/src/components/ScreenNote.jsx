import PropTypes from 'prop-types';
import CloseButton from './shared/CloseButton.jsx';

/**
 * A one-line, dismissible note under a view's header (`docs/engineering/one-screen-plan.md` D4): "That sunrise has
 * passed", "Not forecast yet". It states a fact about what the reader asked for and goes away when dismissed.
 *
 * <p>A polite status region so the line is read when it arrives with the view; the dismiss button names itself. Whoever mounts it moves focus off the button before it unmounts.
 *
 * @param {object} props
 * @param {string} props.text the sentence
 * @param {function(): void} props.onDismiss removes the note
 */
export default function ScreenNote({ text, onDismiss }) {
  return (
    <div role="status" data-testid="screen-note" className="wf-screen-note tabular-nums">
      <span>{text}</span>
      <CloseButton size="s" label="Dismiss this note" onClick={onDismiss} testId="screen-note-dismiss" />
    </div>
  );
}

ScreenNote.propTypes = {
  text: PropTypes.string.isRequired,
  onDismiss: PropTypes.func.isRequired,
};
