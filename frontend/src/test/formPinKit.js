import { fireEvent, screen } from '@testing-library/react';

/*
 * Reads what a panel draws, in document order, for the location and region form and panel pins. It imports no
 * mocked module, so any suite may use it.
 */

/** The words of an element, without the children that are controls. */
const words = (el) => el.textContent.replace(/\s+/g, ' ').trim();

const attr = (el, name) => el.getAttribute(name);

/** Every attribute of a control that decides what it takes and how it looks to the reader. */
function control(el) {
  const out = { id: el.dataset.testid ?? words(el) };
  if (el.tagName !== 'BUTTON') out.value = el.type === 'checkbox' ? el.checked : el.value;
  ['type', 'placeholder', 'aria-pressed', 'aria-disabled', 'aria-label', 'aria-invalid'].forEach((name) => {
    if (el.hasAttribute(name)) out[name] = attr(el, name);
  });
  if (el.disabled) out.disabled = true;
  if (el.readOnly) out.readOnly = true;
  return out;
}

/**
 * The panel as one ordered list: `label:` for headings of fields and legends, the text of every paragraph as
 * `p:` (an error as `alert[testid]:`), and every control with its state.
 */
export function outline(root) {
  const nodes = root.querySelectorAll(
    'label, legend, span.block, p, input, select, button, a, h2',
  );
  return [...nodes].map((el) => {
    if (el.matches('input, select, button')) return control(el);
    if (el.matches('a')) return `a:${words(el)}:${attr(el, 'href')}`;
    if (el.getAttribute('role') === 'alert') return `alert[${el.dataset.testid}]:${words(el)}`;
    if (el.matches('p')) return `p:${words(el)}`;
    if (el.matches('h2')) return `h2:${words(el)}`;
    if (el.matches('label') && el.querySelector('input')) return `check:${words(el)}`;
    return `label:${words(el)}`;
  });
}

/** The test ids under a node, in document order. */
export const testIds = (root) => [...root.querySelectorAll('[data-testid]')].map((el) => el.dataset.testid);

export const byId = (id) => screen.getByTestId(id);
export const type = (id, value) => fireEvent.change(byId(id), { target: { value } });
export const press = (id) => fireEvent.click(byId(id));

/** Gives each mocked API call of the Locations view its ordinary answer; `answers` names them. */
export function answerWith(mocks, answers) {
  Object.entries(answers).forEach(([name, value]) => mocks[name].mockResolvedValue(value));
}
