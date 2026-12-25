import { describe, it, expect } from 'vitest';
import { controlObstacles } from '../utils/placePanelObstacles.js';

describe('controlObstacles', () => {
  it('finds nothing around a map container that is in no chrome root', () => {
    const container = document.createElement('div');

    expect(controlObstacles(container, { x: 800, y: 500 }, 384)).toEqual([]);
  });
});
