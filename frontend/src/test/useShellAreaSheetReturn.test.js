import {
  describe, it, expect, afterEach,
} from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import useShellAreaSheetReturn from '../hooks/useShellAreaSheetReturn.js';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const shell = ({ find = true } = {}) => {
  const root = document.createElement('div');
  root.innerHTML = find ? '<button data-testid="window-first-search"></button>' : '';
  document.body.appendChild(root);
  return { current: root };
};

const mount = (given) => renderHook((props) => useShellAreaSheetReturn(props), { initialProps: given });

describe('useShellAreaSheetReturn', () => {
  it('returns to Find for a sheet a Find pick opened', () => {
    const shellRef = shell();
    const { result } = mount({ areaSheet: {}, shellRef });
    result.current.areaFromFindRef.current = true;

    expect(result.current.areaSheetFallback()).toBe(shellRef.current.firstChild);
  });

  it.each([
    ['the sheet was not from Find', false, true],
    ['there is no Find button', true, false],
  ])('leaves the restore alone when %s', (_name, fromFind, find) => {
    const { result } = mount({ areaSheet: {}, shellRef: shell({ find }) });
    result.current.areaFromFindRef.current = fromFind;

    expect(result.current.areaSheetFallback()).toBeNull();
  });

  it('spends the flag once the sheet has gone, not before, and keeps the two refs across renders', () => {
    const shellRef = shell();
    const { result, rerender } = mount({ areaSheet: {}, shellRef });
    const { areaFromFindRef, areaOpenerRef } = result.current;
    areaFromFindRef.current = true;
    rerender({ areaSheet: { id: 2 }, shellRef });
    expect(areaFromFindRef.current).toBe(true);

    rerender({ areaSheet: null, shellRef });

    expect(areaFromFindRef.current).toBe(false);
    expect(result.current.areaFromFindRef).toBe(areaFromFindRef);
    expect(result.current.areaOpenerRef).toBe(areaOpenerRef);
  });
});
