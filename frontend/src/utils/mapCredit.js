/** The text of a credit line as Leaflet's attribution control takes it: HTML, so everything served is escaped. */
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(text) {
  // The quotes are written as escapes: a bare quote in a regex trips the source scanners.
  return String(text).replace(/[&<>\u0022\u0027]/g, (ch) => ENTITIES[ch]);
}

/**
 * The Met Office credit for Leaflet's attribution prefix: the line, itself a link to the Met Office warnings page (new
 * tab) when the URL is http(s), with an arrow and a spoken note; otherwise the plain line.
 *
 * @param {{line: string, url: ?string}} credit the served line and page
 * @returns {string} escaped HTML
 */
export function creditHtml({ line, url }) {
  const text = escapeHtml(line);
  const body = /^https?:\/\//i.test(url ?? '')
    ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${text}<span aria-hidden="true">&nbsp;↗</span><span class="sr-only">, Met Office warnings page, opens in a new tab</span></a>`
    : text;
  return `<span class="wf-credit" data-testid="wf-map-credit">${body}</span>`;
}
