import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pluginWorkspaces, workspaceRoot } from './plugin-workspaces.mjs';

const chat = 'packages/pi-make';
const server = 'packages/pi-server';
const worktrees = 'plugins/worktrees';
const root = fileURLToPath(workspaceRoot);
const lifecycleSources = ['service.mjs', 'worker.mjs'].map(file => `${chat}/src/host/lifecycle/${file}`);

export function workspaceLcov(report, workspace, rootDirectory) {
  const directory = resolve(rootDirectory, workspace);
  return report.replace(/^SF:(.+)$/gm, (_line, source) => {
    const absolute = isAbsolute(source) ? source : resolve(directory, source);
    const local = relative(directory, absolute).replaceAll('\\', '/');
    if (!local.startsWith('src/') || local.includes('/../')) throw new Error(`Coverage outside workspace source: ${source}`);
    return `SF:${workspace}/${local}`;
  });
}

function runNpm(args) {
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error('Run coverage through an npm script');
  execFileSync(process.execPath, [npm, ...args], { cwd: root, stdio: 'inherit' });
}

function run(workspace, script, args = []) {
  runNpm(['run', script, '-w', workspace, '--', ...args]);
}

function runVitest(workspace) {
  run(workspace, 'test', [
    '--coverage', '--coverage.provider=v8', '--coverage.reporter=lcov', '--coverage.reporter=text-summary',
    '--coverage.include=src/**/*.{ts,tsx,js,mjs}', '--coverage.exclude=**/{__test__,__tests__}/**', '--coverage.exclude=**/*.d.ts',
  ]);
}

export function mergeLifecycleLineHits(baseline, native, paths) {
  const records = text => text.split('end_of_record');
  const source = record => record.match(/^SF:(.+)$/m)?.[1];
  const lineHits = record => [...record.matchAll(/^DA:(\d+),(\d+)(?:,.*)?$/gm)];
  const nativeRecords = new Map(records(native).map(record => [source(record), record]));
  const mergedPaths = new Set();
  const merged = records(baseline).map(record => {
    const path = source(record);
    if (!paths.includes(path) || !nativeRecords.has(path)) return record;
    mergedPaths.add(path);
    const covered = new Set(lineHits(nativeRecords.get(path)).filter(hit => Number(hit[2]) > 0).map(hit => hit[1]));
    // Keep Vitest's executable-line inventory and branch IDs. Node's native
    // reporter has a different branch model and also lists non-executable lines.
    const updated = record.replace(/^DA:(\d+),0(?=,|$)/gm, (line, number) => covered.has(number) ? `DA:${number},1` : line);
    return updated.replace(/^LH:\d+$/m, `LH:${lineHits(updated).filter(hit => Number(hit[2]) > 0).length}`);
  });
  for (const path of paths) if (!mergedPaths.has(path)) throw new Error(`Missing lifecycle coverage for ${path}`);
  return merged.join('end_of_record');
}

async function collectLifecycleCoverage() {
  const directory = await mkdtemp(join(tmpdir(), 'pi-chat-lifecycle-coverage-'));
  try {
    const report = join(directory, 'lcov.info');
    execFileSync(process.execPath, [
      '--test', '--experimental-test-coverage', ...lifecycleSources.map(path => `--test-coverage-include=${path}`),
      '--test-reporter=spec', '--test-reporter-destination=stdout',
      '--test-reporter=lcov', `--test-reporter-destination=${report}`, 'scripts/lifecycle-coverage-runner.mjs',
    ], { cwd: root, stdio: 'inherit' });
    return await readFile(report, 'utf8');
  } finally { await rm(directory, { recursive: true, force: true }); }
}

export function validateJointCoverage(report) {
  const handler = `${worktrees}/src/host/commands/worktree-commands.ts`;
  let covered = false;
  for (const record of report.split('end_of_record')) {
    const source = record.match(/^SF:(.+)$/m)?.[1];
    if (!source) continue;
    if (![server, worktrees].some(workspace => source.startsWith(`${workspace}/src/`)))
      throw new Error(`Unexpected joint coverage path: ${source}`);
    covered ||= source === handler && /^DA:\d+,[1-9]\d*(?:,.*)?$/m.test(record);
  }
  if (!covered) throw new Error('Missing executed worktree command coverage from the server integration suite');
  return report;
}

async function collectServerAndWorktreeCoverage() {
  const directory = await mkdtemp(join(tmpdir(), 'pi-workspace-coverage-'));
  try {
    // Keep the installed-package import used by the integration tests. Only the
    // coverage build adds source maps so Vitest can merge the same source paths.
    run(worktrees, 'build', ['--sourceMap', '--inlineSources']);
    runNpm(['exec', '--', 'vitest', 'run', '--config', 'config/package-coverage.vitest.config.ts', '--coverage', `--coverage.reportsDirectory=${directory}`]);
    return validateJointCoverage(await readFile(join(directory, 'lcov.info'), 'utf8'));
  } finally { await rm(directory, { recursive: true, force: true }); }
}

async function collect(workspaces, output, input = 'coverage', transform = report => report) {
  const reports = [];
  for (const workspace of workspaces) {
    const report = await readFile(resolve(root, workspace, input, 'lcov.info'), 'utf8');
    if (!/^SF:/m.test(report)) throw new Error(`Empty coverage report for ${workspace}`);
    reports.push(workspaceLcov(report, workspace, root));
  }
  await mkdir(resolve(root, output), { recursive: true });
  await writeFile(resolve(root, output, 'lcov.info'), transform(reports.join('\n')));
}

async function coverage(suite) {
  switch (suite) {
    case 'unit': {
      runVitest(chat);
      const lifecycle = await collectLifecycleCoverage();
      await collect([chat], 'coverage', 'coverage', report => mergeLifecycleLineHits(report, lifecycle, lifecycleSources));
      break;
    }
    case 'e2e':
      run(chat, 'test:e2e:coverage', process.argv.slice(3));
      await collect([chat], 'coverage-e2e', 'coverage-e2e');
      break;
    case 'packages': {
      const plugins = await pluginWorkspaces();
      const workspaces = ['packages/pi-sdk-typescript', ...plugins.map(plugin => plugin.directory).filter(directory => directory !== worktrees), 'packages/code-review'];
      for (const workspace of workspaces) runVitest(workspace);
      const joint = await collectServerAndWorktreeCoverage();
      run(server, 'test:package');
      await collect(workspaces, 'coverage-packages', 'coverage', report => `${report}\n${joint}`);
      break;
    }
    default:
      throw new Error(`Unknown coverage suite: ${suite}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await coverage(process.argv[2]);
