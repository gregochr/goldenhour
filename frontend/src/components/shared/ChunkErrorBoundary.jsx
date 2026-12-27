import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import useBackLayer from '../../hooks/useBackLayer.js';
import ChunkFailurePanel, { loadFailureText, renderFailureText } from './ChunkFailurePanel.jsx';

/**
 * Registers the overlay with the Back-closes-dialogs engine while it is on screen (the boundary is a class,
 * so it cannot call a hook). Back runs the same close as the Close control; with no `onClose` the overlay
 * has no way out, so Back is absorbed.
 *
 * @param {object} props
 * @param {?function} props.onBack
 * @returns {null}
 */
function OverlayBackLayer({ onBack }) {
  useBackLayer({ open: true, onBack, mode: onBack ? 'close' : 'block' });
  return null;
}

OverlayBackLayer.propTypes = { onBack: PropTypes.func };

/** Whether focus is on nothing: no element, or one of the two nodes a lost focus lands on. */
const nowhere = (el) => !el || el === document.body || el === document.documentElement;

/**
 * The overlay variant's dialog, portalled to <body> as `BottomSheet` is: the shell makes the app container `inert`
 * while Ask's sheet is open, and an overlay left inside it could be neither clicked nor focused.
 *
 * <p>Escape runs `onClose` (a layout effect, so an early press is not lost, and `preventDefault` so nothing under the
 * dialog answers the same press). Focus goes to Reload, and when the dialog goes, by whichever route (Close, Escape,
 * Back), to whatever opened it, or to `restoreFocus` where the opener has gone, but only if focus is then nowhere.
 *
 * <p>{@code stacked}: another layer is above, so no {@code aria-modal}, and Escape and focus are that layer's.
 */
