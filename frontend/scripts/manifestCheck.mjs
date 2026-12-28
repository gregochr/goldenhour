// The home-screen app's manifest, checked in the built output (foldable-layout-plan.md §7.2). Pure: the caller says how
// a built file is read.

/**
 * What is wrong with the built manifest, if anything.
 *
 * @param {string} html `dist/index.html`
 * @param {(path: string) => ?string} read a built file by its path below `dist`, or null when it was not built
 * @returns {string[]} one sentence per fault; empty when the app can be added to a home screen
 */
export function manifestViolations(html, read) {
  const link = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).find((tag) => /\brel="manifest"/i.test(tag));
  const href = link && /\bhref="\/?([^"]*)"/i.exec(link)?.[1];
  if (!href) return ['index.html links no web-app manifest'];
  const text = read(href);
  if (text == null) return [`the linked manifest /${href} was not built`];
  const manifest = JSON.parse(text);
  const faults = [];
  if (manifest.display !== 'standalone') faults.push(`the manifest's display is ${manifest.display}, not standalone`);
  for (const key of ['name', 'start_url', 'scope']) {
    if (!manifest[key]) faults.push(`the manifest has no ${key}`);
  }
  if (!manifest.icons?.length) faults.push('the manifest names no icon');
  for (const icon of manifest.icons ?? []) {
    const path = icon.src.replace(/^\//, '');
    if (read(path) == null) faults.push(`the manifest's icon /${path} was not built`);
  }
  return faults;
}
