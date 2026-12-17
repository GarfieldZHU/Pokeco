import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';

export async function publishWebRelease(
  assets: string, destination: string, template: string, commit: string | null,
): Promise<string> {
  const hash = createHash('sha256');
  const entries = await readdir(assets, { recursive: true, withFileTypes: true });
  const files = entries
    .filter(entry => entry.isFile())
    .map(entry => relative(assets, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
  const digests: Buffer[] = new Array(files.length);
  const batchSize = 64;
  for (let i = 0; i < files.length; i += batchSize) {
    await Promise.all(files.slice(i, i + batchSize).map(async (file, offset) => {
      digests[i + offset] = createHash('sha256').update(await readFile(resolve(assets, file))).digest();
    }));
  }
  for (let i = 0; i < files.length; i++) {
    hash.update(files[i] + '\0');
    hash.update(digests[i]);
  }
  const version = hash.digest('hex').slice(0, 24);
  const assetRoot = `assets/${version}`;

  await rm(destination, { recursive: true, force: true });
  await mkdir(join(destination, 'assets'), { recursive: true });
  await cp(assets, join(destination, assetRoot), { recursive: true });
  await writeFile(join(destination, 'index.html'), template.replaceAll('__POKECO_ASSETS__', assetRoot));
  await writeFile(join(destination, 'release.json'), JSON.stringify({ commit, assets: assetRoot }) + '\n');
  return assetRoot;
}
