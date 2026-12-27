/**
 * Takes the pictures of the website from the real desktop app, with sample accounts in the local
 * development services. Run it with capture/run.sh, see README.md.
 */
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { camera, ICONS, MAP, portrait } from './art.mjs';

const desktop = join(import.meta.dirname, '../../apps/desktop');
const api = join(import.meta.dirname, '../../apps/api');
const out = join(import.meta.dirname, 'shots');
// Playwright belongs to the desktop app. The website does not need it.
const { _electron: electron, chromium } = createRequire(join(desktop, 'package.json'))(
  '@playwright/test',
);

const API = 'http://127.0.0.1:4100';
const PASSWORD = 'correct horse battery';
const SIZE = { width: 1440, height: 920 };
const NAMES = {
  mira: 'Mira',
  jonas: 'Jonas',
  priya: 'Priya',
  tomas: 'Tomás',
  aylin: 'Aylin',
  henrik: 'Henrik',
};
const STATUS = {
  jonas: 'Making soup, back at nine',
  priya: 'Patching',
  tomas: 'Reading the patch notes',
  aylin: 'On the late train',
};
const COLORS = {
  mira: '#9583f5',
  jonas: '#e0935f',
  priya: '#e4b04e',
  tomas: '#f08a80',
  aylin: '#6fb3a8',
  henrik: '#8fa9d6',
};

const work = await mkdtemp(join(tmpdir(), 'eclipse-capture-'));
await mkdir(out, { recursive: true });

// The real API. The app looks for it on port 4000, and everybody gets a network of their own.
const server = spawn(process.execPath, ['--env-file=../../.env', 'dist/main.js'], {
  cwd: api,
  env: { ...process.env, API_PORT: '4100', TRUSTED_PROXY_HOPS: '1' },
  stdio: 'ignore',
});
process.on('exit', () => server.kill());
const forward = (incoming) =>
  request({
    port: 4100,
    host: '127.0.0.1',
    method: incoming.method,
    path: incoming.url,
    headers: { ...incoming.headers, 'x-forwarded-for': '198.18.7.7' },
  });
