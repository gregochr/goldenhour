/** The one note for failed map layers, and the hook that gathers them. */
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import MapLayerNote from '../components/map/MapLayerNote.jsx';
import { useLayerFailures } from '../hooks/useLayerFailures.js';

describe('MapLayerNote', () => {
  it('reloads the page from its Reload', () => {
    const reload = vi.fn();
    render(<MapLayerNote labels={['the place labels']} onDismiss={vi.fn()} mapPaneRef={{ current: null }} reload={reload} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('useLayerFailures', () => {
  // One test: a dismissal lasts for the life of the page, which here is the life of this file.
  it('names each failed layer once, in a fixed order, and stays quiet once dismissed, on a new mount too', () => {
    const { result, unmount } = renderHook(() => useLayerFailures());
    act(() => { result.current.report('the place labels'); });
    act(() => { result.current.report('the forecast colours'); });
    act(() => { result.current.report('the place labels'); });
    expect(result.current.labels).toEqual(['the forecast colours', 'the place labels']);

    act(() => { result.current.dismiss(); });
    expect(result.current.labels).toEqual([]);
    unmount();

    const again = renderHook(() => useLayerFailures());
    act(() => { again.result.current.report('the place labels'); });
    expect(again.result.current.labels).toEqual([]);
  });
});
