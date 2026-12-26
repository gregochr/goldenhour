import { useId, useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import ProPill from '../shared/ProPill.jsx';
import OutcomeAdminList from './OutcomeAdminList.jsx';
import withDefaults from '../../utils/withDefaults.js';
import {
  CHANGE, LITE_LOCKED, LITE_PROMPT, NOT_SEEN_BUTTON, NOT_SEEN_DONE, QUESTION, RATED_PREFIX,
  REPLACE_NOT_SEEN, SAVE_FAILED, SEEN_GROUP_LABEL, SEEN_TAGS, TAG_SAVE_FAILED, ratedNumeral, replaceMeta,
  spokenRating, starLabel, unratedMeta,
} from './outcomeRatingCopy.js';

const STARS = [1, 2, 3, 4, 5];

/**
 * Which of the block's three layouts is showing — exported so the callout, which owns `changing`,
 * can name the layout in its repaint dependencies (the card's height changes between them).
 *
 * <ul>
 *   <li>{@code 'lite'} — a LITE reader: the locked grid and the Pro line, whatever else is true.</li>
 *   <li>{@code 'done'} — a record exists, the reader is not changing it, nothing is in flight and
 *       nothing failed: "You rated ★★★☆☆ 3★" and Change.</li>
 *   <li>{@code 'grid'} — everything else: unrated, saving (the grid stays, dimmed), changing, and a
 *       failed save (the grid stays, with the line).</li>
 * </ul>
 *
 * @param {object} state
 * @param {?string} state.userRole
 * @param {?{rating: ?number}} state.mine
 * @param {boolean} state.changing
 * @param {boolean} state.saving
 * @param {boolean} state.saveError
 * @returns {'lite'|'done'|'grid'}
 */
export function ratingView({
  userRole, mine, changing, saving, saveError,
}) {
  if (userRole === 'LITE_USER') return 'lite';
  if (mine && !changing && !saving && !saveError) return 'done';
  return 'grid';
}

/**
 * Whether the "what did you see" chip row is drawn — exported for the same reason {@link ratingView}
 * is: the row changes the card's height, and the callout (which places itself from its own dependency
 * list) must be able to name it.
 *
 * <ul>
 *   <li>{@code 'done'} — only for a record that HAS a star ({@code mine.rating != null}): a "didn't see
 *       it" record carries NOT_SEEN on its own and has nothing to tag.</li>
 *   <li>{@code 'grid'} — only while changing an existing star (the row stays where it was in the done
 *       layout, so Change does not move it); never for the first rating, whose saving grid must not
 *       grow a row mid-flight.</li>
 *   <li>{@code 'lite'} — always, dimmed: tagging is part of Pro, and the lock is shown, not hidden.</li>
 * </ul>
 *
 * @param {object} state the same fields {@link ratingView} reads
 * @returns {boolean}
 */
export function showsSeenChips(state) {
  const view = ratingView(state);
  if (view === 'lite') return true;
  if (state.mine?.rating == null) return false;
  return view === 'done' || (view === 'grid' && Boolean(state.changing));
}

/**
 * The chip row: four toggle buttons (Colour · Mist · Inversion · Flat) in a labelled group, the
 * current tag {@code aria-pressed}. Tapping a chip sets it; tapping the pressed one clears it. A busy
 * or locked row is {@code aria-disabled}, never {@code disabled} (a disabled control that held focus
 * drops it to the body), and a locked press answers in words through {@code onLocked}.
 */
function SeenChips({
  current, locked, busy, onPick,
}) {
  const captionId = useId();
  return (
    <div
      className={`wf-seen${locked ? ' is-locked' : ''}${busy ? ' is-saving' : ''}`}
      role="group"
      aria-labelledby={captionId}
      aria-busy={busy ? 'true' : undefined}
      data-testid="outcome-rating-seen"
    >
      <span className="wf-seen-q" id={captionId}>{SEEN_GROUP_LABEL}</span>
      {SEEN_TAGS.map(({ tag, label }) => (
        <button
          key={tag}
          type="button"
          className="wf-seen-chip"
          data-testid="outcome-rating-seen-chip"
          data-tag={tag}
          aria-pressed={locked ? false : current === tag}
          aria-disabled={locked || busy ? 'true' : undefined}
          onClick={() => onPick(tag)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

SeenChips.propTypes = {
  current: PropTypes.string,
  locked: PropTypes.bool.isRequired,
  busy: PropTypes.bool.isRequired,
  onPick: PropTypes.func.isRequired,
};

/** `★★★☆☆` as two runs, so the filled and the empty carry their own colours. Decorative. */
function Glyphs({ rating }) {
  return (
    <span className="wf-rate-glyphs" aria-hidden="true">
      <span className="wf-rate-on">{'★'.repeat(rating)}</span>
      <span className="wf-rate-off">{'☆'.repeat(5 - rating)}</span>
    </span>
  );
}

Glyphs.propTypes = { rating: PropTypes.number.isRequired };

/** Whether a layout change may move focus: it has fallen to the body, or is still inside the block. */
function focusIsFree(root) {
  const active = document.activeElement;
  return !active || active === document.body || Boolean(root?.contains(active));
}

/** The control that holds the reader's current choice: "Didn't see it", or their star (star 1 when there is none). */
function choiceTarget(mine, notSeen, starNodes) {
  if (mine && mine.rating == null) return notSeen;
  return starNodes[(mine?.rating ?? 1) - 1] ?? starNodes[0];
}

/**
 * The block's presses and focus handoffs: what a press saves, where focus goes once it has changed the layout, whether
 * the block is still mounted when the save answers, and the clearing of a stale failed-save line when it goes.
 *
 * @param {object} args
 * @param {'lite'|'done'|'grid'} args.view the layout on screen
 * @param {?{rating: ?number}} args.mine the reader's record
 * @param {boolean} args.saving a save for this slot is in flight
 * @param {function(?number): Promise<boolean>} args.onRate
 * @param {function(boolean): void} args.onChangingChange
 * @param {?function(): void} args.onClearError
 * @returns {object} the refs the block's controls hang on, and its two press handlers
 */
function useRatingFocus({
  view, mine, saving, onRate, onChangingChange, onClearError,
}) {
  const rootRef = useRef(null);
  const changeRef = useRef(null);
  const starRefs = useRef([]);
  const notSeenRef = useRef(null);
  const aliveRef = useRef(true);
  /** Where focus should go once the layout has changed: 'change' (after a save) or 'choice'. */
  const pendingFocusRef = useRef(null);
  const clearErrorRef = useRef(onClearError);

  useLayoutEffect(() => {
    clearErrorRef.current = onClearError;
  }, [onClearError]);

  // Unmount is a re-selection (the callout keys this block on it) or the callout closing: either way a
  // stale "Not saved" must not be waiting the next time this slot is shown.
  useLayoutEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      clearErrorRef.current?.();
    };
  }, []);

  useLayoutEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) return;
    const wanted = (target === 'change' && view === 'done') || (target === 'choice' && view === 'grid');
    if (!wanted) return;
    pendingFocusRef.current = null;
    if (!focusIsFree(rootRef.current)) return;
    if (target === 'change') {
      changeRef.current?.focus();
    } else {
      choiceTarget(mine, notSeenRef.current, starRefs.current)?.focus();
    }
  }, [view, mine]);

  const press = async (value) => {
    if (saving) return;
    pendingFocusRef.current = 'change';
    const saved = await onRate(value);
    // A failed save keeps focus on the star that was pressed; leaving the intent standing would let a
    // later read that turns this slot into a record yank focus to Change.
    if (!saved) pendingFocusRef.current = null;
    if (saved && aliveRef.current) onChangingChange(false);
  };
  const pressChange = () => {
    pendingFocusRef.current = 'choice';
    onClearError?.();
    onChangingChange(true);
  };

  return {
    rootRef, changeRef, starRefs, notSeenRef, press, pressChange,
  };
}

/** "You rated ★★★☆☆ 3★" (or the not-seen sentence) and Change, the done layout's first row. */
function DoneSummary({
  rating, doneId, buttonRef, onChange,
}) {
  return (
    <>
      <span className="wf-rate-you" id={doneId}>
        {rating == null ? NOT_SEEN_DONE : (
          <>
            {RATED_PREFIX}
            {' '}
            <Glyphs rating={rating} />
            {' '}
            <b className="wf-rate-numeral" aria-hidden="true">{ratedNumeral(rating)}</b>
            <span className="sr-only">{spokenRating(rating)}</span>
          </>
        )}
      </span>
      <button
        ref={buttonRef}
        type="button"
        className="wf-rate-change"
        data-testid="outcome-rating-change"
        aria-describedby={doneId}
        onClick={onChange}
      >
        {CHANGE}
      </button>
    </>
  );
}

DoneSummary.propTypes = {
  rating: PropTypes.number,
  doneId: PropTypes.string.isRequired,
  buttonRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  onChange: PropTypes.func.isRequired,
};

/** The chips, when this layout draws them; a locked press answers in words, a live one saves. */
function TagChips({
  shown, view, mine, saving, tagSaving, onTag, onLocked,
}) {
  if (!shown) return null;
  /** Pressing the held tag clears it. */
  const pressTag = (tag) => {
    if (view === 'lite') { onLocked(); return; }
    if (saving || tagSaving || !onTag) return;
    void onTag(mine?.seen === tag ? null : tag);
  };
  return (
    <SeenChips
      current={mine?.seen ?? null}
      locked={view === 'lite'}
      busy={saving || tagSaving}
      onPick={pressTag}
    />
  );
}

TagChips.propTypes = {
  shown: PropTypes.bool.isRequired,
  view: PropTypes.string.isRequired,
  mine: PropTypes.shape({ seen: PropTypes.string }),
  saving: PropTypes.bool.isRequired,
  tagSaving: PropTypes.bool.isRequired,
  onTag: PropTypes.func,
  onLocked: PropTypes.func.isRequired,
};

/** The status line's dot and sentence; nothing while there is nothing to say. */
function Failure({ words }) {
  if (!words) return null;
  return (
    <>
      <i aria-hidden="true" />
      {words}
    </>
  );
}

Failure.propTypes = { words: PropTypes.string };

/** The five stars. {@code selected} is highlighted; {@code pressed} is set only while a record is being replaced. */
function StarGrid({
  eventType, starsRef, locked, saving, selected, pressed, onPress,
}) {
  const dimmed = locked || saving;
  return (
    <div className={`wf-rate-grid${locked ? ' is-locked' : ''}${saving ? ' is-saving' : ''}`}>
      {STARS.map((n, i) => (
        <button
          key={n}
          ref={(node) => { starsRef.current[i] = node; }}
          type="button"
          className="wf-rate-star"
          data-testid="outcome-rating-star"
          data-selected={selected === n ? '' : undefined}
          aria-label={starLabel(eventType, n)}
          aria-pressed={pressed === undefined ? undefined : pressed === n}
          aria-disabled={dimmed ? 'true' : undefined}
          onClick={() => onPress(n)}
        >
          <span className="wf-rate-glyph" aria-hidden="true">★</span>
          <span className="wf-rate-n" aria-hidden="true">{n}</span>
        </button>
      ))}
    </div>
  );
}

StarGrid.propTypes = {
  eventType: PropTypes.string.isRequired,
  starsRef: PropTypes.shape({ current: PropTypes.array }).isRequired,
  locked: PropTypes.bool.isRequired,
  saving: PropTypes.bool.isRequired,
  selected: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  pressed: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  onPress: PropTypes.func.isRequired,
};

/** The grid layout's last line: the Lite sentence, or the live region a failed save is said in. */
function GridFooter({
  locked, tapped, saveError, tagSaveError,
}) {
  if (locked) {
    return (
      <p className="wf-rate-note" role="status" data-testid="outcome-rating-note">
        {tapped ? LITE_LOCKED : LITE_PROMPT}
      </p>
    );
  }
  let words = null;
  if (saveError) words = SAVE_FAILED;
  else if (tagSaveError) words = TAG_SAVE_FAILED;
  return (
    <div className="wf-rate-status" role="status" data-testid="outcome-rating-status">
      <Failure words={words} />
    </div>
  );
}

GridFooter.propTypes = {
  locked: PropTypes.bool.isRequired,
  tapped: PropTypes.bool.isRequired,
  saveError: PropTypes.bool.isRequired,
  tagSaveError: PropTypes.bool.isRequired,
};

/**
 * The Admin's list, for an ADMIN only: the role is checked HERE as well as by the callout that builds the prop, so a
 * caller that passed `admin` for another role would still draw nothing; and never beside the Lite lock.
 */
function AdminSlot({
  admin, userRole, view, eventType,
}) {
  if (!admin || userRole !== 'ADMIN' || view === 'lite') return null;
  return <OutcomeAdminList eventType={eventType} admin={admin} />;
}

AdminSlot.propTypes = {
  admin: PropTypes.object,
  userRole: PropTypes.string,
  view: PropTypes.string.isRequired,
  eventType: PropTypes.string.isRequired,
};

/** The block's {@code data-state}. */
function stateName({
  view, mine, saving, replacing,
}) {
  if (view === 'done') return mine.rating == null ? 'not-seen' : 'rated';
  if (view === 'lite') return 'lite';
  if (saving) return 'saving';
  return replacing ? 'changing' : 'unrated';
}

/** The block's state name, and what its grid layout shows of the reader's record. */
function layoutModel({
  view, mine, changing, saving, event,
}) {
  const locked = view === 'lite';
  const current = mine ? (mine.rating ?? 'ns') : null;
  const showSelected = !locked && (changing || saving) && current != null;
  const replacing = !locked && changing && mine;
  let meta = unratedMeta(event.eventType, event.dayLabel, event.time);
  if (replacing) meta = mine.rating == null ? REPLACE_NOT_SEEN : replaceMeta(mine.rating);
  return {
    locked,
    meta,
    state: stateName({
      view, mine, saving, replacing,
    }),
    selected: showSelected ? current : undefined,
    pressed: replacing ? current : undefined,
  };
}

/** The grid layout's heading: the question, with the window's meta or the Pro pill. */
function Question({ locked, meta }) {
  return (
    <>
      <b>{QUESTION}</b>
      {locked ? <ProPill /> : <span className="wf-rate-meta" data-testid="outcome-rating-meta">{meta}</span>}
    </>
  );
}

Question.propTypes = { locked: PropTypes.bool.isRequired, meta: PropTypes.string.isRequired };

/** What the done layout draws under its first row: the chips and, with them, the tag's own status line. */
function DoneTail({ chips, withStatus, tagSaveError }) {
  return (
    <>
      {chips}
      {withStatus && (
        <div className="wf-rate-status" role="status" data-testid="outcome-rating-tag-status">
          <Failure words={tagSaveError ? TAG_SAVE_FAILED : null} />
        </div>
      )}
    </>
  );
}

DoneTail.propTypes = {
  chips: PropTypes.node.isRequired,
  withStatus: PropTypes.bool.isRequired,
  tagSaveError: PropTypes.bool.isRequired,
};

/** The five stars and "Didn't see it". */
function Choices({
  eventType, starsRef, notSeenRef, locked, saving, selected, pressed, onPress,
}) {
  return (
    <>
      <StarGrid
        eventType={eventType}
        starsRef={starsRef}
        locked={locked}
        saving={saving}
        selected={selected}
        pressed={pressed}
        onPress={onPress}
      />
      <button
        ref={notSeenRef}
        type="button"
        className={`wf-rate-ns${saving ? ' is-saving' : ''}`}
        data-testid="outcome-rating-not-seen"
        data-selected={selected === 'ns' ? '' : undefined}
        aria-pressed={pressed === undefined ? undefined : pressed === 'ns'}
        aria-disabled={locked || saving ? 'true' : undefined}
        onClick={() => onPress(null)}
      >
        {NOT_SEEN_BUTTON}
      </button>
    </>
  );
}

Choices.propTypes = {
  eventType: PropTypes.string.isRequired,
  starsRef: PropTypes.shape({ current: PropTypes.array }).isRequired,
  notSeenRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  locked: PropTypes.bool.isRequired,
  saving: PropTypes.bool.isRequired,
  selected: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  pressed: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  onPress: PropTypes.func.isRequired,
};

/** What each optional prop is when the callout leaves it out. */
const DEFAULTS = {
  mine: null,
  userRole: null,
  saving: false,
  saveError: false,
  changing: false,
  onClearError: null,
  admin: null,
  onTag: null,
  tagSaving: false,
  tagSaveError: false,
};

/**
 * "How was it?" — the one-tap rating of a sunrise or sunset that has already happened
 * (`docs/design/outcome-rating/README.md` §3, `docs/engineering/outcome-rating-plan.md` §2 #5),
 * mounted by `MapCallout` inside its scrolling body on a past window.
 *
 * <h2>Stateless about the record, owned-state about the layout</h2>
 * <p>The record ({@code mine}, {@code saving}, {@code saveError}) and the save ({@code onRate}) come
 * from `hooks/useOutcomeRatings.js` through the callout. {@code changing} is the callout's, not this
 * component's: the block swaps a 44px star grid for a 40px "You rated" row, and the callout places
 * itself from a dependency list of ITS OWN props and state, so a layout switch it cannot see would
 * leave the card anchored for the other height (plan §1 #3). The callout also mounts this with a
 * {@code key} of its selection (location and window), so a new selection starts a fresh block — no
 * leftover focus intent, no Lite "tapped" line — and unmounting is what clears a leftover save error.
 *
 * <h2>One status line, one spoken phrase</h2>
 * <p>State is voiced once. The failed-save sentence is the block's only live region
 * ({@code role="status"}), rendered empty so it exists BEFORE its content does (a region mounted with
 * its text announces nothing); the Lite line is the same kind of region. A rating is spoken by one
 * visually hidden "3 out of 5" beside a decorative numeral and glyphs, and the Change button is
 * described by that phrase so a reader landing on it hears what it changes. Locked and saving
 * buttons are {@code aria-disabled}, never {@code disabled}: a disabled control that held focus drops
 * it to the body.
 *
 * <h2>Focus</h2>
 * <p>A press that unmounts its own button must hand focus to a survivor — the rule the Map tab has had
 * to relearn five times (map-landing-plan.md §3 L4–L6). A star or "Didn't see it" press leaves its
 * button focused while the save is in flight (it is only {@code aria-disabled}) and focus moves to
 * Change when the done row replaces the grid; Change moves focus to the current choice (star 1 when
 * there is none). Both go through a layout effect keyed on the layout, which runs before paint, and
 * only when focus is still inside the block or has already fallen to the body — a reader who has
 * moved on keeps their place. Escape is left to the pane (it deselects the callout).
 *
 * @param {object} props
 * @param {{eventType: string, dayLabel: ?string, time: ?string}} props.event the past window
 * @param {?{rating: ?number, updatedAt: ?string}} props.mine the reader's record, or null (unrated);
 *        {@code rating: null} is "didn't see it"
 * @param {?string} props.userRole `'ADMIN' | 'PRO_USER' | 'LITE_USER'` — named so it is never read as an ARIA role
 * @param {boolean} props.saving a save for this slot is in flight
 * @param {boolean} props.saveError the last save for this slot failed
 * @param {boolean} props.changing the reader pressed Change (owned by `MapCallout`)
 * @param {function(boolean): void} props.onChangingChange
 * @param {function(?number): Promise<boolean>} props.onRate 1..5, or null for "didn't see it";
 *        resolves true when the save landed
 * @param {function(?string): Promise<boolean>} [props.onTag] saves the "what did you see" tag
 *        ({@code COLOUR|MIST|INVERSION|FLAT|CLEAR}, or null to clear) against the current star
 * @param {boolean} [props.tagSaving] a tag save for this slot is in flight
 * @param {boolean} [props.tagSaveError] the last tag save for this slot failed
 * @param {function(): void} [props.onClearError] clears this slot's save error — pressed Change, and on unmount
 * @param {?object} [props.admin] the Admin's "All ratings" box (O5a, plan §2 #7), drawn under the
 *        reader's own block in either layout; null for every other role, which never mounts it. Its
 *        state ({@code open}, the rows, {@code loading}) is the callout's, for the same reason
 *        {@code changing} is: the card cannot place itself from state it cannot see. See
 *        {@code OutcomeAdminList} for the shape.
 */
export default function OutcomeRatingBlock(props) {
  const {
    event, mine, userRole, saving, saveError, changing, onChangingChange, onRate, onClearError, admin, onTag,
    tagSaving, tagSaveError,
  } = withDefaults(props, DEFAULTS);
  const view = ratingView({
    userRole, mine, changing, saving, saveError,
  });
  const doneId = useId();
  const {
    rootRef, changeRef, starRefs, notSeenRef, press, pressChange,
  } = useRatingFocus({
    view, mine, saving, onRate, onChangingChange, onClearError,
  });
  const [tapped, setTapped] = useState(false);

  // The daylight High-water row (hot-topics-by-day M3) is not a window anyone rated; the line below would
  // read it as a sunset. The callout never mounts the block for it; this is the block's own refusal.
  if (event.eventType === 'HIGH_WATER') return null;
  const done = view === 'done';
  const {
    locked, meta, state, selected, pressed,
  } = layoutModel({
    view, mine, changing, saving, event,
  });
  /** A locked press answers with the sentence and calls nothing; a live one saves. */
  const onPress = (value) => {
    if (locked) { setTapped(true); return; }
    void press(value);
  };
  const withChips = showsSeenChips({
    userRole, mine, changing, saving, saveError,
  });
  const chips = (
    <TagChips
      shown={withChips}
      view={view}
      mine={mine}
      saving={saving}
      tagSaving={tagSaving}
      onTag={onTag}
      onLocked={() => setTapped(true)}
    />
  );

  // The first row is one `div` in both layouts and only its contents change; everything under it is replaced when
  // the layout switches (a component on one side, a fragment on the other).
  return (
    <div
      ref={rootRef}
      className="wf-rate"
      data-testid="outcome-rating-block"
      data-state={state}
      data-kind={event.eventType === 'SUNRISE' ? 'sunrise' : 'sunset'}
    >
      <div className={done ? 'wf-rate-done' : 'wf-rate-q'}>
        {done
          ? <DoneSummary rating={mine.rating} doneId={doneId} buttonRef={changeRef} onChange={pressChange} />
          : <Question locked={locked} meta={meta} />}
      </div>
      {done ? (
        <DoneTail chips={chips} withStatus={withChips} tagSaveError={tagSaveError} />
      ) : (
        <>
          <Choices
            eventType={event.eventType}
            starsRef={starRefs}
            notSeenRef={notSeenRef}
            locked={locked}
            saving={saving}
            selected={selected}
            pressed={pressed}
            onPress={onPress}
          />
          {chips}
          <GridFooter locked={locked} tapped={tapped} saveError={saveError} tagSaveError={tagSaveError} />
        </>
      )}
      {/* The fixed `key` is load-bearing: without it a list moved by a layout switch would remount, taking focus off
          a toggle the admin was using. */}
      <AdminSlot key="admin" admin={admin} userRole={userRole} view={view} eventType={event.eventType} />
    </div>
  );
}

OutcomeRatingBlock.propTypes = {
  event: PropTypes.shape({
    eventType: PropTypes.string.isRequired,
    dayLabel: PropTypes.string,
    time: PropTypes.string,
  }).isRequired,
  mine: PropTypes.shape({
    rating: PropTypes.number, updatedAt: PropTypes.string, seen: PropTypes.string,
  }),
  userRole: PropTypes.string,
  saving: PropTypes.bool,
  saveError: PropTypes.bool,
  onTag: PropTypes.func,
  tagSaving: PropTypes.bool,
  tagSaveError: PropTypes.bool,
  changing: PropTypes.bool,
  onChangingChange: PropTypes.func.isRequired,
  onRate: PropTypes.func.isRequired,
  onClearError: PropTypes.func,
  admin: PropTypes.shape({
    open: PropTypes.bool.isRequired,
    onToggle: PropTypes.func.isRequired,
    loading: PropTypes.bool,
    failed: PropTypes.bool,
    rows: PropTypes.arrayOf(PropTypes.shape({
      username: PropTypes.string.isRequired,
      rating: PropTypes.number,
      updatedAt: PropTypes.string,
      mine: PropTypes.bool,
      seen: PropTypes.string,
    })),
    eventTime: PropTypes.string,
    forecastRunAt: PropTypes.string,
  }),
};
