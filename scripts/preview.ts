import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { lstat, readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hasErrorCode } from './node-error.ts';

const mimeTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.ts': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.ndjson': 'application/x-ndjson; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.wasm': 'application/wasm',
  '.pmtiles': 'application/vnd.pmtiles',
  '.gz': 'application/gzip',
};
const host = '127.0.0.1';

export function previewServer(directory = new URL('../dist/', import.meta.url)) {
  return createServer(async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }

    const path = (request.url ?? '').split('?')[0];
    const name = path === '/' ? 'index.html' : path.slice(1);
    const assetPath = path.replace(/^\/assets\/[0-9a-f]{24}\//, '/');
    if (assetPath !== '/' && (!/^\/(?:[\w.-]+|terrain\/[\w-]+\/tiles\.pmtiles|compact\/renderer\.json|buildings\/(?:(?:emerald|platinum)\/)?[a-z-]+\.webp|api\/v1\/manifest\.json|terrain\/[\w-]+\/(?:[1248]\/)?(?:preview|\d+-\d+)\.webp|terrain\/(?:hgss|platinum)\/closeup\/(?:manifest\.json|(?:16|32)\/\d+-\d+\.webp)|types\/[\w-]+\.d\.ts|pokedex\/(?:[0-9]+|moves)\.json|encounters\/(?:(?:index|coverage|locale-coverage)|(?:places|species)\/[0-9]+)\.json|map-data\/(?:index\.json|[\w-]+\.ndjson)|routing\/[\w-]+\.json|regions\/[\w-]+(?:\.json|\/[0-9]+-[0-9]+\.json))$/.test(assetPath)
      || assetPath === '/.' || assetPath === '/..')) {
      response.writeHead(404).end();
      return;
    }

    try {
      const file = new URL(name, directory);
      const stat = await lstat(file);
      if (!stat.isFile()) {
        response.writeHead(404).end();
        return;
      }

      if (name.endsWith('.pmtiles') && request.headers.range) {
        const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range);
        const start = Number(range?.[1]), end = Math.min(Number(range?.[2]),stat.size-1);
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) {
          response.writeHead(416, {'Content-Range': 'bytes */'+stat.size}).end();
          return;
        }
        response.writeHead(206, {
          'Content-Type': mimeTypes['.pmtiles'], 'Accept-Ranges':'bytes',
          'Content-Length': end-start+1, 'Content-Range': 'bytes '+start+'-'+end+'/'+stat.size,
          ETag: '"'+stat.size+'-'+stat.mtimeMs+'"',
        });
        if (request.method === 'HEAD') response.end();
        else {
          const stream = createReadStream(file,{start,end});
          response.once('close', () => stream.destroy());
          stream.on('error', () => response.destroy()).pipe(response);
        }
        return;
      }
      const body = request.method === 'HEAD' ? undefined : await readFile(file);
      response.writeHead(200, {
        'Content-Type': mimeTypes[extname(name)] ?? 'text/plain; charset=utf-8',
        'Content-Length': body?.length ?? stat.size,
      }).end(body);
    } catch (error) {
      response.writeHead(hasErrorCode(error, 'ENOENT') ? 404 : 500).end();
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port = 4173;
  previewServer().listen(port, host, () => console.log(`Pokéco preview at http://${host}:${port}/`));
}
