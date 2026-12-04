import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Production's compose file must not publish Postgres to the LAN and must cap the backend's memory.
 *
 * <p>No YAML parser is a frontend dependency, so this is a block-scoped text parse: a service is a
 * two-space-indented key under `services:`, and its block runs to the next such key.
 */
const servicesOf = (relativePath) => {
  const lines = readFileSync(resolve(process.cwd(), relativePath), 'utf8').split('\n');
  const start = lines.findIndex((l) => l === 'services:');
  expect(start, `${relativePath} must have a services: block`).toBeGreaterThan(-1);
  const services = {};
  let current = null;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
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

const services = servicesOf('../docker-compose.yml');
const uncommented = (name) => services[name].filter((l) => !/^\s*#/.test(l));

describe('docker-compose.yml hardening', () => {
  it('binds every published port of goldenhour-db to 127.0.0.1', () => {
    const lines = uncommented('goldenhour-db');
    const at = lines.findIndex((l) => /^ {4}ports:\s*$/.test(l));
    expect(at, 'goldenhour-db must declare ports:').toBeGreaterThan(-1);
    const ports = [];
    for (const l of lines.slice(at + 1)) {
      const item = l.match(/^ {6}- (.+)$/);
      if (!item) break;
      ports.push(item[1].replace(/["']/g, '').trim());
    }
    expect(ports.length).toBeGreaterThan(0);
    for (const p of ports) {
      expect(p, `port ${p} must be loopback-bound`).toMatch(/^127\.0\.0\.1:/);
    }
  });

  it('caps goldenhour-backend memory and sizes the heap against the cap', () => {
    const body = uncommented('goldenhour-backend').join('\n');
    expect(body).toMatch(/^ {4}mem_limit: \S+\s*$/m);
    expect(body).toMatch(/JAVA_TOOL_OPTIONS: >-[\s\S]*?-XX:MaxRAMPercentage=\d+/);
  });
});
