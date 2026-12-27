import { expect, test } from '@playwright/test';
import { Backend } from './harness.js';
import { Player } from './player.js';

test.describe.configure({ mode: 'serial' });

const backend = new Backend();
const kaan = new Player();
const mira = new Player();
let code: string;

test.beforeAll(async () => {
  test.setTimeout(60_000);
  await backend.start();
  await kaan.start();
  await kaan.createServer('Umbra');
  code = await kaan.invite();
});
test.afterAll(async () => {
  await kaan.app.close();
  await mira.app.close();
  await backend.stop();
});

const press = (keys: string) => kaan.page.keyboard.press(keys);
const place = (name: string) => kaan.page.getByRole('region', { name, exact: true });
const switcher = () => kaan.dialog('Go to');
const results = () => switcher().getByRole('option');

test('a new person says who they are, and only once', async () => {
  await mira.register();
  await expect(mira.heading('How others see you')).toBeVisible();
  await mira.page.getByLabel('Display name').fill('Mira Moon');
  await mira.button('Continue').click();
  await expect(mira.heading('Who can reach you')).toBeVisible();
  const asking = mira.select('Who can ask to be your friend');
  await asking.selectOption('Friends and people in your servers');
  await mira.button('Start using Eclipse').click();
  await expect(mira.heading('Find your people')).toBeVisible();

  await mira.page.reload();
  await expect(mira.heading('Find your people')).toBeVisible();
  await mira.button('Your account').click();
  await expect(mira.heading('Mira Moon')).toBeVisible();
  await expect(asking).toHaveValue('SHARED_SERVERS');
  await mira.button('Add a server').click();
  await mira.accept(code);
  await expect(mira.heading('Umbra')).toBeVisible();
});

test('the keyboard finds servers, channels and people', async () => {
  await kaan.button('Home').click();
  await press('ControlOrMeta+K');
  await expect(switcher()).toBeVisible();
  await kaan.page.keyboard.type('gener');
  await expect(results()).toHaveText([/general\s*Umbra/]);
  await press('Enter');
  await expect(switcher()).toHaveCount(0);
  await expect(place('general')).toBeVisible();

  // Somebody who is only in the same server.
  await press('ControlOrMeta+K');
  await kaan.page.keyboard.type('mira');
  await expect(results()).toHaveText([/Mira Moon/]);
  await press('Enter');
  await expect(kaan.dialog('Mira Moon')).toBeVisible();
  await press('Escape');

  await press('ControlOrMeta+K');
  await kaan.page.keyboard.type('no such thing');
  await expect(switcher().getByText('Nothing you can go to has this name.')).toBeVisible();
  await press('Escape');
  await expect(switcher()).toHaveCount(0);

  await kaan.button('Go to').click();
  await expect(results().first()).toBeVisible();
  await press('ArrowUp');
  await expect(results().last()).toHaveAttribute('aria-selected', 'true');
  await press('Escape');
});

test('the keyboard moves between places, and lists its keys', async () => {
  await kaan.go('Channels');
  await kaan.button('New channel').click();
  await kaan.page.getByLabel('Name', { exact: true }).fill('plans');
  await kaan.button('Create channel').click();
  await expect(kaan.list('Channels').getByText('plans')).toBeVisible();
  await kaan.button('general').click();
  await press('Alt+ArrowDown');
  await expect(place('plans')).toBeVisible();
  await press('Alt+ArrowDown');
  await expect(place('general')).toBeVisible();
  await press('Alt+ArrowUp');
  await expect(place('plans')).toBeVisible();

  await press('ControlOrMeta+F');
  await expect(kaan.page.getByLabel('Messages in Umbra')).toBeFocused();
  await press('Escape');

  await press('ControlOrMeta+/');
  const list = kaan.dialog('Keyboard shortcuts');
  await expect(list.getByText('Go to a server, channel or person')).toBeVisible();
  // Nothing moves behind a dialog.
  await press('Alt+ArrowDown');
  await press('Escape');
  await expect(list).toHaveCount(0);
  await expect(place('plans')).toBeVisible();
  await press('ControlOrMeta+,');
  await expect(kaan.heading(kaan.username)).toBeVisible();
});

test('a control says what it does, to the keyboard as well', async () => {
  await kaan.button('Umbra').click();
  await kaan.button('Pinned messages').focus();
  await expect(kaan.page.getByRole('tooltip')).toHaveText('Pinned messages');
});

test('members are next to the messages, with who is there', async () => {
  await kaan.button('Members of the server').click();
  const panel = kaan.page.getByRole('complementary', { name: 'Members' });
  await expect(panel.getByRole('button', { name: 'Mira Moon, Online' })).toBeVisible();
  // It stays from one channel to the next.
  await kaan.button('plans').click();
  await expect(panel.getByRole('button', { name: 'Mira Moon, Online' })).toBeVisible();
  await panel.getByRole('button', { name: 'Mira Moon, Online' }).click();
  await expect(kaan.dialog('Mira Moon')).toBeVisible();
  await press('Escape');
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toHaveCount(0);
});

test('compact view shows more, and is remembered', async () => {
  await kaan.button('Umbra').click();
  const row = kaan.list('Channels').getByRole('button', { name: 'general' });
  const height = async () => (await row.boundingBox())?.height ?? 0;
  const before = await height();
  await kaan.button('Your account').click();
  await kaan.select('Space between things').selectOption('COMPACT');
  await kaan.button('Umbra').click();
  await expect.poll(height).toBeLessThan(before);
  await kaan.page.reload();
  await expect(row).toBeVisible();
  await expect.poll(height).toBeLessThan(before);
});

test('a page that cannot be drawn leaves the rest working', async () => {
  await kaan.button('general').click();
  await kaan.page.getByLabel('Message general').fill('hello');
  await press('Enter');
  await expect(kaan.page.getByText('hello')).toBeVisible();
  await kaan.go('Members');
  await kaan.page.evaluate(() => {
    const { prototype } = Intl.DateTimeFormat;
    const format = Object.getOwnPropertyDescriptor(prototype, 'format') ?? {};
    Object.defineProperty(prototype, 'format', {
      configurable: true,
      get: () => {
        throw new Error('Broken on purpose');
      },
    });
    window.addEventListener('repair', () => {
      Object.defineProperty(prototype, 'format', format);
    });
  });
  const failure = kaan.heading('This page didn’t work');
  await kaan.button('general').click();
  await expect(failure).toBeVisible();
  await kaan.button('Show it again').click();
  await expect(failure).toBeVisible();
  // Somewhere else, all is well.
  await kaan.button('Your account').click();
  await expect(kaan.heading(kaan.username)).toBeVisible();

  await kaan.button('Umbra').click();
  await expect(failure).toBeVisible();
  await kaan.page.evaluate(() => window.dispatchEvent(new Event('repair')));
  await kaan.button('Show it again').click();
  await expect(kaan.page.getByText('hello')).toBeVisible();
});

test('if nothing can be drawn, loading again helps', async () => {
  await kaan.page.evaluate(() => {
    // The search for places does this with its empty field, outside of any page.
    const trim: () => string = Reflect.get(String.prototype, 'trim');
    String.prototype.trim = function (this: string) {
      if (this.length === 0) throw new Error('Broken on purpose');
      return trim.call(this);
    };
  });
  await press('ControlOrMeta+K');
  await expect(kaan.heading('Eclipse ran into a problem')).toBeVisible();
  await kaan.button('Load again').click();
  await expect(kaan.heading('Umbra')).toBeVisible();
});
