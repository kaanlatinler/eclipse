/** Serves the built files as deploy/nginx.conf does. `node test/serve.mjs` to look at them. */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = join(import.meta.dirname, '../out');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

const config = await readFile(join(import.meta.dirname, '../deploy/nginx.conf'), 'utf8');
const headers = Object.fromEntries(
  [...config.matchAll(/^\s*add_header (\S+) "(.+)" always;$/gm)].map(([, name, value]) => [
    name,
    value,
  ]),
);

export async function serve(port = 0) {
  const server = createServer(async (request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
    const names = path === '/' ? ['/index.html'] : [path, `${path}.html`];
    for (const name of names) {
      const body = await readFile(join(root, name)).catch(() => null);
      if (!body) continue;
      response.writeHead(200, { ...headers, 'content-type': TYPES[extname(name)] ?? 'text/plain' });
      response.end(body);
      return;
    }
    response.writeHead(404, { ...headers, 'content-type': TYPES['.html'] });
    response.end(await readFile(join(root, '404.html')));
  });
  await new Promise((done) => server.listen(port, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log((await serve(4173)).url);
}
