import React, { useEffect, useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import TopicIcon from './TopicIcon.jsx';
import { skyWideNotice } from '../../utils/mapTopics.js';

/** No locked types: every chip is an ordinary toggle (PRO, Admin, and every bare render). */
const NO_LOCKED_TYPES = [];

/** The tide-at-the-light mark a row chip keeps: only high water on the light is the reason to go. */
const HIGH_WATER_LIGHT = 'HW';

/** A chip's name: its label, and for a locked door "Pro" (and why it opens nothing, when it cannot). */
function chipName(chip, isLocked, doorDisabled) {
  if (!isLocked) return chip.label;
  return `${chip.label}, Pro${doorDisabled ? ', no coastal spot in view' : ''}`;
}

/**
 * The Map's hot-topic chips (hot-topics-by-day-plan §3 M1; Fell F5j, `docs/engineering/map-topics-back-plan.md` T3).
 *
 * <p>Two layouts of the same buttons, chosen by the host from {@code useIsMobile} (never a media query, so a 640px
 * tablet never gets the column): {@code 'row'} is a flex item of the desktop and tablet toolbar (a topic's line icon and
 * its name, after Regions / List / Tide / Filters), {@code 'column'} is the phone's slim column of 36px round icon
 * buttons at the map's right edge. Neither shows a count or a detail: those are in the accessible name and the
 * {@code title}. The group is {@code pointer-events: none} and the chips {@code auto} (the
 * {@code .wf-map-toolbar-row} precedent), so the gaps between chips never swallow a map drag.
 *
 * <p>Each chip is a toggle {@code <button aria-pressed>} keyed by topic type, or by served family (Snow, Mist: one
 * chip for its kinds, drawn with its first member's icon), and any number can be on at once. Its
 * accessible name is state-independent ("Mist, 16 places"): {@code aria-pressed} carries the state, so the name never has
 * to change on a press. The icon is decorative. The toggle's outcome is announced by {@code MapView} through its
 * existing status region, not here: there is no live region in this component.
 *
 * <p>The row is a labelled group. If a focused chip unmounts (a briefing poll or a scope change took its topic off the
 * window, or the whole row went away), focus moves to the group, or to {@code fallbackFocus} (the map pane) when there
 * is no group, rather than falling to {@code <body>}, where the pane's Escape rule cannot hear it. ⚠️ The decision is
 * NOT made from a blur: Chromium fires {@code blur} on a removed element while it is still connected, which made a
 * blur-clearing record forget the chip it should have parked from. The component keeps the focused chip's DOM NODE (set
 * on {@code focusin}, replaced by any later {@code focusin}) and parks when that node is no longer connected and
 * nothing else holds focus.
 *
 * @param {object} props
 * @param {Array<object>} props.chips {@code topicsOnRow}'s result
 * @param {Array<string>} [props.selectedTypes] the types that are on
 * @param {Function} props.onToggle called with a chip's type when it is pressed
 * @param {'row'|'column'} [props.layout] the toolbar row (desktop, tablet) or the phone's column
 * @param {?Function} [props.fallbackFocus] where focus goes when a focused chip is removed and there
 *   is no group to take it
 * @param {Array<string>} [props.lockedTopicTypes] the types that are a Pro map view for this reader (the
 *   tide topics, for LITE; docs/engineering/tide-pro-gate-plan.md §6.2). A locked chip is a popover door,
 *   not a toggle: it drops {@code aria-pressed}, gains {@code aria-haspopup="dialog"} and
 *   {@code aria-expanded}, says "Pro" (a pill in the row, the greyed treatment and ", Pro" in the name in the column),
 *   and {@code onToggle} is called with the chip's element as a second argument so focus can return to it when the
 *   upsell closes
 * @param {boolean} [props.upsellOpen] whether the upsell is open (a locked chip's {@code aria-expanded})
 * @param {string} [props.upsellId] the popover's id, while open ({@code aria-controls})
 * @param {boolean} [props.doorPopup] false on the phone, where the door opens a sheet section, not a dialog
 * @param {boolean} [props.doorDisabled] a locked door with nothing to open (phone, no coastal spot in view)
 */
export default function MapTopicChips({
  chips, selectedTypes = [], onToggle, layout = 'row',
  fallbackFocus = null, lockedTopicTypes = NO_LOCKED_TYPES, upsellOpen = false,
  upsellId = undefined, doorPopup = true, doorDisabled = false,
}) {
  const groupRef = useRef(null);
  const focusedNodeRef = useRef(null);

  // The focused chip's node: replaced by any later focusin, so focus moving elsewhere forgets it.
  useEffect(() => {
    function onFocusIn(e) {
      const chip = e.target?.closest?.('[data-topic-type]');
      focusedNodeRef.current = chip && groupRef.current?.contains(chip) ? chip : null;
    }
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);

  // If the chip that held focus is gone after this commit and nothing else took focus, park it.
  useLayoutEffect(() => {
    const node = focusedNodeRef.current;
    if (!node || node.isConnected) return;
    focusedNodeRef.current = null;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    if (groupRef.current) groupRef.current.focus({ preventScroll: true });
    else fallbackFocus?.();
  });

  // No topics on the window: no group, no divider, no column.
  if (chips.length === 0) return null;
  const column = layout === 'column';

  return (
    <div
      ref={groupRef}
      tabIndex={-1}
      role="group"
      aria-label="Hot topics on this window"
      className={`wf-topics wf-topics--${column ? 'column' : 'row'}`}
      data-layout={column ? 'column' : 'row'}
      data-testid={column ? 'wf-topics-column' : 'wf-topics'}
      data-map-obstacle={column ? 'box' : undefined}
    >
      {chips.map((chip) => {
        const isLocked = lockedTopicTypes.includes(chip.type);
        const isSelected = !isLocked && selectedTypes.includes(chip.type);
        const name = chipName(chip, isLocked, doorDisabled);
        return (
          <button
            key={chip.type}
            type="button"
            className="wf-tch"
            aria-pressed={isLocked ? undefined : isSelected}
            aria-haspopup={isLocked && doorPopup ? 'dialog' : undefined}
            aria-expanded={isLocked ? upsellOpen : undefined}
            aria-controls={isLocked && upsellId ? upsellId : undefined}
            aria-disabled={isLocked && doorDisabled ? 'true' : undefined}
            data-tide-door={isLocked ? '' : undefined}
            data-locked={isLocked ? 'true' : undefined}
            aria-label={name}
            title={name}
            data-testid={`wf-topic-chip-${chip.type}`}
            data-topic-type={chip.type}
            data-selected={isSelected ? 'true' : undefined}
            onClick={(e) => (isLocked ? onToggle(chip.type, e.currentTarget) : onToggle(chip.type))}
          >
            <TopicIcon type={chip.icon ?? chip.type} className="wf-tch-ico" />
            {!column && <ChipWords chip={chip} locked={isLocked} />}
          </button>
        );
      })}
    </div>
  );
}

/** A row chip's words: its name, the short high-water-on-the-light mark, and a locked chip's Pro pill. */
function ChipWords({ chip, locked }) {
  return (
    <>
      {/* Text separators between the flex items: axe's label-in-name check glues sibling text
          ("tidemid"), and a space between flex items renders nothing. Do not remove. */}
      {' '}
      <span className="wf-tch-n" aria-hidden="true">{chip.name}</span>
      {' '}
      {chip.light?.align === HIGH_WATER_LIGHT && (
        <span className="wf-tch-l" aria-hidden="true" data-align="HW" data-testid="wf-topic-light">
          {chip.light.text}
        </span>
      )}
      {locked && <span className="wf-lens-pro" aria-hidden="true" data-testid={`wf-topic-pro-${chip.type}`}>Pro</span>}
    </>
  );
}

ChipWords.propTypes = {
  chip: PropTypes.shape({
    type: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    light: PropTypes.shape({ align: PropTypes.string, text: PropTypes.string }),
  }).isRequired,
  locked: PropTypes.bool,
};

/**
 * The whole-sky topics that are on, one single-line pill each, in the order they were switched on (newest last).
 * Whole-sky topics mark no place, so this line is their whole presence on the map. It is not a control and never a
 * centred float (that would be a new label obstacle in the middle of the field): the desktop and tablet put it under
 * the toolbar row, the phone in its bottom-left stack (the short form). The text is {@link skyWideNotice}'s, built from
 * served fields only.
 *
 * @param {object} props
 * @param {Array<object>} props.chips the selected whole-sky chips, in selection order
 * @param {boolean} [props.short] the phone's shorter line
 */
export function MapTopicSkyLines({ chips, short = false }) {
  if (chips.length === 0) return null;
  return (
    <div className="wf-topics-sky-stack" data-testid="wf-topic-sky-stack">
      {chips.map((chip) => (
        <p key={chip.type} className="wf-topics-sky" data-testid="wf-topic-skywide" data-topic-type={chip.type}>
          <TopicIcon type={chip.type} className="wf-tch-ico" />
          {' '}
          {skyWideNotice(chip, { short })}
        </p>
      ))}
    </div>
  );
}

MapTopicSkyLines.propTypes = {
  chips: PropTypes.arrayOf(PropTypes.shape({ type: PropTypes.string.isRequired })).isRequired,
  short: PropTypes.bool,
};

MapTopicChips.propTypes = {
  chips: PropTypes.arrayOf(PropTypes.shape({
    type: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    /** A family chip's icon type (its first member's). */
    icon: PropTypes.string,
    wholeSky: PropTypes.bool,
    bigSeas: PropTypes.bool,
    /** The tide-at-the-light clause (Pro and Admin): "HW on the light" / "LW on the light" / "mid tide". */
    light: PropTypes.shape({ align: PropTypes.string, text: PropTypes.string, spoken: PropTypes.string }),
  })).isRequired,
  selectedTypes: PropTypes.arrayOf(PropTypes.string),
  onToggle: PropTypes.func.isRequired,
  layout: PropTypes.oneOf(['row', 'column']),
  fallbackFocus: PropTypes.func,
  lockedTopicTypes: PropTypes.arrayOf(PropTypes.string),
  upsellOpen: PropTypes.bool,
  upsellId: PropTypes.string,
  doorPopup: PropTypes.bool,
  doorDisabled: PropTypes.bool,
};
