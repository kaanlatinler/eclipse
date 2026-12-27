/**
 * Goes through the built website in a browser. Run `pnpm build` before. With SITE_URL both have to
 * get the same one.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { AxeBuilder } from '@axe-core/playwright';
import { chromium } from 'playwright-core';
import { isDraft, LEGAL_PAGES } from '../src/config/legal.ts';
import { serve } from './serve.mjs';

const PAGES = [
  '/',
  '/about',
  '/changelog',
  '/community',
  '/download',
  '/faq',
  '/features',
  '/privacy',
  '/support',
  '/terms',
];
const hidden = (path) => isDraft() && LEGAL_PAGES.includes(path.slice(1));
const WIDTHS = [320, 390, 768, 1024, 1440, 1920, 2560];
const SITE_URL = process.env.SITE_URL?.replace(/\/+$/, '');

let browser;
let site;
before(async () => {
  site = await serve();
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
});
after(async () => {
  await browser.close();
  site.close();
});

/** A page that collects everything that goes wrong in it. */
async function open(path, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    ...options,
  });
  const page = await context.newPage();
  const problems = [];
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('response', (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  page.on('request', (request) => {
    const { protocol, origin } = new URL(request.url());
    if (protocol.startsWith('http') && origin !== site.url) problems.push(`asks ${origin}`);
  });
  await page.goto(site.url + path, { waitUntil: 'networkidle' });
  return { page, problems, close: () => context.close() };
}

/** Goes down the page, so that everything that waits for it loads. */
async function readThrough(page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) {
      scrollTo({ top: y, behavior: 'instant' });
      await new Promise((done) => setTimeout(done, 60));
    }
  });
  await page.waitForLoadState('networkidle');
}

test('every page can be reached, and every link leads somewhere', async () => {
  const { page, close } = await open('/');
  const ids = new Map();
  const links = new Map();
  const queue = ['/'];
  while (queue.length > 0) {
    const path = queue.pop();
    if (ids.has(path)) continue;
    const response = await page.goto(site.url + path);
    assert.equal(response.status(), 200, path);
    const found = await page.evaluate(() => ({
      ids: [...document.querySelectorAll('[id]')].map(({ id }) => id),
      links: [...document.querySelectorAll('a')].map((a) => a.href),
    }));
    ids.set(path, new Set(found.ids));
    links.set(path, found.links);
    for (const link of found.links) {
      const { origin, pathname } = new URL(link);
      if (origin === site.url) queue.push(pathname);
    }
  }
  assert.deepEqual([...ids.keys()].toSorted(), PAGES);
  for (const [path, all] of links) {
    for (const link of all) {
      const { origin, pathname, hash, protocol } = new URL(link);
      if (origin !== site.url) assert.match(protocol, /^(https|mailto):$/, `${path}: ${link}`);
      else if (hash) assert.ok(ids.get(pathname).has(hash.slice(1)), `${path}: ${link}`);
    }
  }
  await close();
});

