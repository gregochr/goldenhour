import { useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import TopicIcon from './TopicIcon.jsx';

const OPTIONS = ['sun', 'night'];
const EVENT_ICONS = ['AURORA', 'METEOR', 'NLC'];

/** The segment's glyph: the sun, the night's event (the hot-topic icons), or a moon on a plain night. */
function OptionIcon({ option, kind }) {
  if (option === 'night' && EVENT_ICONS.includes(kind)) {
    return <TopicIcon type={kind} className="wf-topic-ico wf-sun-night-ico" />;
  }
  return (
    <svg className="wf-sun-night-ico" aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none"
      stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {option === 'sun' ? (
        <>
          <circle cx="8" cy="8" r="3" />
          <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" />
        </>
      ) : <path d="M13 9.6A5.6 5.6 0 0 1 6.4 3a5.6 5.6 0 1 0 6.6 6.6Z" />}
    </svg>
  );
}

OptionIcon.propTypes = { option: PropTypes.oneOf(OPTIONS).isRequired, kind: PropTypes.string };

/**
 * The Sun / Night switch (night-nav-plan.md "Navigation"): a radio group of two inside the window control, the arrow
 * keys moving between them. The Night segment names the night's event; at the narrowest widths the name is dropped
 * from the drawing and stays in the accessible name.
 */
export default function SunNightSwitch({
  mode, onChange, nightLabel = 'Night', nightName = 'Night', nightKind = null, unmountFocusRef = null,
}) {
  const rootRef = useRef(null);
  // The switch can leave while it holds focus (the arrows go to Sun for a reader Night is otherwise not offered
  // to). The layout cleanup runs with the node still in the page, so focus moves to the named control.
  useLayoutEffect(() => {
    const root = rootRef.current;
    // Read at cleanup, not now: the named control may not be drawn yet when this effect runs.
    const target = unmountFocusRef;
    return () => {
      if (root?.contains(document.activeElement)) target?.current?.focus();
    };
  }, [unmountFocusRef]);
  function onKeyDown(event) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const next = mode === 'sun' ? 'night' : 'sun';
    onChange(next);
    event.currentTarget.parentElement?.querySelector(`[data-option="${next}"]`)?.focus();
  }
  // "Night · Aurora": the word always drawn, the event after it.
  const eventWords = nightLabel.startsWith('Night') ? nightLabel.slice('Night'.length) : '';
  return (
    <div
      ref={rootRef}
      className="wf-seg wf-sun-night"
      role="radiogroup"
      aria-label="Sun or night"
      data-testid="sun-night-switch"
      data-night={nightKind ?? undefined}
    >
      {OPTIONS.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          data-testid="sun-night-option"
          data-option={option}
          aria-checked={mode === option}
          aria-label={option === 'night' ? nightName : undefined}
          tabIndex={mode === option ? 0 : -1}
          className={`wf-seg-btn${mode === option ? ' on' : ''}`}
          onClick={() => onChange(option)}
          onKeyDown={onKeyDown}
        >
          <OptionIcon option={option} kind={nightKind} />
          {option === 'sun' ? 'Sun' : (
            <span className="wf-sun-night-words">
              Night
              {eventWords && <span className="wf-sun-night-event">{eventWords}</span>}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

SunNightSwitch.propTypes = {
  mode: PropTypes.oneOf(OPTIONS).isRequired,
  onChange: PropTypes.func.isRequired,
  nightLabel: PropTypes.string,
  nightName: PropTypes.string,
  nightKind: PropTypes.string,
  unmountFocusRef: PropTypes.shape({ current: PropTypes.any }),
};
