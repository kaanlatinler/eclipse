import { expect, test } from '@playwright/test';
import { Backend } from './harness.js';
import { Player } from './player.js';

// Three people get to know each other. What one does has to appear for the others by itself.
test.describe.configure({ mode: 'serial' });

const backend = new Backend();
const ada = new Player();
const ben = new Player();
const cem = new Player();
const people = [ada, ben, cem];

const go = async (who: Player, page: 'Friends' | 'Notifications') => {
  await who.button(/^Home/).click();
  await who.button(new RegExp(`^${page}`)).click();
  await expect(who.heading(page)).toBeVisible();
};
const composer = (who: Player, name: string) =>
  who.page.getByRole('textbox', { name: `Message ${name}`, exact: true });
const row = (who: Player, text: string) =>
  who.list('Messages').locator('[data-message]').filter({ hasText: text });
const say = async (who: Player, to: string, text: string) => {
  await composer(who, to).fill(text);
  await composer(who, to).press('Enter');
  await expect(row(who, text)).toBeVisible();
};
const befriend = async (a: Player, b: Player) => {
  await go(a, 'Friends');
  await a.page.getByLabel('Add a friend by username').fill(b.username);
  await a.button('Send request').click();
  await expect(a.page.getByText(`Your request to @${b.username} is on its way.`)).toBeVisible();
  await go(b, 'Friends');
  await b.button(`Accept ${a.username}`).click();
  await expect(b.list('Your friends').getByText(a.username)).toBeVisible();
  await expect(a.list('Your friends').getByText(b.username)).toBeVisible();
};
const choose = async (who: Player, whom: Player) => {
  await who.page.getByLabel('Find people').fill(whom.username);
  await who.page.getByRole('checkbox', { name: whom.username }).check();
};

/** Catches what the operating system would show, and lets the test click it. */
const catchNotifications = (who: Player) =>
  who.app.evaluate(({ Notification }) => {
    const shown: Electron.Notification[] = [];
    Reflect.set(globalThis, 'shown', shown);
    Notification.isSupported = () => true;
    Notification.prototype.show = function (this: Electron.Notification) {
      shown.push(this);
    };
  });
const shownTo = (who: Player) =>
  who.app.evaluate(() =>
    (Reflect.get(globalThis, 'shown') as Electron.Notification[]).map(({ title, body }) => ({
      title,
      body,
    })),
  );
const lookAway = (who: Player) =>
  who.page.evaluate(() => {
    document.hasFocus = () => false;
    window.dispatchEvent(new Event('blur'));
  });
const lookBack = (who: Player) =>
  who.page.evaluate(() => {
    Reflect.deleteProperty(document, 'hasFocus');
    window.dispatchEvent(new Event('focus'));
  });
const setIdleSeconds = (who: Player, seconds: number) =>
  who.app.evaluate(({ powerMonitor }, value) => {
    powerMonitor.getSystemIdleTime = () => value;
  }, seconds);

test.beforeAll(async () => {
  test.setTimeout(90_000);
  await backend.start();
  for (const who of people) {
    await who.start();
    await setIdleSeconds(who, 0);
    await catchNotifications(who);
  }
});
test.afterAll(async () => {
  for (const { app } of people) await app.close();
  await backend.stop();
});

test('people become friends, and see when the other one is away', async () => {
  await go(ada, 'Friends');
  await ada.page.getByLabel('Add a friend by username').fill('nobody.has.this.name');
  await ada.button('Send request').click();
  await expect(ada.page.getByRole('alert')).toBeVisible();

  await lookAway(ben);
  await ada.page.getByLabel('Add a friend by username').fill(`@${ben.username}`);
  await ada.button('Send request').click();
  await expect(ben.button('Home, 1 new')).toBeVisible();
  expect(await shownTo(ben)).toEqual([{ title: `${ada.username} wants to be friends`, body: '' }]);
  await lookBack(ben);
  await go(ben, 'Notifications');
  await ben.list('Notifications').getByRole('button', { name: 'Accept' }).click();
  await expect(ada.list('Your friends').getByText('Online')).toBeVisible();

  await setIdleSeconds(ben, 600);
  await expect(ada.list('Your friends').getByText('Away')).toBeVisible({ timeout: 20_000 });
  await setIdleSeconds(ben, 0);
  await expect(ada.list('Your friends').getByText('Online')).toBeVisible({ timeout: 20_000 });
});

