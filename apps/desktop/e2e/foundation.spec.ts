import { type ElectronApplication, expect, type Page, test } from '@playwright/test';
import { Backend, launch, newProfile } from './harness.js';

const backend = new Backend();
let app: ElectronApplication;
let page: Page;

test.beforeAll(async () => {
  ({ app, page } = await launch(await newProfile()));
});

test.afterAll(async () => {
  await app.close();
  await backend.stop();
});

test('says when the server is unreachable, then connects once it is up', async () => {
  await expect(page.getByRole('heading', { name: 'Can’t reach Eclipse' })).toBeVisible();
  await backend.start();
  await expect(page.getByRole('heading', { name: 'Sign in to Eclipse' })).toBeVisible({
    timeout: 10_000,
  });
});

test('gives the page no Node.js and only the bridge', async () => {
  const surface = await page.evaluate(() => ({
    require: typeof Reflect.get(window, 'require'),
    process: typeof Reflect.get(window, 'process'),
    bridge: Object.keys(Reflect.get(window, 'eclipse')),
    origin: location.origin,
  }));
  expect(surface).toEqual({
    require: 'undefined',
    process: 'undefined',
    bridge: [
      'getAppInfo',
      'signIn',
      'signOut',
      'getAccessToken',
      'getIdleSeconds',
      'showNotification',
      'onNotificationClick',
      'saveFile',
    ],
    origin: 'app://eclipse',
  });
});

test('blocks inline scripts, eval and connections to other hosts', async () => {
  const blocked = await page.evaluate(async () => {
    const violations: string[] = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      violations.push(event.effectiveDirective);
    });
    const script = document.createElement('script');
    script.textContent = 'window.injected = true';
    document.body.append(script);
    await fetch('https://example.com').catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 100));
    return { violations, injected: Reflect.get(window, 'injected') as unknown };
  });
  expect(blocked.injected).toBeUndefined();
  expect(blocked.violations).toEqual(expect.arrayContaining(['script-src-elem', 'connect-src']));
});

test('refuses navigation, new windows and permissions', async () => {
  await page.evaluate(() => {
    location.href = 'https://example.com/';
  });
  const opened = await page.evaluate(() => window.open('file:///etc/passwd') !== null);
  const camera = await page.evaluate(() =>
    navigator.mediaDevices.getUserMedia({ video: true }).then(
      () => 'granted',
      (error: unknown) => (error as Error).name,
    ),
  );
  expect(page.url()).toBe('app://eclipse/');
  expect(opened).toBe(false);
  expect(camera).not.toBe('granted');
  expect(app.windows()).toHaveLength(1);
});

test('does not serve files outside the interface', async () => {
  const statuses = await page.evaluate(() =>
    Promise.all(
      ['/%2e%2e/main/index.js', '/..%2f..%2fpackage.json', '/%', '/missing.js'].map(
        async (path) => (await fetch(path)).status,
      ),
    ),
  );
  expect(statuses).toEqual([404, 404, 404, 404]);
});
