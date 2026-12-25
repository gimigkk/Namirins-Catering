// Repository rules that no runtime test can see.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ROOT } from '../integration/stack.mjs';

const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');

test('no secrets, model weights, spreadsheets or build output are committed, and the repository stays small', () => {
  const forbidden = /(^|\/)(\.env(\.(?!example$).*)?|node_modules|dist|models|secrets|test-results|playwright-report|coverage)(\/|$)|\.(gguf|safetensors|xlsx|pem|key|sql\.gz)$/;
  assert.deepEqual(tracked.filter((file) => forbidden.test(file)), []);
  const bytes = tracked.reduce((sum, file) => sum + statSync(path.join(ROOT, file)).size, 0);
  assert.ok(bytes < 200 * 1024 * 1024, `${Math.round(bytes / 1024 / 1024)} MB tracked, limit 200 MB`);
});

test('only fs-api can reach PostgreSQL', () => {
  for (const file of ['docker-compose.yml', 'docker-compose.ae.coolify.yml']) {
    const service = read(file).split(/\n {2}(?=[\w-]+:\n)/).find((block) => block.startsWith('ae-api:'));
    assert.ok(service, `${file} has no ae-api service`);
    assert.doesNotMatch(service, /DATABASE_URL|POSTGRES_/, file);
  }
  assert.doesNotMatch(read('ds/allergens/allergen_ner.py'), /^\s*(import|from)\s+(?!re\b)/m);
});

test('the forecast never loads a LightGBM model from a file or text (CVE-2026-92786 has no fixed release)', () => {
  const sources = tracked.filter((file) => /^(ds|ae)\/.*\.py$/.test(file)).map(read).join('\n');
  assert.match(sources, /lgb\.train\(/, 'the forecast no longer uses LightGBM: drop this test and the audit exception');
  assert.doesNotMatch(sources, /model_file\s*=|model_str\s*=|model_from_string|init_model\s*=|pred_contrib/);
});

test('production services publish no host ports and hard-disable the OTP bypass', () => {
  for (const file of ['docker-compose.yml', 'docker-compose.coolify.yml', 'docker-compose.ae.coolify.yml']) assert.doesNotMatch(read(file), /^\s+ports:/m, `${file} exposes a private service`);
  assert.match(read('docker-compose.yml'), /DEV_OTP_BYPASS: 'false'/);
  assert.match(read('ae/Dockerfile'), /"--workers", "1"/, 'several workers would split the message debounce timers');
});

test('application images drop root and never copy secrets', () => {
  for (const file of ['fs/backend/Dockerfile', 'ae/Dockerfile']) {
    const user = [...read(file).matchAll(/^USER (\S+)/gm)].at(-1)?.[1];
    assert.ok(user && !['root', '0'].includes(user), `${file} runs as root`);
  }
  const ignored = read('.dockerignore').split(/\r?\n/);
  for (const entry of ['.env', '.env.*', 'secrets/', '**/models/', '.git/']) assert.ok(ignored.includes(entry), `.dockerignore must exclude ${entry}`);
  for (const file of ['fs/backend/Dockerfile', 'ae/Dockerfile', 'infra/Dockerfile']) assert.doesNotMatch(read(file), /^COPY(?: --\S+)* \. /m, `${file} copies the whole repository`);
});

test('nothing deploys before every verification job has passed', () => {
  const deploy = read('.github/workflows/deploy.yml');
  assert.match(deploy, /verify:\n\s+uses: \.\/\.github\/workflows\/ci\.yml/);
  assert.match(deploy, /build-and-deploy:\n\s+needs: verify\n/);
  assert.doesNotMatch(read('.github/workflows/ci.yml'), /continue-on-error/);
});

test('every shell script can be started directly, which Windows never notices but Linux and CI do', () => {
  const scripts = execFileSync('git', ['ls-files', '-s', '*.sh'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n');
  assert.ok(scripts.length >= 5);
  assert.deepEqual(scripts.filter((line) => !line.startsWith('100755 ')), []);
});
