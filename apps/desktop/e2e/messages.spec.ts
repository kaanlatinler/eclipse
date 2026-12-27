import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { API_URL, Backend } from './harness.js';
import { Player } from './player.js';

// Two people talk. Nobody reloads anything: what one does has to appear for the other.
test.describe.configure({ mode: 'serial' });

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const backend = new Backend();
const ada = new Player();
const ben = new Player();

const composer = (who: Player, channel = 'general') =>
  who.page.getByRole('textbox', { name: `Message ${channel}`, exact: true });
const messages = (who: Player) => who.list('Messages');
const row = (who: Player, text: string) =>
  messages(who).locator('[data-message]').filter({ hasText: text });
const say = async (who: Player, text: string, channel?: string) => {
  await composer(who, channel).fill(text);
  await composer(who, channel).press('Enter');
  await expect(row(who, text)).toBeVisible();
};
const act = async (who: Player, text: string, action: string) => {
  await row(who, text).hover();
  await row(who, text).getByRole('button', { name: action, exact: true }).click();
};

/** Many messages in a few seconds: both write as fast as the server lets them. */
async function writeLines(count: number): Promise<void> {
  const { channelId } = await ada.page.evaluate(async (origin) => {
    const token = await window.eclipse.getAccessToken();
    const headers = { Authorization: `Bearer ${token.ok ? (token.data ?? '') : ''}` };
    const get = async (path: string) =>
      (await (await fetch(`${origin}/v1${path}`, { headers })).json()) as {
        servers: { id: string }[];
        channels: { id: string; name: string }[];
      };
    const [server] = (await get('/servers')).servers;
    const { channels } = await get(`/servers/${server?.id ?? ''}`);
    return { channelId: channels.find(({ name }) => name === 'general')?.id ?? '' };
  }, API_URL);
  let next = 0;
  const write = async (who: Player) => {
    while (next < count) {
      const content = `line ${next++} of many`;
      await expect
        .poll(
          () =>
            who.page.evaluate(
              async ({ url, body }) => {
                const token = await window.eclipse.getAccessToken();
                const response = await fetch(url, {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${token.ok ? (token.data ?? '') : ''}`,
                  },
                  body: JSON.stringify(body),
                });
                return response.status;
              },
              {
                url: `${API_URL}/v1/places/${channelId}/messages`,
                body: { clientNonce: crypto.randomUUID(), content },
              },
            ),
          { intervals: [500], timeout: 20_000 },
        )
        .toBe(201);
    }
  };
  await Promise.all([write(ada), write(ben)]);
}

test.beforeAll(async () => {
  test.setTimeout(60_000);
  await backend.start();
  await ada.start();
  await ben.start();
});
test.afterAll(async () => {
  await ada.app.close();
  await ben.app.close();
  await backend.stop();
});

test('somebody who joins sees what is said from then on, at once', async () => {
  await ada.createServer('Umbra');
  await expect(composer(ada)).toBeVisible();
  await expect(ada.page.getByText('This is where general begins.')).toBeVisible();
  await say(ada, 'before Ben');

  await ben.accept(await ada.invite());
  await expect(row(ben, 'before Ben')).toBeVisible();

  await ada.button('general').click();
  await say(ada, 'hello Ben');
  await expect(row(ben, 'hello Ben')).toBeVisible();
  await say(ben, 'hi Ada');
  await expect(row(ada, 'hi Ada')).toBeVisible();
});

test('shows who is typing', async () => {
  await composer(ben).pressSequentially('hm');
  await expect(ada.page.getByText(`${ben.username} is typing`)).toBeVisible();
  await composer(ben).fill('');
});

test('shows text as text, with links, mentions and code', async () => {
  const text = '<img src=x onerror=alert(1)> **bold** `code` https://example.com/a.';
  await composer(ada).fill(text);
  await composer(ada).press('Enter');
  const shown = row(ben, '<img src=x onerror=alert(1)>');
  await expect(shown.locator('strong')).toHaveText('bold');
  await expect(shown.locator('code')).toHaveText('code');
  await expect(shown.getByRole('link')).toHaveAttribute('href', 'https://example.com/a');
  await expect(shown.locator('img')).toHaveCount(0);

  await composer(ada).pressSequentially(`look @${ben.username.slice(0, 5)}`);
  await expect(ada.page.getByRole('option')).toHaveCount(1);
  await composer(ada).press('Enter');
  await expect(composer(ada)).toHaveValue(`look @${ben.username} `);
  await composer(ada).press('Enter');
  await expect(row(ben, `look @${ben.username}`)).toBeVisible();
});

test('answers, reactions, edits, pins and deletion reach the other person', async () => {
  await act(ben, 'hello Ben', 'Reply');
  await say(ben, 'an answer');
  await expect(row(ada, 'an answer')).toContainText('hello Ben');

  await act(ada, 'an answer', 'React');
  await ada.page.getByRole('button', { name: 'Celebration' }).click();
  const reaction = (who: Player, count: number) =>
    row(who, 'an answer').getByRole('button', { name: `🎉 ${count}` });
  await reaction(ben, 1).click();
  await expect(reaction(ada, 2)).toHaveAttribute('aria-pressed', 'true');
  await reaction(ada, 2).click();
  await expect(reaction(ben, 1)).toHaveAttribute('aria-pressed', 'true');

  await composer(ben).press('ArrowUp');
  await ben.page.getByLabel('Edit message').fill('a better answer');
  await ben.page.getByLabel('Edit message').press('Enter');
  await expect(row(ada, 'a better answer')).toContainText('edited');

  await act(ada, 'a better answer', 'Pin');
  await ben.button('Pinned messages').click();
  await expect(ben.page.getByLabel('Pinned messages').getByText('a better answer')).toBeVisible();
  await row(ben, 'a better answer').hover();
  await expect(row(ben, 'a better answer').getByRole('button', { name: 'Unpin' })).toHaveCount(0);
  await expect(row(ben, 'hi Ada').getByRole('button', { name: 'Delete' })).toHaveCount(1);
  await expect(row(ben, 'hello Ben').first().getByRole('button', { name: 'Delete' })).toHaveCount(
    0,
  );

  await act(ada, 'a better answer', 'Delete');
  await ada.dialog('Delete this message?').getByRole('button', { name: 'Delete' }).click();
  await expect(row(ben, 'a better answer')).toHaveCount(0);
  await expect(ben.page.getByText('Nothing is pinned in general yet.')).toBeVisible();
  await ben.button('Close').click();
});

test('sends pictures and files, and refuses disguised ones', async () => {
  const files = (who: Player) => who.page.locator('input[type=file]');
  await files(ada).setInputFiles([
    { name: 'sun.png', mimeType: 'image/png', buffer: PNG },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('noon') },
  ]);
  await expect(ada.list('Files to send').getByText('4 bytes')).toBeVisible();
  await expect(ada.list('Files to send').getByText('Uploading')).toHaveCount(0);
  await say(ada, 'two files');
  const received = row(ben, 'two files');
  const picture = received.getByRole('img', { name: 'sun.png' });
  await expect(picture).toBeVisible();
  await expect
    .poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(1);

  const target = join(await mkdtemp(join(tmpdir(), 'eclipse-saved-')), 'notes.txt');
  await ben.app.evaluate(({ session }, path) => {
    session.defaultSession.once('will-download', (_, item) => {
      item.setSavePath(path);
    });
  }, target);
  await received.getByRole('button', { name: 'Save notes.txt' }).click();
  await expect.poll(() => readFile(target, 'utf8').catch(() => null)).toBe('noon');
  const elsewhere = ben.page.evaluate(() => window.eclipse.saveFile('https://evil.example/x'));
  await expect(elsewhere).rejects.toThrow('Invalid arguments');

  await files(ada).setInputFiles([
    { name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('MZ not a picture') },
    { name: 'run.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') },
  ]);
  const waiting = ada.list('Files to send');
  await expect(waiting.getByText('does not match its name')).toBeVisible();
  await expect(waiting.getByText('can’t be sent')).toBeVisible();
  await expect(ada.button('Send')).toBeDisabled();
  await ada.button('Remove fake.png').click();
  await ada.button('Remove run.exe').click();
});

test('marks other channels as unread, and draws a line where reading stopped', async () => {
  await ada.button('Channels').click();
  await ada.button('New channel').click();
  await ada.page.getByLabel('Name', { exact: true }).fill('plans');
  await ada.button('Create channel').click();
  await expect(ada.dialog('New channel')).toBeHidden();
  await ada.list('Channels').getByRole('button', { name: 'plans' }).click();
  await say(ada, 'first plan', 'plans');
  await say(ada, `@${ben.username} second plan`, 'plans');

  const entry = ben.list('Channels').getByRole('button', { name: 'plans, unread' });
  await expect(entry).toContainText('1 mentions');
  await expect(ben.button('Umbra, unread')).toBeVisible();
  await entry.click();
  await expect(messages(ben).getByText('New', { exact: true })).toBeVisible();
  await expect(ben.button('plans')).toBeVisible();
  await expect(ben.button('Umbra')).toBeVisible();
  await ben.page.waitForTimeout(1_000);
  await ben.page.reload();
  await expect(composer(ben)).toBeVisible();
  await expect(ben.button('plans')).toBeVisible();
});

test('finds a message and goes to it, in another channel', async () => {
  await ben.button('Search messages').click();
  await ben.page.getByLabel('Messages in Umbra').fill('first plan');
  const found = ben.page.getByLabel('Search', { exact: true });
  await expect(found.getByRole('listitem')).toHaveCount(1);
  await found.getByRole('button', { name: 'Show' }).click();
  await expect(composer(ben, 'plans')).toBeVisible();
  await expect(row(ben, 'first plan')).toBeInViewport();
  await ben.list('Channels').getByRole('button', { name: 'general' }).click();
});

test('loads history as somebody scrolls, and stays where they are', async () => {
  test.setTimeout(90_000);
  await ada.list('Channels').getByRole('button', { name: 'general' }).click();
  await writeLines(70);
  await expect(row(ben, 'line 69 of many')).toBeInViewport();
  await ben.page.reload();
  await expect(row(ben, 'line 69 of many')).toBeInViewport();
  await expect(row(ben, 'hello Ben')).toHaveCount(0);
  await row(ben, 'line 21 of many').scrollIntoViewIfNeeded();
  await expect(messages(ben).locator('[data-message]').nth(70)).toBeAttached();
  await expect(row(ben, 'line 21 of many')).toBeInViewport();
});

test('catches up after the connection was gone, and sends again', async () => {
  await ben.page.getByRole('region', { name: 'Message history' }).press('End');
  await backend.disconnect();
  await expect(ben.page.getByText('Reconnecting.')).toBeVisible();
  await composer(ada).fill('written offline');
  await composer(ada).press('Enter');
  await expect(ada.page.getByText('Not sent.')).toBeVisible();
  await backend.connect();
  await expect(ben.page.getByText('Reconnecting.')).toBeHidden({ timeout: 20_000 });
  await expect(ada.page.getByText('Reconnecting.')).toBeHidden({ timeout: 20_000 });
  await ada.button('Send again').click();
  await expect(row(ada, 'written offline')).toBeVisible();
  await expect(ada.page.getByText('Not sent.')).toHaveCount(0);
  await expect(row(ben, 'written offline')).toHaveCount(1);
});

test('a channel somebody may no longer see is gone at once', async () => {
  await ben.list('Channels').getByRole('button', { name: 'plans' }).click();
  await expect(composer(ben, 'plans')).toBeVisible();
  await ada.button('Channels').click();
  await ada.button('Permissions of plans').click();
  await ada.select('Role').selectOption('Member');
  await ada.select('See channels').selectOption('DENY');
  await ada.button('Save permissions').click();
  await expect(ben.list('Channels').getByText('plans')).toHaveCount(0);
  await expect(composer(ben)).toBeVisible();
  await ben.button('Search messages').click();
  await ben.page.getByLabel('Messages in Umbra').fill('plan');
  await expect(ben.page.getByText('No message has these words.')).toBeVisible();
});

test('loses nothing that is said while the history or the marks are loading', async () => {
  /** Lets the server answer, and holds the answer back until something else has happened. */
  const hold = async (url: string) => {
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    let answered = false;
    await ben.page.route(url, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const response = await route.fetch();
      const late = answered;
      answered = true;
      if (!late) await held;
      return route.fulfill({ response });
    });
    return { release, answered: () => expect.poll(() => answered).toBe(true) };
  };
  await ada.list('Channels').getByRole('button', { name: 'general' }).click();

  // The app begins with this channel.
  const history = await hold('**/places/*/messages?*');
  await ben.page.reload();
  await history.answered();
  // Connected, so what Ada says arrives before the answer does.
  await ben.page.waitForTimeout(1_000);
  await say(ada, 'said before the history');
  await ben.page.waitForTimeout(500);
  history.release();
  await expect(row(ben, 'said before the history')).toBeVisible();

  const marks = await hold('**/v1/unread');
  await ben.page.reload();
  await marks.answered();
  await ben.button(/^Home/).click();
  await ben.button(/^Friends/).click();
  await ben.page.waitForTimeout(1_000);
  await say(ada, 'said before the marks');
  await ben.page.waitForTimeout(500);
  marks.release();
  await expect(ben.button('Umbra, unread')).toBeVisible();
  await ben.page.unrouteAll({ behavior: 'wait' });
});

test('never sends what one person wrote as the next one who signs in', async () => {
  const waiting: (() => void)[] = [];
  let attempts = 0;
  await ada.page.route('**/places/*/messages', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    attempts++;
    await new Promise<void>((done) => waiting.push(done));
    return route.abort();
  });
  await ada.list('Channels').getByRole('button', { name: 'general' }).click();
  for (const text of ['one of Ada', 'two of Ada']) {
    await composer(ada).fill(text);
    await composer(ada).press('Enter');
  }
  await expect.poll(() => attempts).toBe(1);
  await ada.button('Your account').click();
  await ada.button('Sign out').click();
  await expect(ada.heading('Sign in to Eclipse')).toBeVisible();
  await ben.signIn(ada.page);
  await expect(composer(ada)).toBeVisible();
  for (const go of waiting) go();
  await ada.page.waitForTimeout(500);
  expect(attempts).toBe(1);
  await expect(ada.page.getByText('of Ada', { exact: false })).toHaveCount(0);
});
