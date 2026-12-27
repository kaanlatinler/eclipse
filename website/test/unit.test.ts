import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Release } from '../src/config/releases';

// The website is built by a bundler, which finds files without an extension and behind `@/`.
const root = join(import.meta.dirname, '..');
registerHooks({
  resolve(specifier, context, next) {
    const path = specifier.startsWith('@/') ? join(root, 'src', specifier.slice(2)) : specifier;
    const local = path.startsWith('/') || path.startsWith('.');
    if (!local || /\.\w+$/.test(path)) return next(path, context);
    try {
      return next(`${path}.ts`, context);
    } catch {
      return next(`${path}/index.ts`, context);
    }
  },
});
const { latest, PLATFORMS, releases, requirements } = await import('../src/config/releases');
const { isDraft, legal } = await import('../src/config/legal');
const { contentOf, LOCALES } = await import('../src/content/index');
const { default: loader } = await import('../src/lib/image-loader');
const { SHOTS } = await import('../src/lib/shots');
const { WIDTHS } = await import('../src/lib/widths');

const release = (version: string, more: Partial<Release> = {}): Release => ({
  version,
  channel: 'stable',
  date: '2030-01-31',
  files: [
    {
      platform: 'windows',
      architecture: 'x64',
      format: 'exe',
      url: 'https://example.com/a.exe',
      bytes: 1,
      sha256: '0'.repeat(64),
    },
  ],
  ...more,
});

await test('offers the newest stable version that is public', () => {
  assert.equal(latest([]), undefined);
  assert.equal(latest([release('1.0.0', { date: null })]), undefined);
  assert.equal(latest([release('1.0.0', { files: [] })]), undefined);
  assert.equal(
    latest([release('2.0.0', { channel: 'beta' }), release('1.1.0'), release('1.0.0')])?.version,
    '1.1.0',
  );
});

await test('lists releases completely, the newest first', () => {
  const dates = releases.map(({ date }) => date ?? '9999-12-31');
  assert.deepEqual(dates, dates.toSorted().reverse());
  for (const { version, date, files } of releases) {
    if (date) assert.ok(!Number.isNaN(Date.parse(date)), `${version} has a date`);
    assert.equal(date !== null, files.length > 0, `${version} has a date and files, or neither`);
    for (const file of files) {
      const { architectures, formats } = requirements[file.platform];
      assert.match(file.url, /^https:\/\//);
      assert.match(file.sha256, /^[0-9a-f]{64}$/);
      assert.ok(file.bytes > 0);
      assert.ok(architectures.includes(file.architecture), file.url);
      assert.ok(formats.includes(file.format), file.url);
    }
  }
});

await test('says in every language what changed in each version', () => {
  for (const locale of LOCALES) {
    assert.deepEqual(
      Object.keys(contentOf(locale).changelog).toSorted(),
      releases.map(({ version }) => version).toSorted(),
    );
  }
});

await test('has instructions for every system', () => {
  for (const locale of LOCALES) {
    const { install, verify } = contentOf(locale).download;
    for (const platform of PLATFORMS) {
      assert.ok(install[platform].length > 0);
      assert.ok(verify.commands[platform]);
    }
  }
});

await test('gives every question its own address', () => {
  for (const locale of LOCALES) {
    const { categories } = contentOf(locale).faq;
    const ids = categories.flatMap(({ id, items }) => [id, ...items.map((item) => item.id)]);
    assert.equal(new Set(ids).size, ids.length);
  }
});

await test('calls the legal texts drafts while something is missing', () => {
  assert.equal(isDraft(), !legal.reviewed || Object.values(legal).includes(null));
});

await test('asks for pictures that exist', () => {
  for (const [name, { width }] of Object.entries(SHOTS)) {
    for (const wanted of [...WIDTHS, 2880]) {
      const file = loader({ src: `/shots/${name}@${width}`, width: wanted });
      assert.ok(existsSync(join(root, 'public', file)), file);
    }
  }
  assert.equal(loader({ src: '/shots/a@1000', width: 480 }), '/shots/a-480.webp');
  assert.equal(loader({ src: '/shots/a@1000', width: 1200 }), '/shots/a-1000.webp');
});
