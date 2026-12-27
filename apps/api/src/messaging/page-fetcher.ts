import type { LookupFunction } from 'node:net';
import { lookup as resolve } from 'node:dns';
import * as http from 'node:http';
import * as https from 'node:https';
import { Parser } from 'htmlparser2';
import ipaddr from 'ipaddr.js';

const TIMEOUT_MS = 5_000;
const MAX_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;

export interface Page {
  title: string | null;
  description: string | null;
  siteName: string | null;
}

export interface Rules {
  allowsPort(port: string): boolean;
  allowsAddress(address: string): boolean;
}

/** The public internet, and nothing that only this server can reach. */
export const PUBLIC_INTERNET: Rules = {
  // Empty means the default port of the scheme.
  allowsPort: (port) => port === '',
  allowsAddress: (address) =>
    // `process` unwraps IPv4 inside IPv6. Every special range has a name other than unicast.
    ipaddr.isValid(address) && ipaddr.process(address).range() === 'unicast',
};

/**
 * Reads what a web page says about itself. People choose the address, so it could point into our
 * own network. The address is therefore checked at the only moment that counts, when the
 * connection is made, and for each redirect again. Null if there is nothing to show.
 */
export async function fetchPage(address: string, rules = PUBLIC_INTERNET): Promise<Page | null> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url: URL | null = URL.parse(address);
  for (let hop = 0; url && hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowed(url, rules)) return null;
    const response = await request(url, rules, signal);
    const { statusCode = 0, headers } = response;
    if (statusCode >= 300 && statusCode < 400 && headers.location) {
      response.destroy();
      url = URL.parse(headers.location, url.href);
      continue;
    }
    if (statusCode !== 200 || !/^text\/html\b/i.test(headers['content-type'] ?? '')) {
      response.destroy();
      return null;
    }
    return parse(response);
  }
  return null;
}

function isAllowed(url: URL, rules: Rules): boolean {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password || !rules.allowsPort(url.port)) return false;
  // Node does not look up a host that already is an address, so `lookup` would not see it.
  const host = url.hostname.replace(/^\[|\]$/g, '');
  return !ipaddr.isValid(host) || rules.allowsAddress(host);
}

function request(url: URL, rules: Rules, signal: AbortSignal): Promise<http.IncomingMessage> {
  const lookup: LookupFunction = (host, options, done) => {
    resolve(host, { all: true }, (error, addresses) => {
      if (error) {
        done(error, []);
      } else if (addresses.every(({ address }) => rules.allowsAddress(address))) {
        // Which form Node expects depends on whether it wants to choose between them itself.
        if (options.all) done(null, addresses);
        else done(null, addresses[0]?.address ?? '', addresses[0]?.family);
      } else {
        done(new Error('This name leads to an address that is not public'), []);
      }
    });
  };
  return new Promise((succeed, fail) => {
    const { get } = url.protocol === 'https:' ? https : http;
    get(
      url,
      {
        lookup,
        signal,
        agent: false,
        maxHeaderSize: 16 * 1024,
        headers: {
          Accept: 'text/html',
          'Accept-Encoding': 'identity',
          'User-Agent': 'Mozilla/5.0 (compatible; EclipseLinkPreview/1.0)',
        },
      },
      succeed,
    ).on('error', fail);
  });
}

async function parse(response: http.IncomingMessage): Promise<Page | null> {
  const meta = new Map<string, string>();
  let title = '';
  let inTitle = false;
  const head = { ended: false };
  const parser = new Parser({
    onopentag(name, { property, name: key = property, content }) {
      if (name === 'title' && title === '') inTitle = true;
      if (name === 'meta' && key && content && !meta.has(key.toLowerCase())) {
        meta.set(key.toLowerCase(), content);
      }
      if (name === 'body') head.ended = true;
    },
    ontext(text) {
      if (inTitle && title.length < 1000) title += text;
    },
    onclosetag(name) {
      if (name === 'title') inTitle = false;
      if (name === 'head') head.ended = true;
    },
  });
  const decoder = new TextDecoder(charsetOf(response.headers['content-type']));
  let received = 0;
  for await (const chunk of response as AsyncIterable<Buffer>) {
    received += chunk.length;
    parser.write(decoder.decode(chunk, { stream: true }));
    if (head.ended || received >= MAX_BYTES) break;
  }
  const page = {
    title: clean(meta.get('og:title') ?? title, 300),
    description: clean(meta.get('og:description') ?? meta.get('description'), 500),
    siteName: clean(meta.get('og:site_name'), 100),
  };
  return page.title || page.description ? page : null;
}

function charsetOf(contentType = ''): string {
  const label = /charset="?([\w-]+)/i.exec(contentType)?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(label).encoding;
  } catch {
    // A page may name an encoding that does not exist. Most pages are UTF-8 all the same.
    return 'utf-8';
  }
}

/** One line of plain text without anything invisible. */
function clean(text: string | undefined, max: number): string | null {
  const line = text
    ?.replaceAll(/[\p{Cc}\p{Bidi_Control}\p{Z}]+/gu, ' ')
    .trim()
    .slice(0, max)
    // Not half of a character that takes two units.
    .replace(/[\ud800-\udbff]$/, '');
  return line || null;
}
