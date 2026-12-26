import { describe, it, expect } from 'vitest';
import { emailProblem, panelNaming } from '../utils/userAdmin.js';

describe('emailProblem', () => {
  it('asks for an address, then for a well-formed one, and otherwise says nothing', () => {
    expect(emailProblem('')).toBe('Email address is required.');
    expect(emailProblem('jane')).toBe('Please enter a valid email address.');
    expect(emailProblem('jane@example.com')).toBeNull();
  });
});

describe('panelNaming', () => {
  const anna = { id: 1, username: 'anna_r' };

  it.each([
    ['nothing open', { adding: false, selectedUser: null, mode: 'view' },
      { panelLabel: 'Reader', backLabel: 'Users', inSubMode: false, selectionKey: null, focusKey: 'null:view' }],
    ['a reader', { adding: false, selectedUser: anna, mode: 'view' },
      { panelLabel: 'Reader anna_r', backLabel: 'Users', inSubMode: false, selectionKey: 1, focusKey: '1:view' }],
    ['a reader being edited', { adding: false, selectedUser: anna, mode: 'edit' },
      { panelLabel: 'Reader anna_r', backLabel: 'anna_r', inSubMode: true, selectionKey: 1, focusKey: '1:edit' }],
    ['Add user', { adding: true, selectedUser: null, mode: 'view' },
      { panelLabel: 'Add user', backLabel: 'Users', inSubMode: false, selectionKey: 'add', focusKey: 'add:add' }],
  ])('names %s', (_name, args, names) => {
    expect(panelNaming(args)).toEqual(names);
  });
});
