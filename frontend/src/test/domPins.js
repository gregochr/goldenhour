/** Small DOM read-outs shared by the map chrome pin suites (frontend-debt-plan.md, batch V1). */

/** Every attribute of an element, by name, so an attribute that appears or goes is caught. */
export const attrsOf = (el) => Object.fromEntries(Array.from(el.attributes, (a) => [a.name, a.value]));

/** One name for a child node: its test id, else its class, else its tag (a text node reads as its text). */
const nameOf = (node) => (node.nodeType === Node.TEXT_NODE
  ? `"${node.textContent}"`
  : node.dataset?.testid ?? node.getAttribute('class') ?? node.tagName.toLowerCase());

/** The names of an element's child nodes, in order. */
export const outlineOf = (el) => Array.from(el.childNodes, nameOf);
