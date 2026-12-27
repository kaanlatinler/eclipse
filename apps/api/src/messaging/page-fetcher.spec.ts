import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { linksIn } from './link-previews.service.js';
import { fetchPage, PUBLIC_INTERNET, type Rules } from './page-fetcher.js';

const LOCAL: Rules = { allowsPort: () => true, allowsAddress: () => true };

describe('fetchPage', () => {
  let server: Server;
  let origin: string;
  let hits: string[];

  beforeAll(async () => {
    server = createServer(({ url = '/' }, response) => {
      hits.push(url);
      const html = (body: string) => {
        response.setHeader('Content-Type', 'text/html');
        response.end(body);
      };
      if (url === '/page') {
        html(`<title>T</title><meta name="description" content="A
          <b>\u202e description"><meta property="og:site_name" content="S"><body>`);
      } else if (url === '/svg') html('<svg><title>Logo</title></svg>');
      else if (url === '/empty') html('<p>nothing');
      else if (url === '/json') response.setHeader('Content-Type', 'application/json').end('{}');
      else if (url === '/huge') {
        response.setHeader('Content-Type', 'text/html');
        const more = () => {
          while (!response.destroyed && response.write('<meta name="x" content="y">'.repeat(1000)));
          response.once('drain', more);
        };
        more();
      } else if (url.startsWith('/to?')) {
        response.writeHead(302, { Location: decodeURIComponent(url.slice(4)) }).end();
      } else response.writeHead(404).end();
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  beforeEach(() => {
    hits = [];
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it('reads the description of a page as plain text', async () => {
    expect(await fetchPage(`${origin}/page`, LOCAL)).toEqual({
      title: 'T',
      description: 'A <b> description',
      siteName: 'S',
    });
    expect(await fetchPage(`${origin}/to?/page`, LOCAL)).toMatchObject({ title: 'T' });
  });

  it('shows nothing for what is no page', async () => {
    for (const path of ['/empty', '/json', '/missing', '/huge']) {
      expect(await fetchPage(origin + path, LOCAL)).toBeNull();
    }
  });

  it('gives up on endless redirects', async () => {
    const loop = `${origin}/to?${encodeURIComponent('/to?/page')}`;
    expect(await fetchPage(loop, LOCAL)).toMatchObject({ title: 'T' });
    let deep = '/page';
    for (let i = 0; i < 5; i++) deep = `/to?${encodeURIComponent(deep)}`;
    expect(await fetchPage(origin + deep, LOCAL)).toBeNull();
    expect(hits).not.toContain('/page/page');
  });

  it.each([
    'http://127.0.0.1/',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://0.0.0.0/',
    'http://10.0.0.8/',
    'http://100.64.0.1/',
    'http://169.254.169.254/latest/meta-data',
    'http://192.168.1.1/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[fd00::1]/',
    'http://[fe80::1]/',
    'http://[64:ff9b::7f00:1]/',
    'http://[2002:7f00:1::]/',
    'http://example.com:22/',
    'http://user:pass@example.com/',
    'file:///etc/passwd',
    'ftp://example.com/',
    'not a url',
  ])('never asks %s', async (address) => {
    expect(await fetchPage(address, PUBLIC_INTERNET)).toBeNull();
  });

  it('checks the address behind a name, and after a redirect', async () => {
    const { port } = new URL(origin);
    const anyPort = { ...PUBLIC_INTERNET, allowsPort: () => true };
    await expect(fetchPage(`http://localhost:${port}/page`, anyPort)).rejects.toThrow('not public');
    expect(hits).toEqual([]);

    let calls = 0;
    const firstOnly = { allowsPort: () => true, allowsAddress: () => calls++ === 0 };
    const target = encodeURIComponent(`${origin}/page`);
    expect(await fetchPage(`${origin}/to?${target}`, firstOnly)).toBeNull();
    expect(hits).toEqual([`/to?${target}`]);
  });
});

describe('linksIn', () => {
  it('finds a few links without the punctuation around them', () => {
    const text = 'See https://a.example/x?y=1, (http://b.example/z). https://a.example/x?y=1#top';
    expect(linksIn(text)).toEqual(['https://a.example/x?y=1', 'http://b.example/z']);
    expect(linksIn('javascript:alert(1) xhttp://a https://')).toEqual([]);
    expect(
      linksIn(Array.from({ length: 9 }, (_, i) => `http://a.example/${i}`).join(' ')),
    ).toHaveLength(3);
  });
});
