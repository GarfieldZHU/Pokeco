import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { hasErrorCode } from './node-error.ts';

export type FileRecord = { bytes: number; sha256: string };
export type TerrainPackage = {
  id: string;
  target: string;
  exclude?: string[];
  inputHash: string;
  paintHash?: string;
  bakeConfig: {
    generator: string;
    format: string;
    quality: number;
    tile: number;
    pad: number;
    levels?: number[];
  };
  archive: {
    filename: string;
    url: string;
    bytes: number;
    sha256: string;
  };
  files: Record<string, FileRecord>;
};

export type TerrainAssetsManifest = {
  schemaVersion: 1;
  releaseTag: string;
  repository: string;
  packages: TerrainPackage[];
};

type SyncOptions = {
  check?: boolean;
  restore?: boolean;
  pack?: string;
  tag?: string;
  package?: string;
  'archive-dir'?: string;
};

const REPO = 'GarfieldZHU/Pokeco';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const TERRAIN_DIR = join(ROOT, 'data', 'terrain');
const MANIFEST_PATH = join(TERRAIN_DIR, 'assets-manifest.json');
const run = promisify(execFile);

const PACKAGE_SPECS = [
  {
    id: 'hgss-base',
    target: 'hgss',
    exclude: ['closeup'],
    generator: 'scripts/bake-hgss.ts',
    format: 'webp',
    quality: 83,
  },
  {
    id: 'hgss-closeup',
    target: 'hgss/closeup',
    generator: 'scripts/bake-hgss-closeup.ts',
    format: 'webp',
    quality: 83,
  },
  {
    id: 'scene-johto-kanto-border',
    target: 'johto-kanto-border',
    sceneId: 'johto-kanto-border',
    generator: 'scene-pilot-v1',
    format: 'webp',
    quality: 83,
  },
  {
    id: 'scene-hgss-safari-coast',
    target: 'hgss-safari-coast',
    sceneId: 'hgss-safari-coast',
    generator: 'scene-pilot-v1',
    format: 'webp',
    quality: 83,
  },
  {
    id: 'scene-hgss-route-29-towns',
    target: 'hgss-route-29-towns',
    sceneId: 'hgss-route-29-towns',
    generator: 'scene-pilot-v1',
    format: 'webp',
    quality: 83,
  },
  {
    id: 'hoenn-base',
    target: 'emerald',
    generator: 'scripts/bake-hgss.ts --sheet emerald',
    format: 'webp',
    quality: 83,
  },
  {
    id: 'unova-base',
    target: 'black-white',
    generator: 'scripts/bake-hgss.ts --sheet black-white',
    format: 'webp',
    quality: 83,
  },
  {
    id: 'kalos-base',
    target: 'x-y',
    generator: 'scripts/bake-hgss.ts --sheet x-y',
    format: 'webp',
    quality: 83,
  },
  {
    id: 'sinnoh-closeup',
    target: 'platinum/closeup',
    generator: 'scripts/bake-hgss-closeup.ts --platinum',
    format: 'webp',
    quality: 83,
  },
  {
    id: 'sinnoh-base',
    target: 'platinum',
    exclude: ['closeup'],
    generator: 'scripts/bake-hgss.ts --sheet platinum',
    format: 'webp',
    quality: 83,
  },
] as const;

function tarCommand(): string {
  return process.platform === 'win32' ? 'tar.exe' : 'bsdtar';
}

function toPosix(path: string): string {
  return path.split(sep).join('/');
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

export async function sha256File(path: string): Promise<FileRecord> {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    const buffer = chunk as Buffer;
    bytes += buffer.length;
    hash.update(buffer);
  }
  return { bytes, sha256: hash.digest('hex') };
}

