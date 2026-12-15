import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseCliArgs } from '../cli.js';
import type { AnalysisResult } from '../types.js';

const cli = fileURLToPath(new URL('../../bin/archlens.js', import.meta.url));
const run = (cwd: string, ...args: string[]) =>
  execFileSync(process.execPath, [cli, '--demo', '--quiet', ...args], { cwd, encoding: 'utf8' });

test('demo refuses ambiguous roots in either order, including after --', () => {
  for (const args of [['--demo', '.'], ['project', '--demo'], ['--demo', '--', 'project']]) {
    assert.throws(() => parseCliArgs(args), /cannot be combined with a repository path/);
  }
  assert.deepEqual(parseCliArgs(['--demo', '--impact', 'pyutil/worker.py']).impact, ['pyutil/worker.py']);
});

test('demo runs from an unrelated directory, traces the real graph and leaves stdout clean', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'archlens demo '));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(path.join(cwd, 'unrelated.ts'), 'export const unrelated = true;');
  const report = JSON.parse(run(cwd, '--format', 'json', '--stdout')) as AnalysisResult;
  assert.equal(report.summary.files, 7);
  assert.equal(report.summary.dependencies, 6);
  assert.equal(report.summary.cycles, 2);
  assert.deepEqual(report.impact?.seeds, ['src/a.ts']);
  assert.equal(report.impact?.affectedFiles, 2);
  assert.deepEqual(report.impact?.nodes.find(node => node.id === 'src/c.js')?.witnessPath,
    ['src/a.ts', 'src/b.ts', 'src/c.js']);
  assert.deepEqual(await readdir(cwd), ['unrelated.ts']);
});

test('demo HTML leaves the regular report alone and honors an explicit output path', async (t) => {
  const cwd = await mkdtemp(path.join(tmpdir(), 'archlens output '));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const regular = path.join(cwd, 'archlens-report.html');
  await writeFile(regular, 'existing report');
  run(cwd);
  assert.match(await readFile(path.join(cwd, 'archlens-demo.html'), 'utf8'), /ArchLens/);
  assert.equal(await readFile(regular, 'utf8'), 'existing report');
  run(cwd, '--impact', 'pyutil/worker.py', '--format', 'json', '-o', 'custom.json');
  const custom = JSON.parse(await readFile(path.join(cwd, 'custom.json'), 'utf8')) as AnalysisResult;
  assert.deepEqual(custom.impact?.seeds, ['pyutil/worker.py']);
  assert.equal(custom.impact?.affectedFiles, 1);
});
