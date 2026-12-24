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
    const { result } = mount({ areaSheet: {}, areaFromFindRef: { current: true }, shellRef });

    expect(result.current()).toBe(shellRef.current.firstChild);
  });

  it.each([
    ['the sheet was not from Find', false, true],
    ['there is no Find button', true, false],
  ])('leaves the restore alone when %s', (_name, fromFind, find) => {
    const { result } = mount({ areaSheet: {}, areaFromFindRef: { current: fromFind }, shellRef: shell({ find }) });

    expect(result.current()).toBeNull();
  });

  it('spends the flag once the sheet has gone, not before', () => {
    const areaFromFindRef = { current: true };
    const shellRef = shell();
    const { rerender } = mount({ areaSheet: {}, areaFromFindRef, shellRef });
    expect(areaFromFindRef.current).toBe(true);

    rerender({ areaSheet: null, areaFromFindRef, shellRef });

    expect(areaFromFindRef.current).toBe(false);
  });
});
