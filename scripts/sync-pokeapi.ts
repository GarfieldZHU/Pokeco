import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { hasErrorCode } from './node-error.ts';

type SyncOptions = {
  check?: boolean;
  restore?: boolean;
  'source-commit'?: string;
  'source-dir'?: string;
  'source-archive'?: string;
};
type SnapshotFiles = Record<string, { bytes: number; sha256: string }>;

const SOURCE = 'https://github.com/PokeAPI/pokeapi';
const BRANCH = 'master';
const API = 'https://api.github.com/repos/PokeAPI/pokeapi';
const DATASET = fileURLToPath(new URL('../data/pokeapi', import.meta.url));
const MANIFEST = join(DATASET, 'manifest.json');
const REQUIRED_FILES = ['LICENSE.md', 'csv/pokemon.csv', 'csv/pokemon_species.csv', 'csv/types.csv'];
const run = promisify(execFile);

function commitId(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{40}$/i.test(value)) {
    throw new Error('Expected a 40-character upstream Git commit ID.');
  }
  return value.toLowerCase();
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT')) return false;
    throw error;
  }
}

async function temporaryDirectory(prefix: string, action: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(prefix);
  try {
    return await action(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function download(url: string, destination: string): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    let retryable = true;
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'Pokeco-data-sync', 'Accept-Encoding': 'identity' },
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) {
        const rateLimited = response.status === 403 && response.headers.has('Retry-After');
        retryable = rateLimited || [408, 429].includes(response.status) || response.status >= 500;
        await response.body?.cancel();
        throw new Error(`HTTP ${response.status} from ${url}`);
      }
      if (!response.body) throw new Error(`Missing download body from ${url}`);
      await pipeline(response.body, createWriteStream(destination));
      const length = response.headers.get('Content-Length');
      const encoding = response.headers.get('Content-Encoding');
      if (length !== null && (!encoding || encoding === 'identity') && (await stat(destination)).size !== Number(length)) {
        throw new Error('Download ended before the declared content length.');
      }
      return;
    } catch (error) {
      if (!retryable || attempt === 3) throw error;
      const delay = 2 ** (attempt + 1);
      console.error(`Download failed. Retrying in ${delay}s.`);
      await sleep(delay * 1000);
    }
  }
}

async function sourceArchive(
  work: string, options: SyncOptions, requestedCommit: string | undefined,
): Promise<{ archive: string; commit: string }> {
  if (options['source-archive']) {
    if (!requestedCommit) throw new Error('An upstream commit is required for a local archive.');
    return { archive: await realpath(options['source-archive']), commit: requestedCommit };
  }

  const archive = join(work, 'source.tar');
  let commit = requestedCommit;
  if (options['source-dir']) {
    const directory = await realpath(options['source-dir']);
    const git = (...args: string[]) => run('git', ['-C', directory, ...args]);
    const { stdout: top } = await git('rev-parse', '--show-toplevel');
    if (await realpath(top.trim()) !== directory) {
      throw new Error('--source-dir must be the root of an upstream Git checkout.');
    }
    const { stdout } = await git('rev-parse', `${commit ?? 'HEAD'}^{commit}`);
    commit = commitId(stdout.trim());
    await git('archive', `--prefix=pokeapi-${commit}/`, '-o', archive, commit, 'data/v2/csv', 'LICENSE.md');
  } else {
    if (!commit) {
      const ref = join(work, 'ref.json');
      await download(`${API}/git/ref/heads/${BRANCH}`, ref);
      const parsed: { object?: { sha?: unknown } } = JSON.parse(await readFile(ref, 'utf8'));
      commit = commitId(parsed.object?.sha);
    }
    await download(`https://codeload.github.com/PokeAPI/pokeapi/tar.gz/${commit}`, archive);
  }
  return { archive, commit };
}

