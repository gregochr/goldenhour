import {
  describe, it, expect, vi,
} from 'vitest';
import { renderHook } from '@testing-library/react';
import useShellCloseEdges from '../hooks/useShellCloseEdges.js';

const CLOSED = { settingsOpen: false, operationsShown: false };

const mount = (initial = CLOSED) => {
  const closeShellLayers = vi.fn();
  const view = renderHook((props) => useShellCloseEdges({ ...props, closeShellLayers }), { initialProps: initial });
  return { ...view, closeShellLayers };
};

describe.each(['settingsOpen', 'operationsShown'])('useShellCloseEdges on %s', (edge) => {
  it('closes the layers once on the rising edge, and not while it stands or as it falls', () => {
    const { rerender, closeShellLayers } = mount();
    expect(closeShellLayers).not.toHaveBeenCalled();

    rerender({ ...CLOSED, [edge]: true });
    expect(closeShellLayers).toHaveBeenCalledTimes(1);
    rerender({ ...CLOSED, [edge]: true });
    rerender(CLOSED);
    expect(closeShellLayers).toHaveBeenCalledTimes(1);

    rerender({ ...CLOSED, [edge]: true });
    expect(closeShellLayers).toHaveBeenCalledTimes(2);
  });

  it('is not an edge when already up at mount', () => {
    const { closeShellLayers } = mount({ ...CLOSED, [edge]: true });

    expect(closeShellLayers).not.toHaveBeenCalled();
  });
});
