import { expect, type Locator, test } from '@playwright/test';
import { Backend } from './harness.js';
import { Player } from './player.js';

// Three people, each in an app of their own, with a real LiveKit between them. Chromium gives each
// of them a camera with a moving picture and a microphone that beeps once a second.
test.describe.configure({ mode: 'serial' });

const backend = new Backend();
const ada = new Player();
const ben = new Player();
const cem = new Player();
const people = [ada, ben, cem];

const bar = (who: Player) => who.page.getByRole('region', { name: 'Voice', exact: true });
const inBar = (who: Player, name: string) => bar(who).getByRole('button', { name, exact: true });
/** The tile of somebody, or of their screen. The label goes on with what they are doing. */
const tile = (who: Player, name: string) =>
  who.page
    .getByRole('button', { name: new RegExp(`^${name}(,|$)`) })
    .and(who.page.locator('[aria-pressed]'));
const connected = (who: Player) =>
  expect(bar(who).getByRole('status')).toHaveText('Connected', { timeout: 20_000 });
/** Pictures really arrive, one after another. */
const plays = (picture: Locator) =>
  expect
    .poll(
      () =>
        picture.locator('video').evaluate(async (element: HTMLVideoElement) => {
          const before = element.currentTime;
          await new Promise((resolve) => setTimeout(resolve, 400));
          return element.videoWidth > 0 && element.currentTime > before;
        }),
      { timeout: 20_000 },
    )
    .toBe(true);
const hears = (who: Player, whom: Player) =>
  expect(tile(who, whom.username)).toHaveAccessibleName(/speaking/, { timeout: 15_000 });
const isSilent = async (who: Player, whom: Player) => {
  await expect(tile(who, whom.username)).not.toHaveAccessibleName(/speaking/);
  // The microphone beeps every second, so this would notice.
  await who.page.waitForTimeout(2_500);
  await expect(tile(who, whom.username)).not.toHaveAccessibleName(/speaking/);
};
const home = async (who: Player, page: 'Friends' | 'Notifications') => {
  await who.button(/^Home/).click();
  await who.button(new RegExp(`^${page}`)).click();
  await expect(who.heading(page)).toBeVisible();
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await backend.start();
  for (const who of people) await who.start();
  await ada.createServer('Observatory');
  await ada.go('Channels');
  const code = await ada.invite();
  for (const who of [ben, cem]) {
    await who.accept(code);
    await expect(who.heading('Observatory')).toBeVisible();
  }
});
test.afterAll(async () => {
  for (const { app } of people) await app.close();
  await backend.stop();
});

test('people hear each other in a voice channel', async () => {
  for (const who of people) {
    await who
      .list('Channels')
      .getByRole('button', { name: /, voice$/ })
      .click();
    await connected(who);
  }
  for (const who of people) {
    for (const whom of people)
      if (who !== whom) await expect(tile(who, whom.username)).toBeVisible();
  }
  await hears(ada, ben);
  await hears(ben, cem);
  await hears(cem, ada);
});

test('muting stops the sound, and everybody sees it', async () => {
  await inBar(ben, 'Mute').click();
  await expect(tile(ada, ben.username)).toHaveAccessibleName(/muted/);
  await isSilent(ada, ben);
  await hears(ada, cem);
  await inBar(ben, 'Unmute').click();
  await hears(ada, ben);

  await inBar(ben, 'Stop hearing others').click();
  await expect(tile(ada, ben.username)).toHaveAccessibleName(/not listening/);
  await isSilent(cem, ben);
  await inBar(ben, 'Hear others again').click();
  await hears(cem, ben);
});