async function unpackSnapshot(archive: string, commit: string, work: string): Promise<string> {
  const extraction = join(work, 'archive');
  const snapshot = join(work, 'snapshot');
  const archiveRoot = `pokeapi-${commit}`;
  const csv = `${archiveRoot}/data/v2/csv`;
  await mkdir(extraction);
  // libarchive checks traversal and symlink paths by default. Keep its secure defaults
  // and refuse to overwrite entries inside the isolated extraction directory.
  const command = process.platform === 'win32' ? 'tar.exe' : 'bsdtar';
  try {
    await run(command, [
      '-xkf', archive, '-C', extraction,
      '--no-same-owner', '--no-same-permissions', '--no-acls', '--no-xattrs', '--no-fflags', '--no-mac-metadata',
      '--include', `${archiveRoot}/LICENSE.md`, '--include', csv, '--include', `${csv}/*`,
    ]);
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT')) throw new Error('Install bsdtar (libarchive) to restore or refresh the snapshot.');
    throw error;
  }
  for (const directory of [archiveRoot, `${archiveRoot}/data`, `${archiveRoot}/data/v2`, csv]) {
    if (!(await lstat(join(extraction, directory))).isDirectory()) {
      throw new Error(`Expected an archive directory at ${directory}.`);
    }
  }
  await mkdir(snapshot);
  await rename(join(extraction, csv), join(snapshot, 'csv'));
  await rename(join(extraction, archiveRoot, 'LICENSE.md'), join(snapshot, 'LICENSE.md'));
  return snapshot;
}

async function inventory(directory: string): Promise<SnapshotFiles> {
  if (!(await lstat(directory)).isDirectory()) throw new Error(`Invalid snapshot directory at ${directory}.`);
  const files = new Map<string, SnapshotFiles[string]>();

  async function visit(parent: string, prefix: string): Promise<void> {
    for (const name of await readdir(parent)) {
      const relative = prefix + name;
      if (/[\\:\r\n]/.test(name)) throw new Error(`Invalid snapshot entry at ${relative}.`);
      const path = join(parent, name);
      const entry = await lstat(path);
      const inCsv = relative === 'csv' || relative.startsWith('csv/');
      if (entry.isDirectory() && inCsv) {
        await visit(path, `${relative}/`);
        continue;
      }
      if (!entry.isFile() || entry.nlink !== 1 || (relative !== 'LICENSE.md' && relative !== 'manifest.json' && !inCsv)) {
        throw new Error(`Unexpected snapshot entry at ${relative}.`);
      }
      if (relative === 'manifest.json') continue;
      const hash = createHash('sha256');
      let bytes = 0;
      for await (const chunk of createReadStream(path)) {
        hash.update(chunk);
        bytes += chunk.length;
      }
      files.set(relative, { bytes, sha256: hash.digest('hex') });
    }
  }
  await visit(directory, '');
  for (const required of REQUIRED_FILES) {
    if (!files.get(required)?.bytes) throw new Error(`Required snapshot file is missing or empty at ${required}.`);
  }
  return Object.fromEntries([...files].sort(([left], [right]) => left < right ? -1 : Number(left > right)));
}

function manifestText(commit: string, files: SnapshotFiles): string {
  return JSON.stringify({
    files,
    source_branch: BRANCH,
    source_commit: commit,
    source_repository: SOURCE,
  }, null, 2) + '\n';
}

function manifestCommit(manifest: string): string {
  const { source_commit }: { source_commit?: unknown } = JSON.parse(manifest);
  return commitId(source_commit);
}

async function verifySnapshot() {
  const files = await inventory(DATASET);
  const manifest = await readFile(MANIFEST, 'utf8');
  const commit = manifestCommit(manifest);
  if (manifest !== manifestText(commit, files)) {
    throw new Error(`Manifest and snapshot contents differ at ${DATASET}.`);
  }
  return { commit, files, manifest };
}

async function installSnapshot(snapshot: string): Promise<void> {
  if (!(await exists(DATASET))) {
    await rename(snapshot, DATASET);
    return;
  }
  const backupDir = await mkdtemp(join(dirname(DATASET), '.pokeapi-previous-'));
  const backup = join(backupDir, 'pokeapi');
  try {
    await rename(DATASET, backup);
    try {
      await rename(snapshot, DATASET);
    } catch (error) {
      try {
        await rename(backup, DATASET);
      } catch {
        throw new Error(`Snapshot install failed. The previous snapshot is at ${backup}.`, { cause: error });
      }
      throw error;
    }
  } finally {
    if (!(await exists(backup))) await rmdir(backupDir);
  }
  await rm(backupDir, { recursive: true });
}