test('every page describes itself', async () => {
  const { page, close } = await open('/');
  const seen = { title: new Set(), description: new Set() };
  for (const path of PAGES) {
    await page.goto(site.url + path);
    const head = await page.evaluate(() => {
      const of = (selector, name = 'content') =>
        document.querySelector(selector)?.getAttribute(name) ?? null;
      return {
        title: document.title,
        description: of('meta[name=description]'),
        ogTitle: of('meta[property="og:title"]'),
        ogImage: of('meta[property="og:image"]'),
        card: of('meta[name="twitter:card"]'),
        robots: of('meta[name=robots]'),
        canonical: of('link[rel=canonical]', 'href'),
        icon: of('link[rel=icon]', 'href'),
        language: document.documentElement.lang,
        levels: [...document.querySelectorAll('h1,h2,h3,h4')].map((h) => Number(h.tagName[1])),
        data: [...document.querySelectorAll('script[type="application/ld+json"]')].map(
          ({ textContent }) => textContent,
        ),
      };
    });
    assert.ok(head.title.length > 0 && head.title.length <= 65, `${path}: ${head.title}`);
    assert.ok(
      head.description.length >= 50 && head.description.length <= 165,
      `${path}: ${head.description.length}`,
    );
    for (const name of ['title', 'description']) {
      assert.ok(!seen[name].has(head[name]), `${path}: ${name} is not its own`);
      seen[name].add(head[name]);
    }
    assert.equal(head.ogTitle, head.title);
    assert.equal(head.card, 'summary_large_image');
    assert.equal(head.language, 'en');
    assert.ok(head.icon);
    const image = await page.request.get(site.url + new URL(head.ogImage).pathname);
    assert.equal(image.status(), 200, head.ogImage);
    assert.equal(head.levels.filter((level) => level === 1).length, 1, `${path}: one h1`);
    head.levels.forEach((level, i) => {
      assert.ok(i === 0 || level <= head.levels[i - 1] + 1, `${path}: heading ${i} skips a level`);
    });
    for (const text of head.data) assert.ok(JSON.parse(text)['@context']);
    if (SITE_URL) {
      assert.equal(head.canonical.replace(/\/$/, ''), (SITE_URL + path).replace(/\/$/, ''));
      assert.ok(head.ogImage.startsWith(SITE_URL));
      assert.match(head.robots, hidden(path) ? /^noindex/ : /^index/, path);
    } else {
      assert.equal(head.canonical, null);
      assert.match(head.robots, /noindex/);
    }
  }
  const robots = await (await page.request.get(`${site.url}/robots.txt`)).text();
  const sitemap = await (await page.request.get(`${site.url}/sitemap.xml`)).text();
  const listed = [...sitemap.matchAll(/<loc>(.+?)<\/loc>/g)].map(([, url]) => url);
  if (SITE_URL) {
    assert.ok(robots.includes(`Sitemap: ${SITE_URL}/sitemap.xml`));
    assert.deepEqual(
      listed.map((url) => new URL(url).pathname).toSorted(),
      PAGES.filter((path) => !hidden(path)),
    );
    assert.ok(listed.every((url) => url.startsWith(SITE_URL)));
  } else {
    assert.match(robots, /Disallow: \/$/m);
    assert.deepEqual(listed, []);
  }
  await close();
});

// Each has a browser context of its own, so they do not get in each other's way.
describe('pages', { concurrency: 4 }, () => {
  for (const path of PAGES) {
    test(`${path} fits, loads and is accessible`, async () => {
      const { page, problems, close } = await open(path, { reducedMotion: 'reduce' });
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(80);
        const wide = await page.evaluate(() => {
          const limit = document.documentElement.clientWidth;
          // What leaves the page on purpose is cut off by something around it.
          const cut = (element) => {
            for (let up = element.parentElement; up; up = up.parentElement) {
              if (getComputedStyle(up).overflowX !== 'visible') return true;
            }
            return false;
          };
          return {
            over: document.documentElement.scrollWidth - limit,
            clipped: [...document.querySelectorAll('main a, main button, header a, h1, h2, main p')]
              .filter((element) => {
                const { width: own, right, left } = element.getBoundingClientRect();
                return own > 0 && !cut(element) && (right > limit + 1 || left < -1);
              })
              .map(({ textContent }) => textContent),
          };
        });
        assert.deepEqual(wide, { over: 0, clipped: [] }, `${path} at ${width}`);
      }
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await readThrough(page);
        const broken = await page.evaluate(() =>
          [...document.images]
            .filter((image) => image.checkVisibility() && (!image.complete || !image.naturalWidth))
            .map(({ src }) => src),
        );
        assert.deepEqual(broken, [], `${path} at ${width}`);
        const { violations } = await new AxeBuilder({ page }).analyze();
        assert.deepEqual(
          violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html.slice(0, 160))]),
          [],
          `${path} at ${width}`,
        );
      }
      assert.deepEqual(problems, []);
      await close();
    });

    test(`${path} moves without errors`, async () => {
      const { page, problems, close } = await open(path);
      await readThrough(page);
      assert.deepEqual(problems, []);
      await close();
    });
  }
});

test('the content is there without JavaScript', async () => {
  for (const path of PAGES) {
    const { page, close } = await open(path, { javaScriptEnabled: false });
    const hidden = await page.evaluate(() =>
      [...document.querySelectorAll('h1, h2')]
        .filter((heading) => !heading.checkVisibility({ opacityProperty: true }))
        .map(({ textContent }) => textContent),
    );
    assert.deepEqual(hidden, [], path);
    await close();
  }
});