test('whoever gets the right to talk while listening starts muted', async () => {
  const setSpeaking = async (effect: string) => {
    await ada.go('Channels');
    await ada.button('Permissions of Lounge').click();
    await ada.select('Role').selectOption('Member');
    await ada.select('Speak').selectOption(effect);
    await ada.button('Save permissions').click();
    await expect(ada.dialog('Who can use Lounge')).toBeHidden();
    await bar(ada).getByTitle('Go to Lounge').click();
  };
  await setSpeaking('DENY');
  await expect(bar(ben).getByText('You can only listen here.')).toBeVisible();
  await isSilent(ada, ben);
  await setSpeaking('');
  await expect(bar(ben).getByRole('alert')).toHaveText(
    'You can talk here now. Unmute when you’re ready.',
  );
  await isSilent(ada, ben);
  await inBar(ben, 'Unmute').click();
  await inBar(cem, 'Unmute').click();
  await hears(ada, ben);
  await hears(ada, cem);
});

test('three cameras and a shared screen reach everybody', async () => {
  test.setTimeout(120_000);
  for (const who of people) await inBar(who, 'Turn camera on').click();
  for (const who of people) {
    for (const whom of people) await plays(tile(who, whom.username));
  }

  await inBar(ada, 'Share a screen or window').click();
  await ada.dialog('Share a screen or window').getByRole('button').first().click();
  await expect(inBar(ada, 'Stop sharing')).toBeVisible();
  for (const who of [ben, cem]) {
    const main = who.list('Main picture');
    await expect(main.getByRole('button')).toHaveAccessibleName(`${ada.username}’s screen`);
    await plays(main);
  }
  await inBar(ada, 'Stop sharing').click();
  await expect(ben.list('Main picture')).toBeHidden();

  await tile(ben, cem.username).click();
  await expect(ben.list('Main picture').getByRole('button')).toHaveAccessibleName(
    new RegExp(`^${cem.username}`),
  );
  await tile(ben, cem.username).click();
  await inBar(cem, 'Turn camera off').click();
  await expect(tile(ben, cem.username).locator('video')).toBeHidden();
});

test('somebody who loses the server gets back in by themselves', async () => {
  await inBar(ben, 'Leave').click();
  await expect(bar(ben)).toBeHidden();
  await expect(tile(ada, ben.username)).toBeHidden();
  await backend.disconnect();
  // The media does not depend on the API.
  await hears(ada, cem);
  await ben.button('Join').click();
  await expect(bar(ben).getByRole('status')).toHaveText('Reconnecting');
  await backend.connect();
  await connected(ben);
  await hears(ada, ben);
});

test('a moderator takes somebody out', async () => {
  const lounge = ada.list('Channels');
  await lounge.getByRole('button', { name: ben.username, exact: true }).hover();
  await lounge.getByRole('button', { name: `Disconnect ${ben.username}` }).click();
  await expect(bar(ben).getByRole('alert')).toHaveText('You’re no longer in Lounge.');
  await expect(tile(cem, ben.username)).toBeHidden();
  await expect(ben.page.getByText(`${ada.username} and ${cem.username} are here.`)).toBeVisible();
  await inBar(ben, 'Dismiss').click();
  for (const who of [ada, cem]) await inBar(who, 'Leave').click();
  await expect(ben.page.getByText('Nobody is in Lounge right now.')).toBeVisible();
});

const ring = (who: Player, caller: Player) =>
  who.page.getByRole('alertdialog', { name: `${caller.username} is calling`, exact: true });

test('a call rings, is answered with camera, and ends for both', async () => {
  for (const friend of [ben, cem]) {
    await home(ada, 'Friends');
    await ada.page.getByLabel('Add a friend by username').fill(friend.username);
    await ada.button('Send request').click();
    await home(friend, 'Friends');
    await friend.button(`Accept ${ada.username}`).click();
  }
  await ada.button(`Message ${ben.username}`).click();
  await ada.button('Start a video call').click();
  await connected(ada);
  await ring(ben, ada).getByRole('button', { name: 'With camera' }).click();
  await connected(ben);
  await expect(ring(ben, ada)).toBeHidden();
  await plays(tile(ada, ben.username));
  await plays(tile(ben, ada.username));
  await hears(ben, ada);
  await inBar(ben, 'Leave').click();
  await expect(bar(ada).getByRole('alert')).toHaveText('The call has ended.');
});