export async function collectFiles(
  directory: string,
  exclude: readonly string[] = [],
  base = directory,
): Promise<Record<string, FileRecord>> {
  const files: Record<string, FileRecord> = {};
  if (!(await exists(directory))) return files;
  const entries = (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = join(directory, entry.name);
    const rel = toPosix(relative(base, full));
    if (exclude.some(prefix => rel === prefix || rel.startsWith(prefix + '/'))) continue;
    if (entry.isDirectory()) {
      Object.assign(files, await collectFiles(full, exclude, base));
    } else if (entry.isFile()) {
      files[rel] = await sha256File(full);
    }
  }
  return files;
}

export async function verifyPackageFiles(
  terrainDir: string,
  pkg: TerrainPackage,
): Promise<{ ok: boolean; errors: string[] }> {
  const errors: string[] = [];
  const targetDir = join(terrainDir, pkg.target);
  const actual = await collectFiles(targetDir, pkg.exclude ?? []);
  const expectedKeys = Object.keys(pkg.files).sort();
  const actualKeys = Object.keys(actual).sort();

  for (const key of expectedKeys) {
    const expected = pkg.files[key];
    const found = actual[key];
    if (!found) {
      errors.push(`${pkg.id}: missing file ${key}`);
      continue;
    }
    if (found.bytes !== expected.bytes || found.sha256 !== expected.sha256) {
      errors.push(`${pkg.id}: hash mismatch for ${key}`);
    }
  }
  for (const key of actualKeys) {
    if (!Object.hasOwn(pkg.files, key)) {
      errors.push(`${pkg.id}: unexpected extra file ${key}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

async function download(url: string, destination: string): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    let retryable = true;
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'Pokeco-terrain-sync', 'Accept-Encoding': 'identity' },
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
      await sleep(2 ** (attempt + 1) * 1000);
    }
  }
}

async function createTarGz(sourceDir: string, destination: string, fileList: string[]): Promise<void> {
  const args = ['-czf', destination, '-C', sourceDir];
  if (process.platform !== 'win32') args.unshift('--no-xattrs', '--no-mac-metadata');
  await run(tarCommand(), [...args, ...fileList], {
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  });
}

async function extractTarGz(archive: string, destination: string): Promise<void> {
  await mkdir(destination, { recursive: true });
  const args = ['-xzf', archive, '-C', destination];
  if (process.platform !== 'win32') args.push('--no-same-owner', '--no-same-permissions');
  await run(tarCommand(), args);
}

async function installPackageDirectory(extractedDir: string, targetDir: string, exclude: readonly string[] = []): Promise<void> {
  await mkdir(dirname(targetDir), { recursive: true });
  if (!exclude.length) {
    const parent = dirname(targetDir);
    const staging = await mkdtemp(join(parent, '.terrain-stage-'));
    const backup = `${targetDir}.previous-${process.pid}`;
    try {
      await cp(extractedDir, staging, { recursive: true });
      const hadExisting = await exists(targetDir);
      if (hadExisting) await rename(targetDir, backup);
      try {
        await rename(staging, targetDir);
      } catch (error) {
        if (hadExisting && (await exists(backup))) await rename(backup, targetDir);
        throw error;
      }
      if (hadExisting) await rm(backup, { recursive: true, force: true });
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
    return;
  }

  // Target has excluded subdirectories (e.g. hgss/closeup) that belong to another package:
  // preserve excluded entries while atomically replacing everything else.
  await mkdir(targetDir, { recursive: true });
  const existing = await readdir(targetDir);
  for (const name of existing) {
    if (exclude.includes(name)) continue;
    await rm(join(targetDir, name), { recursive: true, force: true });
  }
  const incoming = await readdir(extractedDir);
  for (const name of incoming) {
    await cp(join(extractedDir, name), join(targetDir, name), { recursive: true });
  }
}

async function packPackages(outDir: string, releaseTag: string, onlyId?: string): Promise<void> {
  if (onlyId !== undefined && !PACKAGE_SPECS.some(spec => spec.id === onlyId)) {
    throw new Error(`Unknown terrain package: ${onlyId}`);
  }
  await mkdir(outDir, { recursive: true });
  const sceneManifest = JSON.parse(await readFile(join(TERRAIN_DIR, 'manifest.json'), 'utf8')) as {
    version: number; tile: number; pad: number; scenes: Record<string, string>;
  };
  const existingManifest: TerrainAssetsManifest | undefined = (await exists(MANIFEST_PATH))
    ? JSON.parse(await readFile(MANIFEST_PATH, 'utf8')) : undefined;
  const byId = new Map((existingManifest?.packages ?? []).map(pkg => [pkg.id, pkg]));

  for (const spec of PACKAGE_SPECS) {
    if (onlyId && spec.id !== onlyId) continue;
    const targetDir = join(TERRAIN_DIR, spec.target);
    const exclude = 'exclude' in spec ? [...spec.exclude] : [];
    const files = await collectFiles(targetDir, exclude);
    const fileKeys = Object.keys(files).sort();
    if (!fileKeys.length) throw new Error(`No files found for terrain package ${spec.id} in ${targetDir}`);

    let sourceHash: string;
    let tile = sceneManifest.tile;
    let pad = sceneManifest.pad;
    let levels: number[] | undefined;

    if ('sceneId' in spec) {
      sourceHash = sceneManifest.scenes[spec.sceneId];
      if (!sourceHash) throw new Error(`Missing scene hash for ${spec.sceneId}`);
    } else {
      const subManifest = JSON.parse(await readFile(join(targetDir, 'manifest.json'), 'utf8')) as {
        hash: string; tile: number; pad: number; levels: number[];
      };
      sourceHash = subManifest.hash;
      tile = subManifest.tile;
      pad = subManifest.pad;
      levels = subManifest.levels;
    }

    const bakeConfig = {
      generator: spec.generator,
      format: spec.format,
      quality: spec.quality,
      tile,
      pad,
      ...(levels ? { levels } : {}),
    };
    const inputHash = createHash('sha256')
      .update(JSON.stringify({ sourceHash, bakeConfig }))
      .digest('hex');

    const tempArchive = join(outDir, `${spec.id}.tmp.tar.gz`);
    await createTarGz(targetDir, tempArchive, fileKeys);
    const archiveRecord = await sha256File(tempArchive);
    const shortHash = archiveRecord.sha256.slice(0, 8);
    const filename = `${spec.id}-${shortHash}.tar.gz`;
    const finalArchive = join(outDir, filename);
    await rename(tempArchive, finalArchive);

    const url = `https://github.com/${REPO}/releases/download/${releaseTag}/${filename}`;
    byId.set(spec.id, {
      id: spec.id,
      target: spec.target,
      ...(exclude.length ? { exclude } : {}),
      inputHash,
      bakeConfig,
      archive: { filename, url, bytes: archiveRecord.bytes, sha256: archiveRecord.sha256 },
      files,
    });
    console.log(`Packed ${filename} (${fileKeys.length} files, ${archiveRecord.bytes} bytes, sha256=${shortHash})`);
  }

  const manifest: TerrainAssetsManifest = {
    schemaVersion: 1,
    releaseTag,
    repository: REPO,
    packages: [...byId.values()],
  };
  await writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Updated ${relative(ROOT, MANIFEST_PATH)}`);
}

async function restorePackages(onlyId?: string, archiveDir?: string): Promise<void> {
  const manifest: TerrainAssetsManifest = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
  const selected = onlyId ? manifest.packages.filter(pkg => pkg.id === onlyId) : manifest.packages;
  if (!selected.length) throw new Error(`Unknown terrain package: ${onlyId}`);

  for (const pkg of selected) {
    const current = await verifyPackageFiles(TERRAIN_DIR, pkg);
    if (current.ok) {
      console.log(`Terrain package ${pkg.id} already verified (${Object.keys(pkg.files).length} files).`);
      continue;
    }
    const work = await mkdtemp(join(tmpdir(), `pokeco-terrain-${pkg.id}-`));
    try {
      const archivePath = join(work, pkg.archive.filename);
      if (archiveDir) {
        await cp(join(archiveDir, pkg.archive.filename), archivePath);
      } else {
        console.log(`Downloading ${pkg.archive.filename} (${pkg.archive.bytes} bytes)...`);
        await download(pkg.archive.url, archivePath);
      }
      const downloaded = await sha256File(archivePath);
      if (downloaded.bytes !== pkg.archive.bytes || downloaded.sha256 !== pkg.archive.sha256) {
        throw new Error(
          `Archive checksum mismatch for ${pkg.id}: expected ${pkg.archive.sha256} (${pkg.archive.bytes} B), got ${downloaded.sha256} (${downloaded.bytes} B)`,
        );
      }
      const extracted = join(work, 'extracted');
      await extractTarGz(archivePath, extracted);
      const checkExtracted = await verifyPackageFiles(work, { ...pkg, target: 'extracted', exclude: [] });
      if (!checkExtracted.ok) {
        throw new Error(`Extracted archive failed file verification:\n${checkExtracted.errors.join('\n')}`);
      }
      await installPackageDirectory(extracted, join(TERRAIN_DIR, pkg.target), pkg.exclude ?? []);
      const verified = await verifyPackageFiles(TERRAIN_DIR, pkg);
      if (!verified.ok) {
        throw new Error(`Installed terrain package failed verification:\n${verified.errors.join('\n')}`);
      }
      console.log(`Restored ${pkg.id} (${Object.keys(pkg.files).length} files verified).`);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }
}

export async function checkPackageInput(directory: string, pkg: TerrainPackage): Promise<void> {
  const scene = pkg.id.startsWith('scene-');
  const source = JSON.parse(await readFile(join(directory, scene ? '' : pkg.target, 'manifest.json'), 'utf8'));
  const sourceHash = scene ? source.scenes[pkg.target] : source.hash;
  const { bakeConfig } = pkg;
  const digest = createHash('sha256').update(JSON.stringify({ sourceHash, bakeConfig })).digest('hex');
  if (!sourceHash || digest !== pkg.inputHash || source.tile !== bakeConfig.tile || source.pad !== bakeConfig.pad ||
      (!scene && JSON.stringify(source.levels) !== JSON.stringify(bakeConfig.levels))) {
    throw new Error('Terrain input mismatch for ' + pkg.id);
  }
}

async function checkPackages(onlyId?: string): Promise<void> {
  const manifest: TerrainAssetsManifest = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
  const selected = onlyId ? manifest.packages.filter(pkg => pkg.id === onlyId) : manifest.packages;
  if (!selected.length) throw new Error(`Unknown terrain package: ${onlyId}`);

  const allErrors: string[] = [];
  let totalFiles = 0;
  for (const pkg of selected) {
    const result = await verifyPackageFiles(TERRAIN_DIR, pkg);
    totalFiles += Object.keys(pkg.files).length;
    if (!result.ok) allErrors.push(...result.errors);
    else await checkPackageInput(TERRAIN_DIR, pkg);
  }
  if (allErrors.length) {
    throw new Error(`Terrain asset verification failed (${allErrors.length} issues):\n${allErrors.slice(0, 20).join('\n')}`);
  }
  console.log(`Verified ${selected.length} terrain packages (${totalFiles} files) against ${relative(ROOT, MANIFEST_PATH)}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: {
      check: { type: 'boolean' },
      restore: { type: 'boolean' },
      pack: { type: 'string' },
      tag: { type: 'string' },
      package: { type: 'string' },
      'archive-dir': { type: 'string' },
    },
  });
  const options = values as SyncOptions;
  if (options.pack) {
    await packPackages(options.pack, options.tag ?? 'terrain-assets-v1', options.package);
  } else if (options.restore) {
    await restorePackages(options.package, options['archive-dir'] ?? process.env.POKECO_TERRAIN_ARCHIVE_DIR);
  } else if (options.check) {
    await checkPackages(options.package);
  } else {
    console.error('Usage: node scripts/sync-terrain.ts [--restore | --check | --pack <dir> [--tag <releaseTag>]] [--package <id>]');
    process.exitCode = 1;
  }
}
