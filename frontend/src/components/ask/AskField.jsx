import PropTypes from 'prop-types';
import { refShape } from './askShapes.js';
import { ASK_PROMPT } from '../../utils/askModel.js';

/**
 * What the field claims about the surface it opens: the popup, the id it controls, whether that is open and the
 * {@code /} key. A locked field speaks only for its upsell. A null {@code controls} still counts as given.
 */
function askFieldClaims({
  locked, expanded, controls, upsellOpen, upsellId, showKeyHint, keyShortcut,
}) {
  if (locked) {
    return {
      popup: 'dialog', controlsId: upsellOpen ? upsellId : undefined, expanded: upsellOpen, keys: undefined,
    };
  }
  const given = controls !== undefined;
  return {
    popup: given ? undefined : 'dialog',
    controlsId: given && expanded ? controls : undefined,
    expanded,
    keys: showKeyHint || keyShortcut ? '/' : undefined,
  };
}

/**
 * The Ask field in the masthead's right-hand cluster, beside the ☰ menu (one-screen-plan.md D14; design README,
 * "Where Ask lives": the 340 × 34 px field with a `/` hint on desktop, 260px from 640px to 1179px). Below 1024px it
 * opens the sheet; from 1024px it opens the dock.
 *
 * <p>Like the phone's bar it is a BUTTON that opens the Ask surface — the mock's `<button
 * class="askf">` — not an input: the question is typed on the surface, where the answer is.
 *
 * <p><b>Collapsing.</b> The room is a CONTAINER (`.wf-mast-askwrap`, the share of the masthead the brand, the health pill and
 * the menu leave), not the window: the dock narrows the masthead and not the viewport. The stylesheet steps the 340px
 * form down to 260 under 340px of room and draws the folded "Ask" button under 260px. From 1024px the wrapper is also
 * folded by the whole tools cluster's room ({@code wf-masttools}: at 396px and under, or 437px beside the admin's health pill),
 * which a docked column takes. Below 1024px it is always folded, in a 92px wrapper that narrows to 48px at 237px of tools
 * room beside the admin's pill. It is CSS-only and keeps the prompt in the accessible name: the label is clipped, never
 * {@code display: none}. Whether it fits is a browser check, not a jsdom test
 * (`smoke/masthead-docked.spec.js` measures the rows).
 *
 * <p>{@code showKeyHint} draws the "/" key cap (aria-hidden) — only where there is room for it, from
 * 1180px. {@code keyShortcut} says the key works, to assistive technology, through
 * {@code aria-keyshortcuts}: the shortcut is the dock's (from 1024px) and is live in BOTH docked bands,
 * so the attribute is set in both even though the cap is drawn in one — the cap needs room and the
 * attribute needs none. The key cap implies the attribute. Neither is ever set below 1024px, where the
 * sheet has no key: a hint for a key that does nothing would be a lie.
 *
 * <p><b>What it opens decides what it claims.</b> Below 1024px it opens a modal sheet, so it says
 * {@code aria-haspopup="dialog"}. From 1024px it opens the dock, which is a complementary region and
 * NOT a dialog: a button that promised a dialog and opened a sidebar would mislead exactly the readers
 * who act on the promise. The dock's field passes {@code controls} (the dock's id) instead, which is
 * only a pointer while the dock is open ({@code aria-controls} must name something that exists).
 *
 * @param {object} props
 * @param {function(): void} props.onOpen opens the Ask surface
 * @param {260|340} [props.width=260] the design's two widths
 * @param {boolean} [props.showKeyHint=false] draw the "/" key cap (F2)
 * @param {boolean} [props.keyShortcut=false] the "/" key works: name it in {@code aria-keyshortcuts}
 * @param {boolean} [props.disabled]
 * @param {boolean} [props.locked] the reader is not PRO or ADMIN: the field is a live trigger for the Ask
 *        upsell (docs/engineering/ask-upsell-plan.md §4.1), drawn like the PRO one with the "Pro" pill
 *        INSIDE it, last. It claims {@code aria-haspopup="dialog"}, {@code aria-expanded} from
 *        {@code upsellOpen} and {@code aria-controls} while that popover is open; {@code expanded} and
 *        {@code controls} are ignored. It advertises no `/` key, and is {@code disabled} only by
 *        {@code disabled}. No `aria-label`: the accessible name is its content, "{prompt} Pro".
 * @param {boolean} [props.upsellOpen] locked only: the upsell popover is open
 * @param {string} [props.upsellId] locked only: the open popover's id
 * @param {function(React.KeyboardEvent): void} [props.onKeyDown] the shell's Escape handler for the open upsell
 * @param {function(): void} [props.onWarm] called on pointer-enter and focus, so the shell can prefetch the lazy
 *        surface this opens before the press (a failed prefetch is the shell's to swallow)
 * @param {boolean} [props.expanded] whether the surface this opens is open
 * @param {string} [props.prompt] the field's text
 * @param {React.Ref} [props.buttonRef] the button's node, for the shell's focus return
 * @param {string} [props.controls] the id of the non-modal region this opens; when given the field
 *        does not claim a popup dialog
 */
export default function AskField({
  onOpen, width = 260, showKeyHint = false, keyShortcut = false, disabled = false, locked = false, expanded = false,
  prompt = ASK_PROMPT, buttonRef, controls, upsellOpen = false, upsellId, onKeyDown, onWarm,
}) {
  const claims = askFieldClaims({
    locked, expanded, controls, upsellOpen, upsellId, showKeyHint, keyShortcut,
  });
  return (
    <button
      ref={buttonRef}
      type="button"
      className="wf-askf"
      data-testid="ask-field"
      data-width={width}
      data-locked={locked ? 'true' : undefined}
      aria-haspopup={claims.popup}
      aria-controls={claims.controlsId}
      aria-expanded={claims.expanded}
      aria-keyshortcuts={claims.keys}
      disabled={disabled}
      onClick={onOpen}
      onPointerEnter={onWarm}
      onFocus={onWarm}
      onKeyDown={onKeyDown}
    >
      <span className="wf-askf-q">{prompt}</span>
      {/* The folded masthead form's visible word (Fell F5i §K): the prompt is clipped there, and an empty 34px box read as a
          missing control. Hidden at every other size; aria-hidden, since the clipped prompt is the name and starts with it. */}
      <span className="wf-askf-short" aria-hidden="true">Ask</span>
      {showKeyHint && !locked && <kbd className="wf-askf-kbd" aria-hidden="true">/</kbd>}
      {locked && <span className="wf-lens-pro" data-testid="ask-field-upsell">Pro</span>}
    </button>
  );
}

AskField.propTypes = {
  onOpen: PropTypes.func.isRequired,
  width: PropTypes.oneOf([260, 340]),
  showKeyHint: PropTypes.bool,
  keyShortcut: PropTypes.bool,
  disabled: PropTypes.bool,
  locked: PropTypes.bool,
  expanded: PropTypes.bool,
  prompt: PropTypes.string,
  buttonRef: refShape,
  controls: PropTypes.string,
  upsellOpen: PropTypes.bool,
  upsellId: PropTypes.string,
  onKeyDown: PropTypes.func,
  onWarm: PropTypes.func,
};
