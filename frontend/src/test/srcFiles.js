import fs from 'node:fs';
import path from 'node:path';

const SRC = path.resolve(__dirname, '..');

/**
 * Every non-test source file under `src/` with one of the given extensions, as `{ file, text }` (`file` is relative to
 * `src/`, with forward slashes). The test folder is skipped: its assertions legitimately quote what the source must not.
 *
 * @param {string[]} extensions e.g. ['.js', '.jsx']
 * @returns {{file: string, text: string}[]}
 */
export function sourceFiles(extensions) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'test' && dir === SRC) continue;
        walk(full);
      } else if (extensions.includes(path.extname(entry.name))) {
        out.push({
          file: path.relative(SRC, full).split(path.sep).join('/'),
          text: fs.readFileSync(full, 'utf8'),
        });
      }
    }
  };
  walk(SRC);
  return out;
}
