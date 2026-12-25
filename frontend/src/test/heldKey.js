import { fireEvent, act } from '@testing-library/react';

/**
 * Enter as a browser delivers it to a button: each keydown clicks unless the handler prevented it, and a held key
 * keeps sending keydowns marked {@code repeat}. jsdom does none of the clicking itself.
 */
export const pressEnter = (button, { repeat = false } = {}) => act(async () => {
  if (fireEvent.keyDown(button, { key: 'Enter', repeat })) fireEvent.click(button);
});