test('two people write to each other', async () => {
  await ada.button(`Message ${ben.username}`).click();
  await say(ada, ben.username, 'only for you');
  await ben.button(/^Home/).click();
  await expect(ben.button(`${ada.username}, 1 unread`)).toBeVisible();
  await ben.button(`${ada.username}, 1 unread`).click();
  await expect(row(ben, 'only for you')).toBeVisible();
  await expect(ben.button(ada.username).first()).toBeVisible();
  await say(ben, ada.username, 'thanks');
  await expect(row(ada, 'thanks')).toBeVisible();

  // Everything has room in the smallest window, too.
  await ada.app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(940, 600);
  });
  await ada.button('Search messages').click();
  await ada.page.getByRole('searchbox').fill('thanks');
  const results = ada.page.getByRole('complementary', { name: 'Search' });
  await expect(results.getByText('thanks', { exact: true })).toBeVisible();
  await ada.button('Search messages').click();
  await expect(results).toBeHidden();

  // Out of the list, and back with the next message.
  await ben.page.getByRole('button', { name: `Close ${ada.username}` }).click();
  await expect(ben.heading('Friends')).toBeVisible();
  await expect(ben.page.getByText('Conversations with your friends appear here.')).toBeVisible();
  await say(ada, ben.username, 'one more thing');
  await expect(ben.button(`${ada.username}, 1 unread`)).toBeVisible();
});

test('a notification shows the text only to those who want that', async () => {
  await lookAway(ben);
  const before = (await shownTo(ben)).length;
  await say(ada, ben.username, 'a secret plan');
  await expect
    .poll(async () => (await shownTo(ben)).slice(before))
    .toEqual([{ title: `${ada.username} wrote`, body: 'a secret plan' }]);

  await ben.button('Your account').click();
  await ben.page.getByLabel('Show what the message says').click();
  await expect(ben.page.getByLabel('Show what the message says')).not.toBeChecked();
  await say(ada, ben.username, 'another secret');
  await expect
    .poll(async () => (await shownTo(ben)).slice(before + 1))
    .toEqual([{ title: `${ada.username} wrote`, body: '' }]);

  // Do not disturb means nothing at all, and everybody sees it.
  await ben.select('How others see you').selectOption('DND');
  await ada.button('Friends').click();
  await expect(ada.list('Your friends').getByText('Do not disturb')).toBeVisible();
  await ada.button(`Message ${ben.username}`).click();
  await say(ada, ben.username, 'are you there');
  await ben.button(/^Home, 4 new/).waitFor();
  expect(await shownTo(ben)).toHaveLength(before + 2);
  await ben.select('How others see you').selectOption('ONLINE');
  await lookBack(ben);

  // A click leads to the message.
  await ben.app.evaluate(() => {
    (Reflect.get(globalThis, 'shown') as Electron.Notification[]).at(-1)?.emit('click');
  });
  await expect(row(ben, 'are you there')).toBeVisible();
});

test('a group is there for those who are in it', async () => {
  await befriend(ada, cem);
  await ada.button('New message').click();
  await choose(ada, ben);
  await choose(ada, cem);
  await ada.page.getByLabel('Name of the group').fill('Moon trip');
  await ada.button('Start group').click();
  await say(ada, 'Moon trip', 'who packs');
  for (const who of [ben, cem]) {
    await who.button(/^Home/).click();
    await who.button('Moon trip, 1 unread').click();
    await expect(row(who, 'who packs')).toBeVisible();
  }
  await say(cem, 'Moon trip', `me and @${ben.username}`);
  await expect(row(ben, 'me and')).toBeVisible();

  await ada.button('Group settings').click();
  await ada
    .dialog('Moon trip')
    .getByRole('button', { name: `Remove ${cem.username}` })
    .click();
  await expect(cem.heading('You’re not in this group')).toBeVisible();
  await ada.page.keyboard.press('Escape');

  await ben.button('Group settings').click();
  await ben.button('Leave group').click();
  await ben.dialog('Leave this group?').getByRole('button', { name: 'Leave group' }).click();
  await expect(ben.heading('Friends')).toBeVisible();
  await expect(ben.button('Moon trip')).toBeHidden();
});

