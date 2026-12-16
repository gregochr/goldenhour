/**
 * Escapes every character that is special in a regular expression, backslash included, so a string can be embedded
 * in `new RegExp(...)` as a literal.
 *
 * @param {string} text the literal text
 * @returns {string} the escaped text
 */
export const regexEscape = (text) => text.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
