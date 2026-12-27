import { createRef } from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import AskInputRow from '../components/ask/AskInputRow.jsx';
import { cancelAskTypeahead, startAskTypeahead } from '../utils/askTypeahead.js';
import { typeKeys, noneSwallowed } from './askTypeaheadHelpers.js';

const askState = vi.hoisted(() => ({ value: {} }));
vi.mock('../context/AskContext.jsx', () => ({ useAsk: () => askState.value }));
vi.mock('../hooks/useAskRequestContext.js', () => ({
  default: () => ({ regionIds: [], windowId: null, windowLabel: null, viewLabel: 'Plan' }),
}));

const mount = (ask) => {
  askState.value = { phase: 'empty', asked: null, typedDisabled: false, ...ask };
  const inputRef = createRef();
  render(<AskInputRow inputRef={inputRef} view="plan" viewLabel="Plan" />);
  return screen.getByTestId('ask-input');
};

afterEach(() => {
  cleanup();
  cancelAskTypeahead();
});

describe('AskInputRow and the typeahead buffer', () => {
  it('seeds the field with the keys typed before it mounted, caret at the end', () => {
    startAskTypeahead();
    typeKeys('Best sunset');
    const input = mount({});
    expect(input).toHaveValue('Best sunset');
    expect(input.selectionStart).toBe('Best sunset'.length);
    // Taken: the buffer has stopped.
    expect(noneSwallowed(typeKeys('x'))).toBe(true);
  });

  it('starts empty when nothing was buffered', () => {
    expect(mount({})).toHaveValue('');
  });

  it('typed questions off: the buffer is cancelled and the field stays empty', () => {
    startAskTypeahead();
    typeKeys('lost');
    const input = mount({ typedDisabled: true });
    expect(input).toHaveValue('');
    expect(noneSwallowed(typeKeys('x'))).toBe(true);
  });
});