const proxy = createServer((incoming, outgoing) => {
  const onward = forward(incoming).on('response', (response) => {
    outgoing.writeHead(response.statusCode, response.headers);
    response.pipe(outgoing);
  });
  onward.on('error', () => outgoing.destroy());
  incoming.pipe(onward);
});
proxy.on('upgrade', (incoming, client) => {
  const onward = forward(incoming);
  onward.on('upgrade', (response, upstream, rest) => {
    const lines = Object.entries(response.headers).map(([name, value]) => `${name}: ${value}`);
    client.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.join('\r\n')}\r\n\r\n`);
    client.write(rest);
    client.pipe(upstream).pipe(client);
    for (const socket of [client, upstream]) socket.on('error', () => client.destroy());
  });
  onward.on('error', () => client.destroy());
  onward.end();
});
proxy.listen(4000, '127.0.0.1');
for (let tries = 0; ; tries++) {
  if (
    await fetch(`${API}/health/ready`).then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  if (tries > 100) throw new Error('The API did not start');
  await sleep(200);
}

const sql = (text) =>
  execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'eclipse-dev-postgres-1',
      'psql',
      '-U',
      'eclipse',
      '-d',
      'eclipse',
      '-v',
      'ON_ERROR_STOP=1',
      '-qAt',
    ],
    { input: text, encoding: 'utf8' },
  ).trim();

// Earlier runs leave the same names behind. Only accounts that this script made are renamed.
sql(`UPDATE users SET username = 'x' || right(replace(id::text, '-', ''), 24), email = id::text || '@old.example'
  WHERE email LIKE '%@capture.example'`);

let network = 0;
async function call(who, method, path, body) {
  for (let tries = 0; ; tries++) {
    const response = await fetch(`${API}/v1${path}`, {
      method,
      headers: {
        'x-forwarded-for': who.ip,
        ...(who.token && { authorization: `Bearer ${who.token}` }),
        ...(body && { 'content-type': 'application/json' }),
      },
      ...(body && { body: JSON.stringify(body) }),
    });
    if (response.status === 429 && tries < 20) {
      await sleep(1_000 * Number(response.headers.get('retry-after') ?? 1));
      continue;
    }
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
    return text ? JSON.parse(text) : null;
  }
}

async function code(to) {
  for (let tries = 0; tries < 50; tries++) {
    const mails = 'http://127.0.0.1:8025/api/v1';
    const found = await (
      await fetch(`${mails}/search?query=${encodeURIComponent(`to:"${to}"`)}`)
    ).json();
    if (found.messages[0]) {
      const mail = await (await fetch(`${mails}/message/${found.messages[0].ID}`)).json();
      const match = /[0-9A-Z]{5}-[0-9A-Z]{5}/.exec(mail.Text)?.[0];
      if (match) return match;
    }
    await sleep(100);
  }
  throw new Error(`No mail for ${to}`);
}

// Pictures
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
async function draw(markup, width, height, type = 'png') {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(`<body style="margin:0">${markup}</body>`);
  const picture = await page.screenshot({ type, ...(type === 'jpeg' && { quality: 92 }) });
  await page.close();
  return picture;
}
async function upload(who, purpose, name, bytes, size = {}) {
  const file = await call(who, 'POST', '/files', { purpose, name, size: bytes.length, ...size });
  const sent = await fetch(file.url, { method: 'PUT', headers: file.headers, body: bytes });
  if (!sent.ok) throw new Error(`Upload: ${sent.status}`);
  await call(who, 'POST', `/files/${file.id}/complete`);
  return file.id;
}

// People
const people = {};
await Promise.all(
  Object.entries(NAMES).map(async ([username, displayName]) => {
    const email = `${username}.${Date.now()}@capture.example`;
    const who = { username, email, ip: `198.18.1.${++network}` };
    await call(who, 'POST', '/auth/register', {
      email,
      username: `c_${randomUUID().slice(0, 13).replace('-', '')}`,
      password: PASSWORD,
    });
    await call(who, 'POST', '/auth/email/verify', {
      email,
      password: PASSWORD,
      code: await code(email),
    });
    // The API holds a name for a while after a registration, which would spoil the next run.
    sql(`UPDATE users SET username = '${username}' WHERE email = '${email}'`);
    const session = await call(who, 'POST', '/auth/login', {
      email,
      password: PASSWORD,
      device: { name: 'Capture', platform: 'linux', appVersion: '0.1.0' },
    });
    who.token = session.accessToken;
    who.id = session.user.id;
    await call(who, 'PATCH', '/users/me/profile', {
      displayName,
      accentColor: COLORS[username],
      ...(STATUS[username] && { customStatus: STATUS[username] }),
    });
    await call(who, 'PATCH', '/users/me/settings', { onboarded: true });
    const avatar = await upload(who, 'AVATAR', 'me.png', await draw(portrait(username), 256, 256));
    await call(who, 'PUT', '/users/me/avatar', { fileId: avatar });
    people[username] = who;
  }),
);
const { mira, jonas, priya, tomas, aylin, henrik } = people;

async function makeServer(owner, name, description, members) {
  const { id } = await call(owner, 'POST', '/servers', { name });
  await call(owner, 'PATCH', `/servers/${id}`, { description });
  const icon = await upload(owner, 'SERVER_ICON', 'icon.png', await draw(ICONS[name], 256, 256));
  await call(owner, 'PUT', `/servers/${id}/icon`, { fileId: icon });
  await call(owner, 'POST', `/servers/${id}/invitations`, { expiresInHours: 168 });
  const { invitations } = await call(owner, 'GET', `/servers/${id}/invitations`);
  for (const who of members) await call(who, 'POST', `/invitations/${invitations[0].code}/accept`);
  for (const channel of (await call(owner, 'GET', `/servers/${id}`)).channels)
    if (channel.type !== 'CATEGORY') await call(owner, 'DELETE', `/channels/${channel.id}`);
  for (const channel of (await call(owner, 'GET', `/servers/${id}`)).channels)
    await call(owner, 'DELETE', `/channels/${channel.id}`);
  return id;
}
async function makeChannels(owner, id, tree) {
  const find = async (name) =>
    (await call(owner, 'GET', `/servers/${id}`)).channels.find((channel) => channel.name === name)
      .id;
  const ids = {};
  for (const [category, channels] of Object.entries(tree)) {
    await call(owner, 'POST', `/servers/${id}/channels`, { type: 'CATEGORY', name: category });
    const parentId = await find(category);
    for (const [type, name, description, userLimit] of channels) {
      await call(owner, 'POST', `/servers/${id}/channels`, {
        type,
        name,
        parentId,
        description: description ?? null,
        userLimit: userLimit ?? null,
      });
      ids[name] = await find(name);
    }
  }
  return ids;
}

const orbit = await makeServer(mira, 'Low Orbit', 'Six friends, one very old spaceship.', [
  jonas,
  priya,
  tomas,
  aylin,
  henrik,
]);
const patchbay = await makeServer(priya, 'Patchbay', 'Synths, cables and field recordings.', [
  mira,
  tomas,
  aylin,
]);
const notes = await makeServer(jonas, 'Field Notes', 'The zine, issue by issue.', [
  mira,
  aylin,
  henrik,
]);
const channels = await makeChannels(mira, orbit, {
  Crew: [
    ['ANNOUNCEMENT', 'news', 'What everybody should know'],
    ['TEXT', 'general', 'Anything goes'],
    ['TEXT', 'friday-raid', 'Plans for Friday, 21:00'],
    ['TEXT', 'screenshots'],
  ],
  Voice: [
    ['VOICE', 'Bridge'],
    ['VOICE', 'Engine room', null, 4],
  ],
  Staff: [['TEXT', 'crew-leads', 'Only for crew leads']],
});
const patching = await makeChannels(priya, patchbay, {
  Studio: [
    ['TEXT', 'show-your-patch'],
    ['TEXT', 'gear-talk'],
    ['VOICE', 'Listening room'],
  ],
});
await makeChannels(jonas, notes, {
  'Issue 4': [
    ['TEXT', 'layout'],
    ['TEXT', 'copy'],
    ['VOICE', 'Desk'],
  ],
});

// Roles
const role = async (name, color, permissions) => {
  await call(mira, 'POST', `/servers/${orbit}/roles`, { name, color, permissions });
};
await role('Navigator', '#6fb3a8', ['MANAGE_INVITATIONS', 'MENTION_EVERYONE']);
await role('Crew lead', '#f3cd8f', [
  'MANAGE_MESSAGES',
  'KICK_MEMBERS',
  'BAN_MEMBERS',
  'MANAGE_MEMBERS',
  'MANAGE_INVITATIONS',
]);
const { roles } = await call(mira, 'GET', `/servers/${orbit}`);
const roleId = (name) => roles.find((entry) => entry.name === name).id;
await call(mira, 'PATCH', `/servers/${orbit}/members/${jonas.id}/roles`, {
  add: [roleId('Crew lead')],
});
for (const who of [aylin, tomas])
  await call(mira, 'PATCH', `/servers/${orbit}/members/${who.id}/roles`, {
    add: [roleId('Navigator')],
  });
const everyone = roles.find(({ kind }) => kind === 'MEMBER').id;
await call(mira, 'PATCH', `/channels/${channels['crew-leads']}/permissions`, {
  changes: [
    { roleId: everyone, userId: null, permission: 'VIEW_CHANNEL', effect: 'DENY' },
    { roleId: roleId('Crew lead'), userId: null, permission: 'VIEW_CHANNEL', effect: 'ALLOW' },
  ],
});

// Friends
for (const friend of [jonas, priya, tomas, aylin]) {
  await call(mira, 'POST', '/friend-requests', { userId: friend.id });
  const { requests } = await call(friend, 'GET', '/friends');
  await call(friend, 'POST', `/friend-requests/${requests[0].id}/accept`);
}
await call(henrik, 'POST', '/friend-requests', { userId: mira.id });

// Messages, with the time at which they seem to have been written.
const today = new Date();
today.setHours(20, 0, 0, 0);
if (today > new Date()) today.setDate(today.getDate() - 1);
async function say(place, who, minute, content, extra = {}) {
  const { id } = await call(who, 'POST', `/places/${place}/messages`, {
    clientNonce: randomUUID(),
    content,
    ...extra,
  });
  const at = new Date(today.getTime() + minute * 60_000).toISOString();
  sql(`UPDATE messages SET "createdAt" = '${at}' WHERE id = '${id}'`);
  return id;
}
const react = async (id, emoji, ...from) => {
  for (const who of from)
    await call(who, 'PUT', `/messages/${id}/reactions/${encodeURIComponent(emoji)}`);
};
const map = await draw(MAP, 1600, 1000);
const raid = channels['friday-raid'];
const first = await say(
  raid,
  jonas,
  2,
  'Seats for Friday: I count five of us. @henrik, are you in?',
);
await react(first, '🚀', mira, priya, tomas);
const answer = await say(raid, henrik, 4, 'In! But I need to leave at eleven.', {
  replyToId: first,
});
await react(answer, '👍', jonas, mira);
const route = await say(
  raid,
  mira,
  9,
  'I drew the route. We land in the **south** this time, so nobody has to cross the lake again.',
  {
    attachmentIds: [
      await upload(mira, 'ATTACHMENT', 'route-friday.png', map, { width: 1600, height: 1000 }),
    ],
  },
);
await react(route, '❤️', aylin, priya, jonas);
await react(route, '🔥', tomas);
await call(mira, 'PUT', `/messages/${route}/pin`);
await say(raid, tomas, 11, 'This is so much better than last week.');
await say(raid, tomas, 11, 'Who holds the ice bridge? Last time that was nobody.');
const last = await say(
  raid,
  aylin,
  14,
  'Me. My train gets in at 20:40, so I can be there from the start.',
  {},
);
await react(last, '🎉', mira, tomas);
await say(channels.general, aylin, 3, 'The soup photo, please.');
await say(channels.news, mira, 0, 'New start time for Fridays: **21:00**.');
await say(channels.screenshots, tomas, 6, 'The reactor, one second before it was my fault.');
await say(patching['gear-talk'], priya, 7, 'Does anybody have a spare 5U case? @mira maybe?');
await say(patching['show-your-patch'], tomas, 8, 'Three oscillators and a lot of patience.');

const conversation = async (who, body) => (await call(who, 'POST', '/conversations', body)).id;
const direct = await conversation(mira, { type: 'DIRECT', userId: aylin.id });
const plan = Buffer.from(
  'Friday\n\n20:40 Aylin arrives\n21:00 Landing\n22:15 Ice bridge\n23:00 Henrik leaves\n',
);
await say(direct, aylin, -42, 'Did you see that they moved the reactor?');
await say(direct, mira, -40, 'I did. I’m redrawing the whole route because of it.');
await say(direct, aylin, -39, 'Send it before you post it? I’ll check the timing on the train.');
const file = await say(direct, mira, -21, 'Here’s the plan with times. The map comes tonight.', {
  attachmentIds: [await upload(mira, 'ATTACHMENT', 'friday-plan.txt', plan)],
});
await react(file, '🙏', aylin);
await say(
  direct,
  aylin,
  -17,
  'The bridge at 22:15 is tight. Give us ten more minutes and it works.',
  { replyToId: file },
);
await say(direct, mira, -16, 'Ten more minutes it is.');
await say(direct, aylin, -15, 'Also: you’re on snacks.');
const group = await conversation(mira, {
  type: 'GROUP',
  name: 'Birthday for Jonas',
  userIds: [priya.id, tomas.id, aylin.id],
});
await say(group, priya, -60, 'He has said four times that he wants nothing, so: a synth?');
await say(group, tomas, -58, 'I have the box it came in.');
await say(group, aylin, -57, 'You two have met him, right?');
await say(group, mira, -55, 'A synth. But a small one, he has one free shelf.');
await react(
  await say(group, priya, -54, 'I know exactly which one. Leave it to me.'),
  '💜',
  aylin,
  tomas,
  mira,
);
const withPriya = await conversation(priya, { type: 'DIRECT', userId: mira.id });
await say(withPriya, priya, 16, 'Can I borrow your long cables on Saturday?');

// A report for the moderators, about nothing bad.
const spam = await say(channels.general, henrik, 5, 'FREE HULL PLATING!!! only today, ask me how');
await call(tomas, 'POST', '/reports', {
  type: 'MESSAGE',
  targetId: spam,
  reason: 'SPAM',
  details: 'Third time today.',
  to: 'SERVER',
});

// Apps
const RATE = 48_000;
/** Something like speech for whoever talks, and silence for everybody else. */
function sound(pitch) {
  const samples = Int16Array.from({ length: RATE * 2 }, (_, i) =>
    pitch
      ? 11_000 * Math.sin((2 * Math.PI * pitch * i) / RATE) * (0.6 + 0.4 * Math.sin(i / 1_900))
      : 0,
  );
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples.byteLength, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples.byteLength, 40);
  return Buffer.concat([header, Buffer.from(samples.buffer)]);
}
async function open(who, { scale = 1, pitch = 0 } = {}) {
  const profile = await mkdtemp(join(work, `${who.username}-`));
  await writeFile(join(profile, 'voice.wav'), sound(pitch));
  await writeFile(
    join(profile, 'camera.mjpeg'),
    await draw(camera(who.username), 1280, 720, 'jpeg'),
  );
  who.app = await electron.launch({
    args: [
      desktop,
      `--user-data-dir=${profile}`,
      `--force-device-scale-factor=${scale}`,
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${join(profile, 'voice.wav')}`,
      `--use-file-for-fake-video-capture=${join(profile, 'camera.mjpeg')}`,
      '--disable-backgrounding-occluded-windows',
      // Only here: whoever runs this is often root, for whom Chromium has no sandbox.
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
    ],
  });
  who.page = await who.app.firstWindow();
  await who.app.evaluate(({ BrowserWindow }, size) => {
    BrowserWindow.getAllWindows()[0].setContentSize(size.width, size.height);
  }, SIZE);
  await who.page.getByLabel('Email').fill(who.email);
  await who.page.getByLabel('Password').fill(PASSWORD);
  await who.page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await who.page.getByRole('button', { name: 'Your account' }).waitFor();
}
await open(mira, { scale: 2 });
await open(jonas);
await open(priya);
await open(tomas, { pitch: 320 });
await open(aylin);

