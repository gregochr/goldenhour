import { describe, it, expect } from 'vitest';
import { servicesOf } from './composeServices';

/**
 * Production's compose file must not publish Postgres to the LAN and must cap the backend's memory.
 *
 * <p>No YAML parser is a frontend dependency, so this is a block-scoped text parse: a service is a
 * two-space-indented key under `services:`, and its block runs to the next such key.
 */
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
