import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Block-scoped text parse of a compose file, shared by the compose tests. No YAML parser is a frontend
 * dependency, so a service is a two-space-indented key under `services:`, and its block runs to the next
 * such key. Returns `{ serviceName: [lines] }`.
 */
export const servicesOf = (relativePath) => {
  const lines = readFileSync(resolve(process.cwd(), relativePath), 'utf8').split('\n');
  const start = lines.findIndex((l) => l === 'services:');
  if (start < 0) throw new Error(`${relativePath} must have a services: block`);
  const services = {};
  let current = null;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break; // next top-level key (volumes:, networks:)
    const key = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (key) {
      current = key[1];
      services[current] = [];
    } else if (current) {
      services[current].push(line);
    }
  }
  return services;
};
