import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ChunkErrorBoundary from '../components/shared/ChunkErrorBoundary.jsx';
import asChunkLoad from '../utils/chunkLoad.js';

/** A lazy chunk that did not arrive, as `asChunkLoad` marks it. */
function Boom() {
  throw Object.assign(new Error('chunk gone'), { isChunkLoadError: true });
}

/** A bug in code that did arrive. */
function Bug() {
  throw new Error('render bug');
}

function setup(props = {}, child = <Boom />) {
  return render(<ChunkErrorBoundary {...props}>{child}</ChunkErrorBoundary>);
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ChunkErrorBoundary', () => {
  it('renders its children untouched while nothing has failed', () => {
    setup({}, <p>fine</p>);
    expect(screen.getByText('fine')).toBeInTheDocument();
    expect(screen.queryByTestId('chunk-error')).toBeNull();
  });

  it('defaults to a compact inline block naming the generic surface', () => {
    setup({ id: 'dock-1' });
    expect(screen.getByTestId('chunk-error')).toHaveTextContent("Couldn't load this part of the app. Check your connection, then reload.");
    const dock = screen.getByRole('complementary', { name: 'this part of the app' });
    expect(dock).toHaveAttribute('id', 'dock-1');
  });

  it('names the failed surface in the message and heading', () => {
    setup({ label: 'Settings' });
    expect(screen.getByTestId('chunk-error')).toHaveTextContent("Couldn't load Settings. Check your connection, then reload.");
  });

  it('page variant fills the screen without a dialog', () => {
    setup({ variant: 'page' });
    expect(screen.getByTestId('chunk-error')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('overlay variant is a labelled modal dialog portalled to the body', () => {
    const { container } = setup({ variant: 'overlay', label: 'Ask' });
    const dialog = screen.getByRole('dialog', { name: 'Ask' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(container).not.toContainElement(dialog);
    expect(document.body).toContainElement(dialog);
  });

  it('renders nothing for a failure while closed', () => {
    setup({ open: false });
    expect(screen.queryByTestId('chunk-error')).toBeNull();
  });

  it('calls the supplied reload instead of reloading the page', () => {
    const reload = vi.fn();
    setup({ reload });
    fireEvent.click(screen.getByTestId('chunk-error-reload'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('offers Close only when onClose is given', () => {
    const { unmount } = setup();
    expect(screen.queryByTestId('chunk-error-close')).toBeNull();
    unmount();
    setup({ onClose: vi.fn() });
    expect(screen.getByTestId('chunk-error-close')).toBeInTheDocument();
  });

  it('does not send a reader to check the connection for a bug in code that arrived', () => {
    setup({ label: 'Settings' }, <Bug />);
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong with Settings. Reload to try again.');
    expect(screen.getByTestId('chunk-error-reload')).toBeInTheDocument();
  });

  it('tells its owner what failed to load, and only for a failed load', () => {
    const onFailed = vi.fn();
    const { unmount } = setup({ variant: 'silent', label: 'the forecast colours', onFailed });
    expect(onFailed).toHaveBeenCalledWith('the forecast colours');
    expect(screen.queryByTestId('chunk-error')).toBeNull();
    unmount();
    onFailed.mockClear();
    setup({ variant: 'silent', label: 'x', onFailed }, <Bug />);
    expect(onFailed).not.toHaveBeenCalled();
  });

  it('under another layer is not modal, takes no focus and leaves Escape to that layer', () => {
    const onClose = vi.fn();
    setup({ variant: 'overlay', label: 'Search', onClose, stacked: true });
    expect(screen.getByRole('dialog', { name: 'Search' })).not.toHaveAttribute('aria-modal');
    expect(screen.getByTestId('chunk-error-reload')).not.toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('ends the error state with the shared close control, named for what it closes', () => {
    setup({ onClose: vi.fn(), label: 'Ask PhotoCast' });
    const button = screen.getByRole('button', { name: 'Close Ask PhotoCast' });
    expect(button).toBe(screen.getByTestId('chunk-error-close'));
    expect(button).toHaveClass('wf-close');
  });

  describe('Close focus return', () => {
    let rafCallbacks;

    beforeEach(() => {
      rafCallbacks = [];
      vi.stubGlobal('requestAnimationFrame', (cb) => { rafCallbacks.push(cb); return rafCallbacks.length; });
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('calls onClose and returns focus to the control that opened the surface', () => {
      const opener = document.createElement('button');
      document.body.appendChild(opener);
      opener.focus();
      const focusSpy = vi.spyOn(opener, 'focus');
      const onClose = vi.fn();
      setup({ onClose, variant: 'inline' });

      fireEvent.click(screen.getByTestId('chunk-error-close'));
      expect(onClose).toHaveBeenCalledTimes(1);
      act(() => rafCallbacks.forEach((cb) => cb()));
      expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
      opener.remove();
    });

    it('leaves the overlay to hand focus back once, with no second move a frame later', () => {
      setup({ onClose: vi.fn(), variant: 'overlay' });
      fireEvent.click(screen.getByTestId('chunk-error-close'));
      expect(rafCallbacks).toHaveLength(0);
    });

    it('does not move focus when the opener has left the page by the next frame', () => {
      const opener = document.createElement('button');
      document.body.appendChild(opener);
      opener.focus();
      const focusSpy = vi.spyOn(opener, 'focus');
      setup({ onClose: vi.fn() });

      fireEvent.click(screen.getByTestId('chunk-error-close'));
      opener.remove();
      act(() => rafCallbacks.forEach((cb) => cb()));
      expect(focusSpy).not.toHaveBeenCalled();
    });

    it('schedules no focus return when focus was on the body', () => {
      document.activeElement?.blur?.();
      const onClose = vi.fn();
      setup({ onClose });

      fireEvent.click(screen.getByTestId('chunk-error-close'));
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(rafCallbacks).toHaveLength(0);
    });
  });
});

describe('ChunkErrorBoundary onlyChunkErrors', () => {
  const loadError = async () => asChunkLoad(Promise.reject(new Error('gone'))).catch((error) => error);

  function Throws({ error }) {
    throw error;
  }

  it('catches a rejected import marked by asChunkLoad', async () => {
    setup({ onlyChunkErrors: true }, <Throws error={await loadError()} />);
    expect(screen.getByTestId('chunk-error')).toBeInTheDocument();
  });

  it('hands a render bug to the boundary above', () => {
    render(
      <ChunkErrorBoundary variant="page" label="outer">
        <ChunkErrorBoundary label="inner" onlyChunkErrors>
          <Bug />
        </ChunkErrorBoundary>
      </ChunkErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong with outer.');
  });

  it('turns a non-Error rejection into an Error that still carries the mark', async () => {
    const error = await asChunkLoad(Promise.reject('offline')).catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('offline');
    expect(error.isChunkLoadError).toBe(true);
  });
});
