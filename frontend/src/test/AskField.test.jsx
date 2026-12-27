/**
 * What `AskField` claims about the surface it opens. What breaks if these fail: a button promises a dialog and opens a
 * sidebar, points `aria-controls` at something that does not exist, or advertises a `/` key that does nothing.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import AskField from '../components/ask/AskField.jsx';

const CLAIMS = ['aria-haspopup', 'aria-controls', 'aria-expanded', 'aria-keyshortcuts'];

/** Draws the field and returns the four claims, null where the attribute is absent. */
function claimsOf(props) {
  render(<AskField onOpen={() => {}} {...props} />);
  const field = screen.getByTestId('ask-field');
  return CLAIMS.map((name) => field.getAttribute(name));
}

describe('AskField claims', () => {
  it.each([
    ['nothing given: a dialog, closed', {}, ['dialog', null, 'false', null]],
    ['open sheet', { expanded: true }, ['dialog', null, 'true', null]],
    ['controls undefined is the same as not given', { controls: undefined, expanded: true }, ['dialog', null, 'true', null]],
    ['dock closed: no popup, no pointer', { controls: 'dock' }, [null, null, 'false', null]],
    ['dock open: points at it', { controls: 'dock', expanded: true }, [null, 'dock', 'true', null]],
    ['a null controls still counts as given', { controls: null, expanded: true }, [null, null, 'true', null]],
    ['key cap implies the key', { showKeyHint: true }, ['dialog', null, 'false', '/']],
    ['key without cap', { keyShortcut: true }, ['dialog', null, 'false', '/']],
    ['locked, popover shut: no pointer', { locked: true, upsellId: 'up' }, ['dialog', null, 'false', null]],
    ['locked, popover open', { locked: true, upsellOpen: true, upsellId: 'up' }, ['dialog', 'up', 'true', null]],
    [
      'locked ignores expanded, controls and the key',
      { locked: true, expanded: true, controls: 'dock', showKeyHint: true, keyShortcut: true },
      ['dialog', null, 'false', null],
    ],
  ])('%s', (_name, props, expected) => {
    expect(claimsOf(props)).toEqual(expected);
  });
});
