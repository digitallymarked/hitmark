import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const json = path => JSON.parse(readFileSync(path, 'utf8'));
const { version } = json('packages/hitmark/package.json');
const tarball = resolve(`artifacts/hitmark-${version}.tgz`);
assert.equal(json('package.json').private, true);
assert.equal(json('apps/web/package.json').private, true);
assert.equal(json('package-lock.json').packages['packages/hitmark'].version, version);

const cwd = mkdtempSync(join(tmpdir(), 'hitmark-consumer-'));
try {
  writeFileSync(join(cwd, 'package.json'), '{"private":true}');
  execFileSync(process.execPath, [process.env.npm_execpath, 'install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', tarball], { cwd, stdio: 'inherit' });
  const dir = join(cwd, 'node_modules/hitmark');
  const pkg = json(join(dir, 'package.json'));
  assert.equal(pkg.name, 'hitmark');
  assert.equal(pkg.version, version);
  assert.ok(!pkg.private, 'The packed SDK is private');
  assert.equal(pkg.publishConfig?.tag, version.includes('-') ? 'next' : 'latest');
  assert.equal(pkg.publishConfig?.access, 'public');
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), []);
  assert.equal(pkg.license, 'MIT');
  assert.deepEqual(readFileSync(join(dir, 'LICENSE')), readFileSync('packages/hitmark/LICENSE'));
  assert.equal(pkg.exports['.'].types, `./${pkg.types}`);
  assert.ok(readFileSync(join(dir, pkg.types), 'utf8').includes('export function mountHitmark'));
  assert.ok(readFileSync(join(dir, pkg.main), 'utf8').includes(`const VERSION = '${version}'`));
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { mountHitmark } from 'hitmark';
    import 'hitmark/dist/hitmark.js';
    import 'hitmark/dist/hitmark.min.js';
    if (typeof mountHitmark !== 'function') throw Error('Missing mountHitmark');
  `], { cwd });
  const help = execFileSync(process.execPath, [join(dir, pkg.bin.hitmark), '--help'], { cwd, encoding: 'utf8' });
  assert.ok(help.startsWith(`hitmark ${version}\n`));
  console.log(`Verified hitmark@${version} (${pkg.publishConfig.tag}) from ${tarball}`);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
