import { vi } from 'vitest';

/** jsdom measures nothing, so an element's height is read off the first of `heights`' class names it carries, else 0. */
export const stubHeightsByClass = (heights) => vi.spyOn(Element.prototype, 'getBoundingClientRect')
  .mockImplementation(function rect() {
    const height = Object.entries(heights).find(([cls]) => this.classList?.contains(cls))?.[1] ?? 0;
    return {
      height, width: 0, top: 0, left: 0, right: 0, bottom: height, x: 0, y: 0, toJSON: () => ({}),
    };
  });
