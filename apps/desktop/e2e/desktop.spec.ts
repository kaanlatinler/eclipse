import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { globalShortcutSchema } from '../src/shared/desktop.js';
import { Backend, launch, newProfile } from './harness.js';
import { Player } from './player.js';

// What the system around the app sees: window, tray, links, shortcut.
test.describe.configure({ mode: 'serial' });

const run = promisify(execFile);
const backend = new Backend();
const ada = new Player();
const ben = new Player();

const window = (who: Player) =>
  who.app.evaluate(({ BrowserWindow }) => {
    const [first] = BrowserWindow.getAllWindows();
    return { visible: first?.isVisible(), bounds: first?.getNormalBounds() };
  });
/** Starts the program a second time, as the system does for a link. The first one answers. */
async function openLink(profile: string, link: string): Promise<void> {
  const electron = createRequire(import.meta.url)('electron') as unknown as string;
  await run(electron, [join(import.meta.dirname, '..'), `--user-data-dir=${profile}`, link]);
}

test.beforeAll(async () => {
  test.setTimeout(90_000);
  await backend.start();
  await ada.start();
  await ben.start();
});
test.afterAll(async () => {
  for (const { app } of [ada, ben]) await app.close();
  await backend.stop();
});

test('an invitation link shows the server, and joins only after a click', async () => {
  await ada.createServer('Observatory');
  await ada.go('Channels');
  const code = await ada.invite();
  const invitation = ben.dialog('You’re invited');

  for (const link of [
    `eclipse://invite/${code}/more`,
    `eclipse://join/${code}`,
    'eclipse://invite',
  ]) {
    await openLink(ben.profile, link);
  }
  await expect(invitation).toBeHidden();

  await openLink(ben.profile, `eclipse://invite/${code}`);
  await expect(invitation.getByText('Observatory')).toBeVisible();
  await invitation.getByRole('button', { name: 'Not now' }).click();
  await expect(ben.heading('Find your people')).toBeVisible();

  await openLink(ben.profile, `eclipse://invite/${code}`);
  await invitation.getByRole('button', { name: 'Join server' }).click();
  await expect(ben.heading('Observatory')).toBeVisible();
});

test('closing the window leaves the app running if the person wants that', async () => {
  await ben.button('Your account').click();
  const settings = ben.page.getByRole('region', { name: 'This computer' });
  // On Windows and macOS it is on from the start, and only a change is saved.
  await settings.getByLabel(/^Keep running/).uncheck();
  await settings.getByLabel(/^Keep running/).check();
  await expect.poll(async () => (await preferences()).keepRunning).toBe(true);
  await ben.app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close();
  });
  await expect.poll(async () => (await window(ben)).visible).toBe(false);
  // Still connected, so messages would arrive.
  await expect(ben.page.getByText('Reconnecting')).toBeHidden();
  await openLink(ben.profile, '--new-window');
  await expect.poll(async () => (await window(ben)).visible).toBe(true);
});

/** Empty until something is saved. Linux does that by itself when it places the window. */
const preferences = async () => {
  const saved = await readFile(join(ben.profile, 'preferences.json'), 'utf8').catch(() => '{}');
  return JSON.parse(saved) as Record<string, unknown>;
};

test('no key that somebody types with can become a global shortcut', () => {
  const isAllowed = (keys: string) => globalShortcutSchema.safeParse(keys).success;
  for (const keys of ['F8', 'Shift+F24', 'Control+Alt+M', 'Control+Shift+1', 'Super+K']) {
    expect(isAllowed(keys), keys).toBe(true);
  }
  for (const keys of [
    'M',
    '1',
    'Shift+E',
    'Shift+Shift+E',
    'Space',
    'Enter',
    'F25',
    'Control',
    '',
    'Control+Space',
    'control+m',
  ]) {
    expect(isAllowed(keys), keys).toBe(false);
  }
});

/** Control, Alt and M, for whatever program is in front. */
const pressAnywhere = () => {
  const [program, ...options] = {
    win32: [
      'powershell',
      '-Command',
      "Add-Type -AssemblyName System.Windows.Forms; [Windows.Forms.SendKeys]::SendWait('^%m')",
    ],
    darwin: [
      'osascript',
      '-e',
      'tell application "System Events" to key code 46 using {control down, option down}',
    ],
  }[process.platform as string] ?? ['xdotool', 'key', 'ctrl+alt+m'];
  return run(program ?? '', options);
};

test('a shortcut mutes from any program', async () => {
  const settings = ben.page.getByRole('region', { name: 'This computer' });
  await settings.getByRole('button', { name: 'Keys to mute: none' }).click();
  // A letter alone is not enough.
  await ben.page.keyboard.press('m');
  // While keys are chosen, they do nothing else.
  await ben.page.keyboard.press('Control+KeyK');
  await expect(settings.getByRole('button', { name: 'Keys to mute: Control + K' })).toBeVisible();
  await expect(ben.dialog('Go to')).toHaveCount(0);
  await settings.getByRole('button', { name: 'Keys to mute: Control + K' }).click();
  await ben.page.keyboard.press('Control+Alt+KeyM');
  await expect(
    settings.getByRole('button', { name: 'Keys to mute: Control + Alt + M' }),
  ).toBeVisible();

  await ben.button('Observatory').click();
  await ben
    .list('Channels')
    .getByRole('button', { name: /, voice$/ })
    .click();
  const bar = ben.page.getByRole('region', { name: 'Voice', exact: true });
  await expect(bar.getByRole('status')).toHaveText('Connected', { timeout: 20_000 });
  await ben.app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.minimize();
  });
  // Pressed for the whole screen, not for the page.
  await pressAnywhere();
  await expect(bar.getByRole('button', { name: 'Unmute' })).toBeAttached();
  await pressAnywhere();
  await expect(bar.getByRole('button', { name: 'Mute', exact: true })).toBeAttached();
  await bar.getByRole('button', { name: 'Leave' }).evaluate((button: HTMLElement) => {
    button.click();
  });
});

test('the interface comes back after its process ended', async () => {
  const crashed = ben.page.waitForEvent('crash');
  // Killed instead of crashed: some systems first write a crash to the disk, which takes minutes.
  await ben.app.evaluate(({ BrowserWindow }) => {
    const pid = BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId();
    if (pid) process.kill(pid, 'SIGKILL');
  });
  await crashed;
  await expect
    .poll(() =>
      ben.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]?.webContents.executeJavaScript(
          'document.querySelector("h1")?.textContent',
        ),
      ),
    )
    .toBe('Observatory');
});

test('the window opens where it was, unless that place is gone', async () => {
  const profile = await newProfile();
  const file = join(profile, 'preferences.json');
  const placed = { x: 40, y: 30, width: 1000, height: 650 };
  const open = async (stored: string) => {
    await writeFile(file, stored);
    const { app, page } = await launch(profile);
    await page.waitForLoadState();
    const bounds = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.getNormalBounds(),
    );
    await app.close();
    return bounds;
  };
  expect(await open(JSON.stringify({ bounds: placed }))).toMatchObject({
    width: 1000,
    height: 650,
  });
  const saved = JSON.parse(await readFile(file, 'utf8')) as { bounds: typeof placed };
  expect(saved.bounds).toMatchObject({ width: 1000, height: 650 });
  const gone = { ...placed, x: 9_000 };
  expect((await open(JSON.stringify({ bounds: gone })))?.x).toBeLessThan(2_000);
  // A broken file costs the preferences, not the app.
  expect(await open('{"bounds":')).toBeDefined();
});