test('an invitation reaches a friend, and a mention leads to the message', async () => {
  // Without a server, Home is the only place besides the first screen.
  await ada.button('Add a server').click();
  await ada.page.getByLabel('Name of a new server').fill('Umbra');
  await ada.button('Create server').click();
  const code = await ada.invite();
  await ada.button(`Send ${code}`).click();
  await choose(ada, ben);
  await ada.button('Send invitation').click();
  await expect(ada.dialog('Invite people to Umbra')).toBeHidden();

  await go(ben, 'Notifications');
  await expect(ben.list('Notifications').getByText('invited you to Umbra')).toBeVisible();
  await ben.button('Join').click();
  await expect(ben.heading('Umbra')).toBeVisible();
  await go(ben, 'Friends');

  await ada.button('general').click();
  await say(ada, 'general', `look here @${ben.username}`);
  await expect(ben.button('Notifications, 1 new')).toBeVisible();
  await go(ben, 'Notifications');
  await ben.list('Notifications').getByRole('button', { name: 'Show' }).click();
  await expect(row(ben, 'look here')).toBeVisible();

  // Then Ben wants to hear nothing from there.
  await ben.button('Channel notifications').click();
  await ben.select('Notify me about').selectOption('NONE');
  await expect(ben.select('Notify me about')).toHaveValue('NONE');
  await ben.page.keyboard.press('Escape');
  await go(ben, 'Friends');
  await say(ada, 'general', `and here @${ben.username}`);
  // Events arrive in order, so after this one the others are there too.
  await go(ada, 'Friends');
  await ada.button(`Message ${ben.username}`).click();
  await say(ada, ben.username, 'did you see it');
  await expect(ben.button(`${ada.username}, 1 unread`)).toBeVisible();
  await expect(ben.button('Umbra')).toBeVisible();
  await expect(ben.button('Notifications')).toBeVisible();
});

test('a block ends contact, and folds away what the other one wrote', async () => {
  await ben.button('Umbra').click();
  await ben.list('Messages').getByRole('button', { name: ada.username }).first().click();
  const profile = ben.dialog(ada.username);
  await profile.getByRole('button', { name: 'Block' }).click();
  await ben.dialog(`Block ${ada.username}?`).getByRole('button', { name: 'Block' }).click();
  await expect(profile.getByRole('button', { name: 'Unblock' })).toBeVisible();
  await ben.page.keyboard.press('Escape');
  await expect(row(ben, 'look here')).toBeHidden();
  await ben.button('Show it').first().click();
  await expect(row(ben, 'look here')).toBeVisible();

  await go(ada, 'Friends');
  await expect(ada.list('Your friends').getByText(ben.username)).toBeHidden();
  await ada.button(ben.username).click();
  await expect(
    ada.page.getByText(`You can’t write to ${ben.username} at the moment.`),
  ).toBeVisible();
  await expect(composer(ada, ben.username)).toBeHidden();

  await go(ben, 'Friends');
  await ben.button(`Unblock ${ada.username}`).click();
  await expect(ben.button(`Unblock ${ada.username}`)).toBeHidden();
  // Ada is told neither of the block nor of its end, but finds out by looking.
  await go(ada, 'Friends');
  await ada.button(ben.username).click();
  await expect(composer(ada, ben.username)).toBeVisible();
});

test('notifications disappear when the person signs out', async () => {
  const open = await cem.app.evaluate(({ Notification }) => {
    const closed: string[] = [];
    Reflect.set(globalThis, 'closedTexts', closed);
    Notification.prototype.close = function (this: Electron.Notification) {
      closed.push(this.body);
    };
    return (Reflect.get(globalThis, 'shown') as unknown[]).length;
  });
  await lookAway(cem);
  await go(ada, 'Friends');
  await ada.button(`Message ${cem.username}`).click();
  await say(ada, cem.username, 'not for others');
  await expect.poll(async () => (await shownTo(cem)).length).toBe(open + 1);
  await cem.button('Your account').click();
  await cem.button('Sign out').click();
  await expect(cem.heading('Sign in to Eclipse')).toBeVisible();
  const closed = await cem.app.evaluate(() => Reflect.get(globalThis, 'closedTexts') as string[]);
  expect(closed).toContain('not for others');
});