test('the menu of small screens opens, leads on and closes', async () => {
  const { page, problems, close } = await open('/', { viewport: { width: 390, height: 844 } });
  const menu = page.getByRole('dialog', { name: 'Menu' });
  const opener = page.getByRole('button', { name: 'Open menu' });
  await opener.click();
  await menu.waitFor();
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  assert.ok(await opener.evaluate((button) => button === document.activeElement));
  await opener.click();
  await page.getByRole('button', { name: 'Close menu' }).click();
  await menu.waitFor({ state: 'hidden' });
  await opener.click();
  await menu.getByRole('link', { name: 'Features' }).click();
  await page.waitForURL('**/features');
  await menu.waitFor({ state: 'hidden' });
  await page.goBack();
  await page.waitForURL(`${site.url}/`);
  assert.deepEqual(problems, []);
  await close();
});

test('the first Tab offers to skip to the content, and the focus is visible', async () => {
  const { page, close } = await open('/');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  assert.ok(await skip.evaluate((link) => link === document.activeElement));
  await page.keyboard.press('Enter');
  assert.equal(new URL(page.url()).hash, '#content');
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    const seen = await page.evaluate(() => {
      const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(document.activeElement);
      return (outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2) || boxShadow !== 'none';
    });
    assert.ok(seen, await page.evaluate(() => document.activeElement.outerHTML.slice(0, 200)));
  }
  await close();
});

test('the home page shows features, areas and layouts of a call', async () => {
  const { page, problems, close } = await open('/');
  const voice = page.getByRole('button', { name: 'Voice channels', exact: true });
  await voice.click();
  assert.equal(await voice.getAttribute('aria-expanded'), 'true');
  const area = page.getByRole('button', { name: /^Channels/ });
  await area.click();
  assert.equal(await area.getAttribute('aria-pressed'), 'true');
  const tabs = page.getByRole('tab');
  await tabs.first().focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await tabs.nth(1).getAttribute('aria-selected'), 'true');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await tabs.last().getAttribute('aria-selected'), 'true');
  assert.ok(await tabs.last().evaluate((tab) => tab === document.activeElement));
  assert.deepEqual(problems, []);
  await close();
});

test('the questions open, and can be searched and linked to', async () => {
  const { page, problems, close } = await open('/faq');
  const questions = page.locator('main details');
  const all = await questions.count();
  await questions.first().locator('summary').press('Enter');
  assert.ok(await questions.first().evaluate((details) => details.open));
  const search = page.getByRole('textbox', { name: 'Search the questions' });
  await search.fill('administrator');
  await page
    .getByRole('status')
    .filter({ hasText: /^\d+ questions?$/ })
    .waitFor();
  assert.ok((await questions.count()) < all);
  await search.fill('xyzzy');
  await page.getByRole('status').filter({ hasText: 'Nothing found' }).waitFor();
  assert.equal(await questions.count(), 0);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.waitForFunction((n) => document.querySelectorAll('main details').length === n, all);
  const id = await questions.last().getAttribute('id');
  await page.goto(`${site.url}/faq#${id}`);
  await page.reload();
  await page.waitForFunction((name) => document.getElementById(name).open, id);
  assert.deepEqual(problems, []);
  await close();
});

test('downloads are real, or said to be missing', async () => {
  const { releases, latest } = await import('../src/config/releases.ts');
  const files = latest()?.files.map(({ url }) => url) ?? [];
  for (const path of ['/', '/download']) {
    const { page, close } = await open(path);
    const offered = await page.evaluate(() =>
      [...document.querySelectorAll('main a')]
        .map(({ href }) => href)
        .filter((href) => /\.(exe|dmg|AppImage|deb)$/.test(href)),
    );
    assert.deepEqual([...new Set(offered)].toSorted(), files.toSorted(), path);
    const missing = await page.getByText('Not available yet', { exact: true }).count();
    assert.equal(missing > 0, files.length === 0, path);
    await close();
  }
  assert.ok(releases.length > 0);
});

test('a wrong address says so and leads back', async () => {
  const { page, close } = await open('/nowhere');
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.getByRole('link', { name: 'Go to the home page' }).click();
  await page.waitForURL(`${site.url}/`);
  await close();
});
