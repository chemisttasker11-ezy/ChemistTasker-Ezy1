import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const resolver = path.join(import.meta.dirname, 'resolve-staging-qa-base.sh');
const audit = path.join(import.meta.dirname, 'audit-shared-core-boundary.mjs');
const zero = '0'.repeat(40);
function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'ct-staging-base-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'qa@example.test');
  git('config', 'user.name', 'QA fixture');
  mkdirSync(path.join(root, 'scripts'));
  mkdirSync(path.join(root, 'frontend_mobile'));
  cpSync(audit, path.join(root, 'scripts/audit-shared-core-boundary.mjs'));
  const file = path.join(root, 'frontend_mobile/feature.ts');
  const commit = (source, message) => {
    writeFileSync(file, source + '\n');
    git('add', '.');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  const base = commit('export const value = 0;', 'base');
  git('update-ref', 'refs/remotes/origin/main', base);
  const good = commit("export const value = 1;\nconst matches = url.pathname === '/api/v1/pharmacies/' && url.searchParams.get('page') === '1';", 'good');
  const bad = commit("fetch('/shifts/board/');", 'client bypass');
  const head = commit("fetch('/shifts/board/');\nexport const value = 2;", 'unrelated change');
  const resolve = (...args) => spawnSync('bash', [resolver, ...args], { cwd: root, encoding: 'utf8' });
  const inspect = (base) => spawnSync(process.execPath, [path.join(root, 'scripts/audit-shared-core-boundary.mjs'), '--strict'], {
    cwd: root, encoding: 'utf8', env: { ...process.env, SHARED_CORE_AUDIT_BASE: base },
  });
  return { root, git, base, good, bad, head, commit, resolve, inspect };
}

test('push compares the complete range, not HEAD^; the strict audit catches a bypass in an earlier commit', t => {
  const f = fixture(t);
  const result = f.resolve('push', f.base);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), f.base);
  assert.equal(f.inspect(f.bad).status, 0, 'HEAD^ comparison would hide the earlier bypass');
  const detected = f.inspect(result.stdout.trim());
  assert.equal(detected.status, 1, detected.stdout + detected.stderr);
  assert.match(detected.stderr, /new client bypass/);
});

test('manual branch run resolves main merge base, explicit SHA takes precedence, valid clean audit passes', t => {
  const f = fixture(t);
  assert.equal(f.resolve('workflow_dispatch').stdout.trim(), f.base);
  assert.equal(f.resolve('workflow_dispatch', '', f.good).stdout.trim(), f.good);
  f.git('checkout', '--detach', f.good);
  const resolved = f.resolve('workflow_dispatch');
  assert.equal(resolved.status, 0, resolved.stderr);
  assert.equal(f.inspect(resolved.stdout.trim()).status, 0);
});

test('the searchParams.get exemption does not exempt client .get route calls', t => {
  const f = fixture(t);
  for (const line of ["x.get('/api/v1/pharmacies/');", "apiClient.get('/shifts/board/');", "params.get('/api/v1/pharmacies/');"]) {
    f.git('checkout', '-q', '--detach', f.good);
    f.commit(line, `bypass ${line}`);
    const result = f.inspect(f.good);
    assert.equal(result.status, 1, `${line} passed the audit: ${result.stdout}${result.stderr}`);
    assert.ok(result.stderr.includes(line), result.stderr);
  }
});

test('missing, zero, invalid, non-ancestor and identical bases fail closed', t => {
  const f = fixture(t);
  for (const base of ['', zero, 'HEAD^', 'f'.repeat(40), f.head]) {
    assert.notEqual(f.resolve('push', base).status, 0, `accepted ${base}`);
  }
  assert.notEqual(f.resolve('workflow_dispatch', '', 'HEAD^').status, 0);
  f.git('update-ref', 'refs/remotes/origin/main', f.head);
  assert.notEqual(f.resolve('workflow_dispatch').status, 0);
  f.git('checkout', '--detach', f.good);
  assert.notEqual(f.resolve('push', f.bad).status, 0);
  assert.notEqual(f.resolve('pull_request', f.base).status, 0);
});

test('shallow history is rejected even if an explicit commit is supplied', t => {
  const f = fixture(t);
  const clone = path.join(f.root, 'shallow');
  execFileSync('git', ['clone', '-q', '--depth=1', `file://${f.root}`, clone], { stdio: 'pipe' });
  const result = spawnSync('bash', [resolver, 'push', f.base], { cwd: clone, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Full Git history is required/);
});