async function withInstallLock(action: () => Promise<void>): Promise<void> {
  const lock = join(dirname(DATASET), '.pokeapi-install.lock');
  try {
    await mkdir(lock);
  } catch (error) {
    if (hasErrorCode(error, 'EEXIST')) throw new Error('A PokéAPI snapshot installation is already in progress.');
    throw error;
  }
  try {
    await action();
  } finally {
    await rmdir(lock);
  }
}

async function sync(options: SyncOptions): Promise<void> {
  const restoring = options.restore && !(await exists(join(DATASET, 'csv')));
  if (restoring && !(await lstat(DATASET)).isDirectory()) throw new Error(`Invalid snapshot directory at ${DATASET}.`);
  const installed = restoring || !(await exists(DATASET)) ? undefined : await verifySnapshot();
  const compareSource = options['source-archive'] || options['source-dir'] || options['source-commit'];
  if (options.check && !installed) throw new Error('PokéAPI snapshot is missing. Run with --restore.');
  if (installed && (options.restore || (options.check && !compareSource))) {
    console.log(`Verified ${Object.keys(installed.files).length} snapshot files from ${installed.commit}.`);
    return;
  }

  const locked = restoring ? await readFile(MANIFEST, 'utf8') : undefined;
  const requestedCommit = locked === undefined ? options['source-commit'] : manifestCommit(locked);
  const parent = dirname(DATASET);
  if (!options.check) await mkdir(parent, { recursive: true });
  await temporaryDirectory(join(options.check ? tmpdir() : parent, 'pokeapi-sync-'), async work => {
    const { archive, commit } = await sourceArchive(work, options, requestedCommit);
    const snapshot = await unpackSnapshot(archive, commit, work);
    const files = await inventory(snapshot);
    const count = Object.keys(files).length;
    if (installed && manifestText(installed.commit, files) === installed.manifest) {
      console.log(`Verified ${count} snapshot files. Content matches upstream commit ${commit}.`);
      return;
    }
    if (options.check) throw new Error(`Installed snapshot differs from upstream commit ${commit}.`);
    const manifest = manifestText(commit, files);
    if (restoring && manifest !== locked) throw new Error(`Download does not match the locked snapshot at ${MANIFEST}.`);
    await writeFile(join(snapshot, 'manifest.json'), manifest);
    await withInstallLock(async () => {
      if (restoring) {
        if (await readFile(MANIFEST, 'utf8') !== locked || await exists(join(DATASET, 'csv'))) {
          throw new Error('The snapshot changed while it was being restored.');
        }
      } else {
        const current = await exists(DATASET) ? await verifySnapshot() : undefined;
        if (current?.manifest !== installed?.manifest) throw new Error('The snapshot changed while the update was being prepared.');
      }
      await installSnapshot(snapshot);
    });
    console.log(`${restoring ? 'Restored' : 'Installed'} ${count} snapshot files from ${commit}.`);
  });
}

try {
  const { values } = parseArgs({
    options: {
      check: { type: 'boolean' },
      restore: { type: 'boolean' },
      'source-commit': { type: 'string' },
      'source-dir': { type: 'string' },
      'source-archive': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log('Usage: node scripts/sync-pokeapi.ts [--check | --restore] [--source-commit <sha>] [--source-dir <checkout> | --source-archive <file>]');
  } else {
    if (values.check && values.restore) throw new Error('--check and --restore are mutually exclusive.');
    if (values['source-dir'] && values['source-archive']) throw new Error('Use only one of --source-dir and --source-archive.');
    if (values.restore && values['source-commit']) throw new Error('--restore reads the commit from the manifest.');
    if (values['source-archive'] && !values['source-commit'] && !values.restore) {
      throw new Error('--source-archive requires --source-commit with --check or update.');
    }
    if (values['source-commit'] !== undefined) values['source-commit'] = commitId(values['source-commit']);
    await sync(values);
  }
} catch (error) {
  console.error(`sync-pokeapi: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
