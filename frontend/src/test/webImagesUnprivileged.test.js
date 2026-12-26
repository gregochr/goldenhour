import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { servicesOf } from './composeServices';
import { readCode } from './nginxLogRedaction.js';

/**
 * Both web images run nginx as the unprivileged `nginx` user (SonarCloud docker:S6471). Their behaviour is
 * CI's `scripts/web-image-check.sh`; this pins what that relies on and what a later edit could undo.
 */
const dockerfile = (path) =>
  readFileSync(resolve(process.cwd(), path), 'utf8')
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n');

describe.each([
  ['frontend/Dockerfile', './Dockerfile', '../nginx.conf'],
  ['landing/Dockerfile', '../landing/Dockerfile', '../landing/nginx.conf'],
])('%s runs nginx unprivileged', (_name, path, conf) => {
  const image = dockerfile(path);
  const final = image.slice(image.lastIndexOf('\nFROM ') + 1);

  it('ends as the nginx user', () => {
    expect(final.match(/^USER .*$/gm)).toEqual(['USER nginx']);
  });

  it('lets that user write the pid file and the temporary directories', () => {
    expect(final).toMatch(/chown nginx:nginx \/run \/var\/cache\/nginx$/m);
  });

  // A release's config meets older and newer images, so it must not depend on either: no `pid` or temp path of
  // its own, no `user` line (a warning when the master is not root), and still port 80.
  it('needs nothing from the config that the image does not give it', () => {
    const code = readCode(conf);
    expect(code).not.toMatch(/^\s*(user|pid|\w+_temp_path)\s/m);
    expect(code).toMatch(/^\s*listen\s+80;/m);
  });
});

describe.each([
  ['../docker-compose.yml', 'goldenhour-frontend'],
  ['../docker-compose.pentest.yml', 'pentest-frontend'],
  ['../landing/docker-compose.yml', 'landing'],
])('%s lets %s bind port 80', (path, service) => {
  it('states the sysctl rather than relying on the engine default', () => {
    expect(servicesOf(path)[service].join('\n')).toMatch(
      /^ {4}sysctls:\n {6}- net\.ipv4\.ip_unprivileged_port_start=0$/m,
    );
  });
});