test('a call can be declined or missed', async () => {
  await ada.button('Start a call').click();
  await ring(ben, ada).getByRole('button', { name: 'Decline' }).click();
  await expect(bar(ada).getByRole('alert')).toHaveText('The call has ended.');

  await ada.button('Start a call').click();
  await expect(ring(ben, ada)).toBeVisible();
  await inBar(ada, 'Leave').click();
  await expect(ring(ben, ada)).toBeHidden();
  await home(ben, 'Notifications');
  await expect(
    ben.list('Notifications').getByRole('listitem').filter({ hasText: 'called you' }),
  ).toHaveCount(1);
});

test('three people see and hear each other in a group call', async () => {
  test.setTimeout(120_000);
  await ada.button('New message').click();
  for (const { username } of [ben, cem]) {
    await ada.page.getByLabel('Find people').fill(username);
    await ada.page.getByRole('checkbox', { name: username }).check();
  }
  await ada.button('Start group').click();
  await ada.button('Start a video call').click();
  for (const who of [ben, cem]) {
    await ring(who, ada).getByRole('button', { name: 'With camera' }).click();
    await connected(who);
  }
  for (const who of people) {
    for (const whom of people) await plays(tile(who, whom.username));
  }
  await hears(ben, cem);
  // It goes on without the one who started it, who can come back.
  await inBar(ada, 'Leave').click();
  await expect(tile(ben, ada.username)).toBeHidden();
  await hears(ben, cem);
  await expect(ada.page.getByText('are here.')).toBeVisible();
  await ada.button('Join').click();
  await hears(ben, ada);
  await hears(ada, cem);
});

test('with push to talk, others hear only what is said with the key down', async () => {
  await ada.button('Your account').click();
  const settings = ada.page.getByRole('region', { name: 'Voice and video' });
  await settings.getByLabel('Push to talk').check();
  await settings.getByRole('button', { name: 'Key to talk: F8' }).click();
  await ada.page.keyboard.press('F9');
  await expect(settings.getByRole('button', { name: 'Key to talk: F9' })).toBeVisible();
  await expect(bar(ada).getByText('Hold F9 to talk.')).toBeVisible();
  await isSilent(ben, ada);
  await ada.page.keyboard.down('F9');
  await hears(ben, ada);
  await ada.page.keyboard.up('F9');
  await isSilent(ben, ada);
  // Switched off with the key down, and on again: the key does not count any more.
  await ada.page.keyboard.down('F9');
  await settings.getByLabel('Push to talk').uncheck();
  await hears(ben, ada);
  await settings.getByLabel('Push to talk').check();
  await isSilent(ben, ada);
  await ada.page.keyboard.up('F9');
  await settings.getByLabel('Push to talk').uncheck();
  await hears(ben, ada);
});

test('devices can be chosen and tried out during a call', async () => {
  const settings = ada.page.getByRole('region', { name: 'Voice and video' });
  for (const label of ['Microphone', 'Speaker', 'Camera']) {
    await settings.getByLabel(label, { exact: true }).selectOption({ index: 1 });
  }
  await hears(ben, ada);
  await settings.getByRole('button', { name: 'Test microphone' }).click();
  // The beep is short and comes about once a second. Looking once a second could always miss it.
  await expect
    .poll(async () => Number(await settings.getByRole('meter').getAttribute('aria-valuenow')), {
      intervals: [100],
      timeout: 10_000,
    })
    .toBeGreaterThan(20);
  await settings.getByRole('button', { name: 'Stop test' }).click();
  await settings.getByRole('button', { name: 'Test camera' }).click();
  await plays(settings);
  await settings.getByRole('button', { name: 'Stop test' }).click();
  await expect(bar(ada).getByRole('alert')).toBeHidden();
});

test('signing out leaves the call', async () => {
  await ben.button('Your account').click();
  await ben.button('Sign out').click();
  await expect(ben.heading('Sign in to Eclipse')).toBeVisible();
  await expect(bar(ben)).toBeHidden();
  await expect(tile(cem, ben.username)).toBeHidden({ timeout: 15_000 });
});
