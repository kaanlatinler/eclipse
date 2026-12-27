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
      'getDesktopSettings',
      'changeDesktopSettings',
      'setUnread',
      'takeInvitation',
      'onInvitation',
      'onMutePressed',
      'getUpdateState',
      'checkForUpdates',
      'installUpdate',
      'onUpdateChanged',
      'listScreens',
      'chooseScreen',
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
  const permissions = await page.evaluate(() =>
    Promise.all([
      Notification.requestPermission(),
      new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          () => {
            resolve('granted');
          },
          () => {
            resolve('denied');
          },
        );
      }),
    ]),
  );
  expect(page.url()).toBe('app://eclipse/');
  expect(opened).toBe(false);
  expect(permissions).toEqual(['denied', 'denied']);
  expect(app.windows()).toHaveLength(1);
});

test('records a screen only right after the person chose it', async () => {
  const record = () =>
    page.evaluate(() =>
      navigator.mediaDevices.getDisplayMedia({ video: true }).then(
        (stream) => {
          for (const track of stream.getTracks()) track.stop();
          return 'recorded';
        },
        () => 'refused',
      ),
    );
  const choose = (id: string) => page.evaluate((chosen) => window.eclipse.chooseScreen(chosen), id);
  // The older way to record a screen, which names the source itself.
  const recordOldWay = (id: string) =>
    page.evaluate((chromeMediaSourceId) => {
      const mandatory = { chromeMediaSource: 'desktop', chromeMediaSourceId };
      return navigator.mediaDevices
        .getUserMedia({ video: { mandatory } as MediaTrackConstraints })
        .then(
          () => 'recorded',
          () => 'refused',
        );
    }, id);
  // Only a click lets a page ask at all.
  const click = () => page.mouse.click(5, 5);

  await click();
  expect(await record()).toBe('refused');
  expect(await choose('screen:0:0')).toBe(false);

  const [screen] = await page.evaluate(() => window.eclipse.listScreens());
  expect(screen).toMatchObject({ kind: 'SCREEN' });
  const id = screen?.id ?? '';
  expect(await recordOldWay(id)).toBe('refused');
  expect(await choose('window:1:0')).toBe(false);
  // A wrong choice uses the list up.
  expect(await choose(id)).toBe(false);
  await page.evaluate(() => window.eclipse.listScreens());
  expect(await choose(id)).toBe(true);
  await click();
  expect(await record()).toBe('recorded');
  await click();
  expect(await record()).toBe('refused');
  expect(await recordOldWay(id)).toBe('refused');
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
