import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatEmptyCell from '../components/heatstrip/HeatEmptyCell.jsx';
import { EMPTY_CELL_COPY } from '../utils/windowFirstMatrix.js';

afterEach(cleanup);

describe('HeatEmptyCell', () => {
  it('draws the matrix\'s words for a hole it explains, placed on its cell', () => {
    render(<HeatEmptyCell copy="No sunset" column={4} row={2} goneSunrise={null} />);
    const cell = screen.getByTestId('wf-heat-empty');
    expect(cell).toHaveClass('wf-hgap');
    expect(cell.style.getPropertyValue('--c')).toBe('4');
    expect(cell.style.getPropertyValue('--r')).toBe('2');
    expect(cell.querySelector('span').textContent).toBe('No sunset');
    expect(cell.children).toHaveLength(1);
  });

  it('draws a silent hole with no words at all', () => {
    render(<HeatEmptyCell copy={null} column={1} row={3} goneSunrise={null} />);
    const cell = screen.getByTestId('wf-heat-empty');
    expect(cell.children).toHaveLength(0);
    expect(cell.textContent).toBe('');
  });

  it('draws an empty string as a silent hole too', () => {
    render(<HeatEmptyCell copy="" column={1} row={3} />);
    expect(screen.getByTestId('wf-heat-empty').children).toHaveLength(0);
  });

  it('says this morning has gone with home\'s sunrise time', () => {
    render(<HeatEmptyCell copy={EMPTY_CELL_COPY.morningGone} column={2} row={1} goneSunrise="05:20" />);
    const note = screen.getByTestId('wf-heat-gone');
    expect(note).toHaveClass('wf-hgone');
    expect(note.style.getPropertyValue('--c')).toBe('2');
    expect(note.style.getPropertyValue('--r')).toBe('1');
    expect(note.textContent).toBe('Sunrise 05:20 · , gone');
    expect(screen.queryByTestId('wf-heat-empty')).toBeNull();
  });

  it('says the word alone when there is no sunrise time to print', () => {
    render(<HeatEmptyCell copy={EMPTY_CELL_COPY.morningGone} column={2} row={1} goneSunrise={null} />);
    expect(screen.getByTestId('wf-heat-gone').textContent).toBe('Sunrise · , gone');
  });

  it('hides the separator from the tree and speaks a comma instead', () => {
    render(<HeatEmptyCell copy={EMPTY_CELL_COPY.morningGone} column={2} row={1} goneSunrise="05:20" />);
    const [dot, comma] = screen.getByTestId('wf-heat-gone').querySelectorAll('span');
    expect(dot).toHaveAttribute('aria-hidden', 'true');
    expect(dot.textContent).toBe(' · ');
    expect(comma).toHaveClass('sr-only');
    expect(comma.textContent).toBe(', ');
  });
});
