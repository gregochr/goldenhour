import React, { useRef } from 'react';
import PropTypes from 'prop-types';
import Caret from './shared/Caret.jsx';
import { GuideWhy } from './guide/GuideLink.jsx';

/** What a Lite reader is told in the Drive popover: the Pro door's words (no link, no "upgrade"). */
export const DRIVE_UPSELL_BODY = 'Pro filters every window by how long you would drive from home.';

/** The popover and its catcher: the stacked segmented group, or a Lite reader's worded upsell. */
function DisclosurePop({
  id, popId, labelledBy = undefined, name, options, value, segClassName, locked, onPick, onDismiss, returnFocus,
}) {
  return (
    <>
      <div
        className="wf-lens-disc-catcher"
        data-testid={`${id}-catcher`}
        aria-hidden="true"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); onDismiss(); }}
      />
      <div
        id={popId}
        // One name per group: the segmented group carries it; only the upsell (which has no group inside) is named here.
        role={locked ? 'group' : undefined}
        aria-labelledby={locked ? labelledBy : undefined}
        aria-label={locked && !labelledBy ? name : undefined}
        className="wf-lens-disc-pop"
        data-testid={`${id}-pop`}
      >
        {locked ? (
          <>
            <p className="wf-lens-disc-upsell" data-testid="window-first-lens-upsell-body">{DRIVE_UPSELL_BODY}</p>
            <GuideWhy section="lens" returnFocus={returnFocus} />
          </>
        ) : (
          <div
            className={`wf-seg wf-lens-disc-seg${segClassName ? ` ${segClassName}` : ''}`}
            role="group"
            aria-labelledby={labelledBy}
            aria-label={labelledBy ? undefined : name}
            data-testid={id}
          >
            {options.map((option) => (
              <button
                key={option.id}
                type="button"
                data-testid={`${id}-option`}
                data-option={option.id}
                aria-pressed={option.id === value}
                className={`wf-seg-btn${option.id === value ? ' on' : ''}`}
                onClick={() => onPick(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

DisclosurePop.propTypes = {
  id: PropTypes.string.isRequired,
  popId: PropTypes.string.isRequired,
  labelledBy: PropTypes.string,
  name: PropTypes.string.isRequired,
  options: PropTypes.arrayOf(PropTypes.shape({ id: PropTypes.string, label: PropTypes.string })).isRequired,
  value: PropTypes.string.isRequired,
  segClassName: PropTypes.string.isRequired,
  locked: PropTypes.bool.isRequired,
  onPick: PropTypes.func.isRequired,
  onDismiss: PropTypes.func.isRequired,
  returnFocus: PropTypes.func.isRequired,
};

/**
 * The phone lens's one-of-N control (Fell F5d; screen-spec.md C5): a disclosure button that shows the current value and
 * opens a small non-modal popover holding the same segmented group, stacked. Phone only: the desktop and tablet bar keeps
 * its segmented controls.
 *
 * <p>A NON-MODAL popover exactly like the masthead's light ({@code MastheadToday}): {@code aria-expanded}, closed by
 * Escape, by an outside press (a transparent catcher under it, which swallows the press) and by Tab leaving it, with focus
 * returning to the button; picking a value closes it and returns focus too. It has no history entry and no
 * {@code useBackLayer}: its open state belongs to the shell, which clears it in {@code closeShellLayers}.
 *
 * <p>With {@code locked} (a Lite reader's Drive), the button carries the {@code Pro} pill and the popover holds the
 * worded upsell instead of the group, with the guide's "What does this do?" door: never a link, never greyed.
 *
 * @param {object} props
 * @param {string} props.id the group's test id (also the stem of the ids)
 * @param {string} props.groupTestId the wrapper's test id
 * @param {?string} [props.caption] the visible caption beside the button ({@code Rated}, {@code From Keswick})
 * @param {?string} [props.prefix] the word inside the button before the value ({@code Drive})
 * @param {string} props.name the popover's accessible name when there is no caption
 * @param {string} props.valueLabel the current value, as the button prints it
 * @param {object[]} props.options the choices, {@code {id, label}}
 * @param {string} props.value the selected option's id
 * @param {function} props.onSelect called with the chosen id
 * @param {boolean} props.open whether the popover is open
 * @param {function} props.onOpenChange {@code (open: boolean)}
 * @param {string} [props.segClassName] the axis's own selected colour class
 * @param {boolean} [props.locked] a Lite reader's door: the pill, and the upsell in the popover
 * @param {React.ReactNode} [props.after] a node after the control, inside the group (the {@code ?})
 */
export default function LensDisclosure({
  id, groupTestId, caption = null, prefix = null, name, valueLabel, options, value, onSelect, open, onOpenChange,
  segClassName = '', locked = false, after = null,
}) {
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const popId = `${id}-pop`;
  const captionId = `${id}-label`;
  const valueId = `${id}-value`;
  const close = () => {
    buttonRef.current?.focus({ preventScroll: true });
    onOpenChange(false);
  };
  const onKeyDown = (e) => {
    if (e.key !== 'Escape' || !open) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  const onBlur = (e) => {
    const next = e.relatedTarget;
    if (open && next && !wrapRef.current?.contains(next)) onOpenChange(false);
  };
  return (
    <div className="wf-lens-group wf-lens-disc-group" data-testid={groupTestId}>
      {caption && <span className="wf-lens-k" id={captionId}>{caption}</span>}
      {/* The wrapper's handlers are the popover's keyboard and focus contract; it is not itself a control. */}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div ref={wrapRef} className="wf-lens-disc" onKeyDown={onKeyDown} onBlur={onBlur}>
        <button
          ref={buttonRef}
          type="button"
          className="wf-lens-disc-btn"
          data-testid={`${id}-trigger`}
          data-open={open ? 'true' : undefined}
          aria-expanded={open}
          aria-controls={open ? popId : undefined}
          // The name is the visible words: the caption beside the button, then the button's own text (WCAG 2.5.3).
          aria-labelledby={caption ? `${captionId} ${valueId}` : undefined}
          onClick={() => onOpenChange(!open)}
        >
          <span id={valueId} className="wf-lens-disc-val">
            {prefix ? `${prefix} ${valueLabel}` : valueLabel}
            {locked && (
              <>
                {' '}
                <span className="wf-lens-pro" data-testid="window-first-lens-upsell">Pro</span>
              </>
            )}
          </span>
          <Caret />
        </button>
        {open && (
          <DisclosurePop
            id={id}
            popId={popId}
            labelledBy={caption ? captionId : undefined}
            name={name}
            options={options}
            value={value}
            segClassName={segClassName}
            locked={locked}
            onPick={(optionId) => { onSelect(optionId); close(); }}
            onDismiss={close}
            returnFocus={() => buttonRef.current}
          />
        )}
      </div>
      {after}
    </div>
  );
}

LensDisclosure.propTypes = {
  id: PropTypes.string.isRequired,
  groupTestId: PropTypes.string.isRequired,
  caption: PropTypes.string,
  prefix: PropTypes.string,
  name: PropTypes.string.isRequired,
  valueLabel: PropTypes.string.isRequired,
  options: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
  })).isRequired,
  value: PropTypes.string.isRequired,
  onSelect: PropTypes.func.isRequired,
  open: PropTypes.bool.isRequired,
  onOpenChange: PropTypes.func.isRequired,
  segClassName: PropTypes.string,
  locked: PropTypes.bool,
  after: PropTypes.node,
};
