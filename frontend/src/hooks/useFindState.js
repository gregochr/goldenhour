import { useState } from 'react';

/**
 * Whether Find is open, and what is typed into it as it opens. {@code null} is closed; a string, possibly empty, is
 * open.
 *
 * <p>State only, with no effects: {@code closeShellLayers} (`useShellLayerState`) clears it during render, and
 * `useAreaFind` reads it above everything else Find does (`shell-app-split-plan.md` §3.2). The key, the focus and the
 * picks are `useFindKeys` and `useFindPicks`.
 *
 * @returns {[?string, function]} the seed and its setter, as {@code useState} gives them
 */
export default function useFindState() {
  return useState(null);
}
