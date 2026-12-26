import PropTypes from 'prop-types';
import CloseButton from './CloseButton.jsx';

export const noticeShape = PropTypes.shape({
  key: PropTypes.string.isRequired,
  about: PropTypes.string.isRequired,
  message: PropTypes.string.isRequired,
  onDismiss: PropTypes.func.isRequired,
  /** Already announced once: shown, but not as an alert. */
  quiet: PropTypes.bool,
});

/** Somewhere sensible for focus when the last notice goes: the first heading still on screen after them. */
function fallbackFor(box) {
  const around = box.parentElement;
  const heading = [...around.querySelectorAll('h2')].find((node) => !node.closest('[hidden], [inert]'));
  const target = heading ?? around;
  if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
  return target;
}

/** Moves focus to the next notice's button, the one before, or the heading, then drops the notice. */
function dismiss(button, notice) {
  const box = button.closest('[data-notices]');
  const buttons = [...box.querySelectorAll('button')];
  const at = buttons.indexOf(button);
  const next = buttons[at + 1] ?? buttons[at - 1] ?? fallbackFor(box);
  next.focus({ preventScroll: true });
  notice.onDismiss();
}

/**
 * Refusals that no panel or form of their own is left to show. Each is its own alert, so a new one is announced alone,
 * and has its own Dismiss. A {@code quiet} one is not an alert.
 */
export default function Notices({ notices, testId, className = '', ref = undefined }) {
  if (notices.length === 0) return null;
  return (
    <div ref={ref} data-notices="" className={`flex flex-col gap-2 ${className}`.trim()}>
      {notices.map((notice) => (
        <div key={notice.key} className="flex shrink-0 items-start gap-3 rounded-lg border border-danger bg-[color-mix(in_srgb,var(--color-danger)_10%,var(--color-surface))] p-4">
          <p role={notice.quiet ? undefined : 'alert'} className="min-w-0 flex-1 break-words text-sm text-danger" data-testid={testId}>
            {notice.message}
          </p>
          <CloseButton
            size="s"
            target="44"
            escape={false}
            label={`Dismiss the message about ${notice.about}`}
            testId={`${testId}-dismiss`}
            onClick={(event) => dismiss(event.currentTarget, notice)}
          />
        </div>
      ))}
    </div>
  );
}

Notices.propTypes = {
  notices: PropTypes.arrayOf(noticeShape).isRequired,
  testId: PropTypes.string.isRequired,
  className: PropTypes.string,
  /** The stack itself, for a caller that pins it and has to measure it. */
  ref: PropTypes.func,
};