function OverlayDialog({
  label, describedBy, onClose, backLayer, opener, restoreFocus, stacked, children,
}) {
  const dialogRef = useRef(null);
  const latest = useRef({ opener, restoreFocus });
  useLayoutEffect(() => { latest.current = { opener, restoreFocus }; });

  useLayoutEffect(() => {
    if (!onClose || stacked) return undefined;
    const onKeyDown = (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, stacked]);

  // Passive: the boundary's `componentDidCatch` reads where focus was before this moves it.
  useEffect(() => {
    if (!stacked) dialogRef.current?.querySelector('[data-testid="chunk-error-reload"]')?.focus();
  }, [stacked]);

  useEffect(() => () => {
    if (!nowhere(document.activeElement) || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    const from = latest.current.opener();
    const target = from?.isConnected && !nowhere(from) ? from : latest.current.restoreFocus?.();
    target?.focus({ preventScroll: true });
  }, []);

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal={stacked ? undefined : 'true'}
      aria-label={label}
      aria-describedby={describedBy}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      {backLayer && <OverlayBackLayer onBack={onClose} />}
      <div className="app-scrim absolute inset-0" />
      <div className="relative bg-surface border border-line rounded-lg max-w-sm w-full">{children}</div>
    </div>,
    document.body,
  );
}

OverlayDialog.propTypes = {
  label: PropTypes.string.isRequired,
  describedBy: PropTypes.string.isRequired,
  onClose: PropTypes.func,
  backLayer: PropTypes.bool.isRequired,
  opener: PropTypes.func.isRequired,
  restoreFocus: PropTypes.func,
  stacked: PropTypes.bool.isRequired,
  children: PropTypes.node.isRequired,
};

/** Numbers each boundary, so its message can be named by an id. */
let boundaries = 0;

/**
 * Catches a failed lazy chunk (a rejected {@code import()}: a stale tab after a deploy, a flaky or
 * offline connection) so it takes down only the surface that wanted the chunk, not the whole app.
 *
 * <p>React unmounts the entire root for an uncaught render error, and a rejected {@code lazy()} import
 * is rethrown at render. Put this OUTSIDE the {@code Suspense} that wraps the lazy component. A
 * {@code lazy()} caches its rejection, so retrying in place cannot work: the way out is a reload (and
 * {@code onClose}, for a surface that can simply be dismissed).
 *
 * <p>A failed load ({@code utils/chunkLoad.js}) says to check the connection; anything else caught here (a bug in a
 * surface without {@code onlyChunkErrors}) says only that something went wrong. The message is a
 * {@code role="alert"}, so a screen reader hears it arrive.
 *
 * <p>A class because React has no hook form of an error boundary.
 *
 * @param {object} props
 * @param {React.ReactNode} props.children the lazily loaded surface (inside its own Suspense)
 * @param {string} [props.label] what failed to load, as it reads mid-sentence
 * @param {'page'|'overlay'|'inline'|'block'|'silent'} [props.variant] `page` fills the screen (auth pages), `overlay`
 *        is a modal dialog over a scrim (settings, Find, the area sheet, Ask sheet), `inline` is the Ask dock's
 *        column, `block` is a panel in the flow of a view or a section (the map view, Operations, the heat strip),
 *        `silent` draws nothing and leaves the message to `onFailed`'s owner (the map's layers)
 * @param {function} [props.onClose] offers a ✕ ("Close <label>") that calls this; Escape does too in an overlay
 * @param {function(string): void} [props.onFailed] told the label when a chunk failed to load
 * @param {boolean} [props.stacked] for `overlay`: another layer is above it
 * @param {function} [props.reload] defaults to reloading the page (overridable for tests: jsdom
 *        cannot stub {@code window.location.reload})
 * @param {boolean} [props.open] when false, a failure renders nothing (default true)
 * @param {boolean} [props.backLayer] whether a failed overlay registers its own Back layer (default true; false
 *        where the owner already registers one from its open state, as the shell does for Find, the area sheet
 *        and Ask's sheet)
 * @param {string} [props.id] DOM id for the inline variant (the Ask dock's, for {@code aria-controls})
 * @param {boolean} [props.onlyChunkErrors] rethrow anything that is not a failed load (`utils/chunkLoad.js`),
 *        so a render bug still reaches the boundary above, which has a better way out of it
 * @param {function(): ?Element} [props.restoreFocus] for `overlay`: where focus goes on closing if the opener has
 *        gone
 */
export default class ChunkErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false, error: null };
    this.handleReload = this.handleReload.bind(this);
    this.handleClose = this.handleClose.bind(this);
    this.readOpener = () => this.opener;
    this.opener = null;
    boundaries += 1;
    this.messageId = `chunk-error-message-${boundaries}`;
  }

  static getDerivedStateFromError(error) {
    return { failed: true, error };
  }

  componentDidCatch(error) {
    console.error('Lazy chunk failed to load', error);
    // Where focus was when the surface failed (the control that opened it), for Close.
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const { onFailed, label } = this.props;
    if (error?.isChunkLoadError) onFailed?.(label);
  }

  handleClose() {
    const { onClose, variant } = this.props;
    onClose?.();
    // The overlay's dialog hands focus back itself, as it goes (`OverlayDialog`), and only if focus is then nowhere.
    const { opener } = this;
    if (variant !== 'overlay' && opener && opener !== document.body) {
      requestAnimationFrame(() => { if (opener.isConnected) opener.focus({ preventScroll: true }); });
    }
  }

  handleReload() {
    const { reload } = this.props;
    if (reload) reload();
    else window.location.reload();
  }

  render() {
    const {
      children, label = 'this part of the app', onlyChunkErrors = false, open = true,
    } = this.props;
    const { failed, error } = this.state;
    if (!failed) return children;
    // Thrown from a boundary's own render, this goes to the boundary above.
    if (onlyChunkErrors && !error?.isChunkLoadError) throw error;
    // A surface that stays mounted while closed (Ask's sheet) shows its failure only while it is open.
    return open ? this.renderSurface(label) : null;
  }

  /** The message and its controls, the same in every variant. */
  renderBody(label) {
    const { variant = 'inline', onClose = undefined } = this.props;
    const { error } = this.state;
    return (
      <ChunkFailurePanel
        messageId={this.messageId}
        message={(error?.isChunkLoadError ? loadFailureText : renderFailureText)(label)}
        onReload={this.handleReload}
        onClose={onClose ? this.handleClose : undefined}
        closeLabel={`Close ${label}`}
        escape={variant === 'overlay'}
      />
    );
  }

  /** The body in the variant's own frame. */
  renderSurface(label) {
    const { variant = 'inline', id = undefined } = this.props;
    if (variant === 'silent') return null;
    const body = this.renderBody(label);
    if (variant === 'page') return <div className="min-h-screen flex items-center justify-center">{body}</div>;
    if (variant === 'overlay') return this.renderOverlay(label, body);
    if (variant === 'block') {
      return <div className="my-4 max-w-sm mx-auto w-[calc(100%-2rem)] bg-surface border border-line rounded-lg">{body}</div>;
    }
    return <aside id={id} className="wf-ask-dock" aria-label={label}>{body}</aside>;
  }

  renderOverlay(label, body) {
    const {
      onClose = undefined, backLayer = true, restoreFocus = undefined, stacked = false,
    } = this.props;
    return (
      <OverlayDialog
        label={label}
        describedBy={this.messageId}
        onClose={onClose ? this.handleClose : undefined}
        backLayer={backLayer}
        opener={this.readOpener}
        restoreFocus={restoreFocus}
        stacked={stacked}
      >
        {body}
      </OverlayDialog>
    );
  }
}

ChunkErrorBoundary.propTypes = {
  children: PropTypes.node.isRequired,
  label: PropTypes.string,
  variant: PropTypes.oneOf(['page', 'overlay', 'inline', 'block', 'silent']),
  onClose: PropTypes.func,
  onFailed: PropTypes.func,
  stacked: PropTypes.bool,
  reload: PropTypes.func,
  id: PropTypes.string,
  open: PropTypes.bool,
  backLayer: PropTypes.bool,
  onlyChunkErrors: PropTypes.bool,
  restoreFocus: PropTypes.func,
};