const { page } = mira;
const button = (name, on = page) =>
  on.getByRole('button', { name, exact: typeof name === 'string' });
async function shoot(name, target = page) {
  await page.mouse.move(720, 2);
  await page.evaluate(() => document.activeElement?.blur());
  await sleep(700);
  await target.screenshot({ path: join(out, `${name}.png`) });
  console.log(name);
}
/** One picture must not cost all the others. */
async function part(name, take) {
  try {
    await take();
  } catch (error) {
    process.exitCode = 1;
    console.error(`${name} failed: ${error.message}`);
    await page.screenshot({ path: join(work, `failed-${name}.png`) });
    await page.keyboard.press('Escape');
  }
}
const goServer = (who, name = 'Low Orbit') => button(new RegExp(`^${name}`), who.page).click();
const channel = (name, on = page) =>
  on
    .getByRole('list', { name: 'Channels' })
    .getByRole('button', { name: new RegExp(`^${name}(,|$)`) });

for (const who of [mira, jonas, priya, tomas, aylin]) await goServer(who);

await part('channel', async () => {
  for (const who of [jonas, priya]) await channel('Bridge', who.page).click();
  await channel('friday-raid').click();
  await page.getByText('My train gets in').waitFor();
  await sleep(1_500);
  await shoot('channel');
  await button('Members of the server').click();
  await shoot('channel-members');
  await button('Members of the server').click();
});
await part('search', async () => {
  await page.keyboard.press('Control+k');
  await page.getByRole('dialog').waitFor();
  await page.keyboard.type('a');
  await shoot('switcher', page.getByRole('dialog'));
  await page.keyboard.press('Escape');
});
await part('find', async () => {
  await page.keyboard.press('Control+f');
  await page.keyboard.type('bridge');
  await page.keyboard.press('Enter');
  await sleep(1_500);
  await shoot('search');
  await page.keyboard.press('Escape');
});
await part('friends', async () => {
  await button(/^Home/).click();
  await shoot('friends');
  await button(/^Notifications/).click();
  await shoot('notifications');
});
await part('direct', async () => {
  await page
    .getByRole('list', { name: 'Conversations' })
    .getByRole('button', { name: /^Aylin/ })
    .click();
  await page.getByText('you’re on snacks').waitFor();
  await shoot('direct');
});
await part('group', async () => {
  await page
    .getByRole('list', { name: 'Conversations' })
    .getByRole('button', { name: /^Birthday/ })
    .click();
  await shoot('group');
});
await part('ringing', async () => {
  const theirs = aylin.page;
  await button(/^Home/, theirs).click();
  await theirs
    .getByRole('list', { name: 'Conversations' })
    .getByRole('button', { name: /^Mira/ })
    .click();
  await button('Start a video call', theirs).click();
  await page.getByRole('alertdialog').waitFor();
  await shoot('ringing', page.getByRole('alertdialog'));
  await page.getByRole('alertdialog').getByRole('button', { name: 'With camera' }).click();
  await page.locator('video').nth(1).waitFor();
  await sleep(2_500);
  await shoot('call');
  await button('Leave').click();
  await goServer(aylin);
});
await goServer(mira);
for (const title of ['Roles', 'Channels', 'Invitations', 'Members', 'Reports', 'Moderation log']) {
  await part(title, async () => {
    await page
      .getByRole('navigation', { name: 'Server', exact: true })
      .getByRole('button', { name: new RegExp(`^${title}`) })
      .click();
    await page.getByRole('heading', { name: title, exact: true }).waitFor();
    await shoot(title.toLowerCase().replace(' ', '-'));
    if (title === 'Roles') {
      await button('Edit Crew lead').click();
      await shoot('role', page.getByRole('dialog'));
      await page.keyboard.press('Escape');
    }
    if (title === 'Channels') {
      await button('Permissions of crew-leads').click();
      await page.getByRole('combobox', { name: 'Role', exact: true }).selectOption('Member');
      await shoot('channel-permissions', page.getByRole('dialog'));
      await page.keyboard.press('Escape');
    }
  });
}
await part('voice', async () => {
  for (const who of [mira, tomas]) await channel('Bridge', who.page).click();
  for (const who of [mira, jonas, priya, tomas]) {
    await button('Turn camera on', who.page).click();
  }
  for (const who of [jonas]) await button('Mute', who.page).click();
  await page.locator('video').nth(3).waitFor();
  await sleep(5_000);
  await shoot('voice-grid');
  await shoot('voice-bar', page.getByRole('region', { name: 'Voice', exact: true }));
  await button('Show the speaker large').click();
  await sleep(1_000);
  await shoot('voice-speaker');
  await button('Show everybody in a grid').click();
});
let shown;
await part('screen', async () => {
  const drawing = join(work, 'route.html');
  await writeFile(
    drawing,
    `<title>Route for Friday</title><body style="margin:0;overflow:hidden">${MAP}</body>`,
  );
  shown = await chromium.launchPersistentContext(join(work, 'map'), {
    executablePath: process.env.CHROMIUM_PATH,
    headless: false,
    viewport: null,
    ignoreDefaultArgs: ['--enable-automation'],
    args: [`--app=file://${drawing}`, '--window-size=1600,1000', '--window-position=40,40'],
  });
  await sleep(1_000);
  await button('Share a screen or window', jonas.page).click();
  await sleep(2_500);
  await jonas.page
    .getByRole('dialog')
    .getByRole('button', { name: /Route for Friday/ })
    .click();
  await page.getByRole('list', { name: 'Main picture' }).locator('video').waitFor();
  await sleep(4_000);
  await shoot('voice-screen');
});
await part('account', async () => {
  await button('Your account').click();
  await sleep(1_000);
  await shoot('account');
  for (const title of [
    'Voice and video',
    'This computer',
    'Privacy',
    'Notifications',
    'Appearance',
  ]) {
    const region = page.getByRole('region', { name: title });
    await region.scrollIntoViewIfNeeded();
    await shoot(`settings-${title.toLowerCase().replaceAll(' ', '-')}`, region);
  }
});
await part('shortcuts', async () => {
  await page.keyboard.press('Control+/');
  await shoot('shortcuts', page.getByRole('dialog'));
});

await shown?.close();
for (const who of Object.values(people)) await who.app?.close().catch(() => undefined);
await browser.close();
proxy.closeAllConnections();
proxy.close();
server.kill('SIGTERM');
await once(server, 'exit');
if (process.exitCode) console.error(`Pictures of what failed are in ${work}`);
else await rm(work, { recursive: true, force: true });
process.exit();
