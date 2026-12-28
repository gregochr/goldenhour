import { useContext, useLayoutEffect, useRef } from 'react';
import { CardMemoryContext } from '../../context/CardMemoryContext.js';
import PropTypes from 'prop-types';
import MapPlaceActions from './MapPlaceActions.jsx';
import Chevron from '../shared/Chevron.jsx';
import SheetMore from './SheetMore.jsx';
import { focusAtTop } from '../../utils/focusAtTop.js';

/** The toggle's words; "More" alone when the access note's signpost shares its row. */
function toggleWords(expanded, signpost) {
  if (expanded) return 'Less about this place';
  return signpost ? 'More' : 'More about this place';
}

/**
 * The sheet's body: the first view (the verdict and what qualifies it, and the hot topics), the foot (a past window's
 * rating block and "More about this place"), everything else while expanded (unmounted while collapsed, never hidden),
 * and the action, pinned last. One tree in both views: the wrapper is {@code display: contents} in the first view and the
 * scroller in the full one, so neither the toggle nor the action is ever remounted.
 *
 * <p>An ADMIN with a note has its signpost beside "More": it opens the full view at the note's title and focuses it.
 */
export default function SheetBody({
  parts, actions, expanded, onToggle, onOpen, locKey, signpost = null, noteTitle = null, restRef, restId, compact = false,
}) {
  const bodyRef = useRef(null);
  const scrollRef = useRef(null);
  const jumpRef = useRef(false);
  // A box that loses and regains its scrolling may be handed its old offset back: the full view opens at the top. The one
  // exception is a sheet drawn in place of the docked panel for the same place, which opens where that one was.
  const memory = useContext(CardMemoryContext);
  const shownRef = useRef(null);
  useLayoutEffect(() => {
    const shown = `${locKey}|${expanded}`;
    if (shownRef.current === shown) return;
    const top = shownRef.current === null ? memory.read(locKey).scroll ?? 0 : 0;
    shownRef.current = shown;
    bodyRef.current.scrollTop = top;
    scrollRef.current.scrollTop = top;
  }, [memory, expanded, locKey]);
  // Only the body's own scrolling: the window row and other boxes inside it scroll too.
  const noteScroll = ({ target }) => {
    if (target !== scrollRef.current && target !== bodyRef.current) return;
    memory.write(locKey, { scroll: target.scrollTop });
  };
  // Marked while there is more of the first view's middle below, which is when the compact shape fades its last line.
  // ⚠️ The mark may only paint: a rule that changed the box's size would flip the mark back and loop the renders.
  const firstRef = useRef(null);
  useLayoutEffect(() => {
    const node = firstRef.current;
    // Past a few px: a hit area overhanging the last line is not a cut.
    const mark = () => node.toggleAttribute('data-cut', node.scrollHeight - node.scrollTop - node.clientHeight > 4);
    mark();
    node.addEventListener('scroll', mark);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(mark) : null;
    observer?.observe(node);
    return () => {
      node.removeEventListener('scroll', mark);
      observer?.disconnect();
    };
  });
  // Runs before the card's focus rescue (a MutationObserver) looks for the signpost that has just gone.
  useLayoutEffect(() => {
    if (!expanded || !jumpRef.current || !noteTitle) return;
    jumpRef.current = false;
    focusAtTop(noteTitle);
  }, [expanded, noteTitle]);
  const openAtNote = () => {
    jumpRef.current = true;
    onOpen(true);
  };
  const words = toggleWords(expanded, signpost);
  return (
    <div className="wf-callout-body wf-psheet-body" ref={bodyRef} onScrollCapture={noteScroll} data-testid="map-sheet-body">
      <div className="wf-psheet-scroll" ref={scrollRef} data-testid="map-sheet-scroll">
        <div className="wf-psheet-first" ref={firstRef}>
          {parts.lead}
        </div>
        <div className="wf-psheet-foot">
          {parts.rating}
          {(!compact || (!expanded && signpost)) && (
          <div className="wf-psheet-morerow">
            {!compact && <SheetMore expanded={expanded} onToggle={onToggle} restId={restId} words={words} />}
            {!expanded && signpost && (
              <button
                type="button"
                className="wf-psheet-more wf-psheet-signpost"
                data-testid="map-sheet-signpost"
                aria-label={`${signpost}: open the access note`}
                onClick={openAtNote}
              >
                <span>{signpost}</span>
                <Chevron />
              </button>
            )}
          </div>
          )}
        </div>
        {expanded && (
          <div className="wf-psheet-rest" id={restId} ref={restRef} data-testid="map-sheet-rest">
            {parts.rest}
          </div>
        )}
      </div>
      <MapPlaceActions {...actions} />
    </div>
  );
}

SheetBody.propTypes = {
  parts: PropTypes.shape({ lead: PropTypes.node, rating: PropTypes.node, rest: PropTypes.node }).isRequired,
  actions: PropTypes.object.isRequired,
  expanded: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
  onOpen: PropTypes.func.isRequired,
  locKey: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  signpost: PropTypes.string,
  noteTitle: PropTypes.instanceOf(Element),
  restRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  restId: PropTypes.string.isRequired,
  /** The ⌄ is beside ✕ instead (the head draws it); this row is the access note's signpost alone. */
  compact: PropTypes.bool,
};
