import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

/**
 * Generating the map data and checking it takes minutes, and gives the same result until something it depends on
 * changes. Each task below therefore leaves a fingerprint of everything it read in `data/checked.json` once it has
 * passed. A later build, on Vercel too, compares the fingerprint and runs the task only if it no longer matches.
 * The place texts and all other tests take a second or two and always run.
 * `npm run check` does all of this; add `-- --force` to run everything afresh.
 */
interface Task { name: string; steps: string[][]; entries: string[]; files: string[]; }

const dataTests = ['beverly-reserve', 'building-generation', 'data', 'district-topology', 'phase2-validation', 'phase4-data', 'woodland-generation'].map((name) => `tests/${name}.test.ts`);
const painterTests = ['tests/terrain-painter.test.ts'];
const test = (files: string[]): string[] => ['--test', '--import', 'tsx', ...files];
const tasks: Task[] = [
  {
    name: 'data', files: ['public/data/*.geojson', 'tests/*.fixture.json'],
    entries: ['data/build.ts', 'scripts/validate.ts', ...dataTests],
    steps: [['--import', 'tsx', 'data/build.ts'], ['--import', 'tsx', 'scripts/validate.ts'], test(dataTests)],
  },
  { name: 'ground', files: ['public/data/*.geojson', 'ground/index.json'], entries: [...painterTests, 'scripts/ground.ts'], steps: [test(painterTests), ['--import', 'tsx', 'scripts/ground.ts', '--check']] },
];
const record = resolve('data/checked.json');

/** The files themselves and every file of ours that they import, directly or not. */
function withImports(entries: string[]): string[] {
  const seen = new Set<string>(), pending = entries.map((entry) => resolve(entry));
  while (pending.length) {
    const file = pending.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, path] of readFileSync(file, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const target = resolve(dirname(file), path!);
      const found = [target, `${target}.ts`].find((candidate) => /\.\w+$/.test(candidate) && existsSync(candidate));
      if (!found) throw new Error(`${relative('.', file)} imports ${path}, which cannot be found.`);
      pending.push(found);
    }
  }
  return [...seen];
}

function fingerprint(task: Task): string {
  // The installed versions rather than the lock file itself, whose layout npm may rewrite during an install.
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as { packages: Record<string, { version?: string }> };
  const versions = Object.entries(lock.packages).filter(([path]) => path).map(([path, { version }]) => `${path}@${version}`).sort();
  const hash = createHash('sha256').update(JSON.stringify([task, versions]));
  const files = [...withImports(task.entries), ...task.files.flatMap((pattern) => globSync(pattern)).map((file) => resolve(file))];
  for (const file of [...new Set(files)].map((path) => relative('.', path).replaceAll('\\', '/')).sort()) hash.update(`\0${file}\0`).update(readFileSync(file));
  return hash.digest('hex');
}

function run(step: string[]): void {
  const { status } = spawnSync(process.execPath, step, { stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}

const known = existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')) as Record<string, string> : {};
for (const task of tasks) {
  if (!process.argv.includes('--force') && known[task.name] === fingerprint(task)) { console.log(`${task.name}: unchanged since it was last checked.`); continue; }
  console.log(`${task.name}: changed, running its checks.`);
  task.steps.forEach(run);
  known[task.name] = fingerprint(task);
  writeFileSync(record, `${JSON.stringify(known, null, 2)}\n`);
}
run(['--import', 'tsx', 'scripts/validate-content.ts']);
const slow = new Set(tasks.flatMap((task) => task.entries));
run(test(globSync('tests/*.test.ts').map((file) => file.replaceAll('\\', '/')).filter((file) => !slow.has(file)).sort()));
