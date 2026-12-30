import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
};

/** The path GitHub Pages serves the app from. Nothing outside it answers. */
const BASE = '/budget-app/';

/**
 * Serves the built app from `dist/` at `/budget-app/` on a port of its own, as the first version, until `release()`
 * switches it to a second version in which one file changed: index.html carries a marker, and the
 * service worker lists index.html under a new revision, as the next real build would.
 */
export async function twoVersions() {
  const sw = await readFile('dist/sw.js', 'utf8');
  const html = await readFile('dist/index.html', 'utf8');
  const entry = /\{url:"index\.html",revision:"[0-9a-f]+"\}/.exec(sw);
  if (!entry) throw new Error('dist/sw.js does not precache index.html');
  const second: Record<string, string> = {
    'index.html': html.replace('<head>', '<head>\n    <meta name="version" content="second">'),
    'sw.js': sw.replace(entry[0], '{url:"index.html",revision:"00000000000000000000000000000002"}'),
  };
  let released = false;
  const server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname);
    if (!pathname.startsWith(BASE)) {
      response.writeHead(404);
      response.end();
      return;
    }
    const path = pathname.slice(BASE.length) || 'index.html';
    const body = released && path in second ? Promise.resolve(second[path]!) : readFile(`dist/${path}`);
    body.then(
      (content) => {
        response.writeHead(200, { 'content-type': TYPES[path.slice(path.lastIndexOf('.'))] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
        response.end(content);
      },
      () => {
        response.writeHead(404);
        response.end();
      },
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  return {
    url: `http://127.0.0.1:${server.address().port}${BASE}`,
    release: () => { released = true; },
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
