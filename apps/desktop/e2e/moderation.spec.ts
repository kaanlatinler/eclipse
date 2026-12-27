import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { Backend } from './harness.js';
import { password, Player } from './player.js';

// A server with somebody who misbehaves, and the people who run Eclipse.
test.describe.configure({ mode: 'serial' });

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const backend = new Backend();
const owner = new Player();
const troll = new Player();
const witness = new Player();
const operator = new Player();
const people = [owner, troll, witness, operator];
// Administrators see every server, also those of other runs.
const server = `Umbra ${randomBytes(4).toString('hex')}`;

/** As somebody with access to the machine the API runs on does it. */
const admin = async (...args: string[]) => {
  const api = join(import.meta.dirname, '../../api');
  const node = ['--env-file-if-exists=../../.env', 'dist/admin-cli.js', ...args];
  return (await promisify(execFile)(process.execPath, node, { cwd: api })).stdout;
};
const row = (who: Player, text: string) =>
  who.list('Messages').locator('[data-message]').filter({ hasText: text });
const send = async (who: Player, text: string) => {
  const composer = who.page.getByRole('textbox', { name: 'Message general', exact: true });
  await composer.fill(text);
  await composer.press('Enter');
  await expect(row(who, text)).toBeVisible();
};
const reportMessage = async (who: Player, text: string, details: string) => {
  await row(who, text).hover();
  await row(who, text).getByRole('button', { name: 'Report', exact: true }).click();
  await who.page.getByLabel('What should they know?').fill(details);
};
const sendReport = async (who: Player) => {
  await who.button('Send report').click();
  await expect(who.page.getByText('Report sent.')).toBeVisible();
  await who.button('Close').click();
};
const reports = (who: Player) => who.list('Reports').locator('> li');
const openPage = async (who: Player, name: string) => {
  await who.button(new RegExp(`^${name}(,|$)`)).click();
  await expect(who.heading(name)).toBeVisible();
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await backend.start();
  for (const person of people) await person.start();
  await owner.createServer(server);
  await owner.go('Invitations');
  await owner.select('People who can use it').selectOption('');
  const code = await owner.invite();
  await troll.accept(code);
  await witness.accept(code);
  await expect(witness.heading(server)).toBeVisible();
});
test.afterAll(async () => {
  for (const { app } of people) await app.close();
  await backend.stop();
});

test('a member reports a message to the moderators, who are told without a name', async () => {
  await send(troll, 'buy my coins');
  await reportMessage(witness, 'buy my coins', 'He writes this everywhere');
  const dialog = witness.dialog(`Report the message of ${troll.username}`);
  await expect(dialog.getByText('but not that it was you')).toBeVisible();
  await sendReport(witness);

  await expect(owner.button('Reports, some are open')).toBeVisible();
  await openPage(owner, 'Reports');
  await expect(reports(owner)).toHaveCount(1);
  await expect(reports(owner)).toContainText('Spam or a scam');
  await expect(reports(owner)).toContainText('buy my coins');
  await expect(reports(owner)).toContainText('He writes this everywhere');
  await expect(owner.page.getByRole('main')).not.toContainText(witness.username);
});

test('a moderator looks at the message, deletes it and closes the report', async () => {
  await owner.button('Show message').click();
  await expect(row(owner, 'buy my coins')).toBeVisible();
  await openPage(owner, 'Reports');
  await owner.button('Delete message').click();
  await owner
    .dialog('Delete this message?')
    .getByRole('button', { name: 'Delete message' })
    .click();
  await expect(owner.page.getByText('The message itself is already deleted.')).toBeVisible();
  await expect(row(witness, 'buy my coins')).toHaveCount(0);

  await troll.button(/^Home/).click();
  await troll.button(/^Notifications/).click();
  const notice = troll.list('Notifications').getByRole('listitem');
  await expect(notice).toContainText(`A moderator deleted a message of yours, ${server}`);
  await expect(notice).not.toContainText(owner.username);

  await owner.button('Close report').click();
  await owner.page.getByLabel('Note').fill('First time');
  await owner.dialog('Close this report?').getByRole('button', { name: 'Close report' }).click();
  await expect(owner.page.getByText('Nothing is waiting.')).toBeVisible();
  await expect(owner.button('Reports')).toBeVisible();
  await owner.button('Closed').click();
  await expect(reports(owner)).toContainText('Something was done');
  await expect(reports(owner)).toContainText('First time');
});

test('the log says who did what, and only to those who may read it', async () => {
  await openPage(owner, 'Moderation log');
  const log = owner.list('Moderation log').getByRole('listitem');
  const name = troll.username;
  await expect(log.nth(0)).toContainText(
    `closed the reports about a message of ${name} in general`,
  );
  await expect(log.nth(1)).toContainText(`deleted a message of ${name} in general`);
  await expect(log.nth(2)).toContainText('created an invitation');

  const pages = witness.page.getByRole('navigation', { name: 'Server', exact: true });
  await expect(pages.getByRole('button')).toHaveText(['Members', 'Server settings']);
  await expect(witness.button('Administration')).toHaveCount(0);
});

test('somebody may go past the moderators', async () => {
  await troll.button(new RegExp(`^${server}`)).click();
  await troll.page.locator('input[type=file]').first().setInputFiles({
    name: 'coins.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await expect(troll.list('Files to send').getByText('coins.png')).toBeVisible();
  await expect(troll.list('Files to send').getByText('Uploading')).toHaveCount(0);
  await send(troll, 'last chance');
  await expect(row(witness, 'last chance')).toBeVisible();
  await reportMessage(witness, 'last chance', 'The owner is his friend');
  await witness.select('Who should look at it?').selectOption('PLATFORM');
  await expect(witness.page.getByText('and your name. Nobody else does.')).toBeVisible();
  await sendReport(witness);

  await row(witness, 'last chance').getByRole('button', { name: troll.username }).click();
  const profile = witness.dialog(troll.username);
  await profile.getByRole('button', { name: 'Report' }).click();
  await witness.select('What is wrong?').selectOption('HARASSMENT');
  await sendReport(witness);
  await witness.page.keyboard.press('Escape');

  await openPage(witness, 'Server settings');
  await witness.button('Report server').click();
  await sendReport(witness);

  await openPage(owner, 'Reports');
  await expect(owner.page.getByText('Nothing is waiting.')).toBeVisible();
});

test('an administrator finds the reports, opens the file and deletes the message', async () => {
  expect(await admin('grant', operator.username)).toContain('is now an administrator');
  await operator.page.reload();
  await operator.button('Administration').click();
  await openPage(operator, 'People');
  await operator.page.getByLabel('Find somebody').fill(troll.username);
  await operator.button(`Look at the account of ${troll.username}`).click();
  await expect(operator.page.getByText('2 open reports')).toBeVisible();
  await operator.button('Reports about them').click();
  await expect(reports(operator)).toHaveCount(2);

  const about = reports(operator).filter({ hasText: 'last chance' });
  await expect(about).toContainText(`a message in ${server}, general`);
  await expect(about).toContainText(`Reported by ${witness.username}`);
  await about.getByRole('button', { name: 'Show picture' }).click();
  await expect
    .poll(() =>
      about.getByRole('img', { name: 'coins.png' }).evaluate((picture) => {
        return (picture as HTMLImageElement).naturalWidth;
      }),
    )
    .toBe(1);
  await about.getByRole('button', { name: 'Delete message' }).click();
  await operator
    .dialog('Delete this message?')
    .getByRole('button', { name: 'Delete message' })
    .click();
  await expect(row(witness, 'last chance')).toHaveCount(0);
});

test('an administrator suspends somebody, who is out at once, and lets them back in', async () => {
  await reports(operator).first().getByRole('button', { name: 'Look at the account' }).click();
  await operator.button('Suspend account').click();
  const dialog = operator.dialog(`Suspend ${troll.username}?`);
  await operator.page.getByLabel('Your password').fill('wrong password');
  await dialog.getByRole('button', { name: 'Suspend account' }).click();
  await expect(dialog.getByText('Say why')).toBeVisible();
  await operator.page.getByLabel('Reason').fill('Spam, again');
  await dialog.getByRole('button', { name: 'Suspend account' }).click();
  await expect(dialog.getByText('That is not your current password')).toBeVisible();
  await operator.page.getByLabel('Your password').fill(password);
  await dialog.getByRole('button', { name: 'Suspend account' }).click();
  await expect(operator.page.getByText('Suspended', { exact: true })).toBeVisible();

  await expect(troll.button('Sign in')).toBeVisible();
  await troll.signIn();
  await expect(troll.page.getByText('This account is suspended')).toBeVisible();

  await operator.button('End suspension').click();
  await operator
    .dialog(`Let ${troll.username} back in?`)
    .getByRole('button', { name: 'End suspension' })
    .click();
  await expect(operator.button('Suspend account')).toBeVisible();
  const history = operator.page.getByRole('region', { name: 'History' }).getByRole('listitem');
  await expect(history).toHaveCount(2);
  await expect(history.nth(1)).toContainText('Spam, again');
  await troll.signIn();
  await expect(troll.heading(server)).toBeVisible();
});

test('an administrator deletes a server', async () => {
  await openPage(operator, 'Servers');
  await operator.page.getByLabel('Find a server').fill(server);
  const found = operator.list('Servers').last().getByRole('listitem');
  await expect(found).toHaveCount(1);
  await expect(found).toContainText('3 members');
  await expect(found).toContainText('2 open reports');
  await operator.button(`Delete ${server}`).click();
  await operator.page.getByLabel('Reason').fill('A server for spam');
  await operator.page.getByLabel('Your password').fill(password);
  await operator.dialog(`Delete ${server}?`).getByRole('button', { name: 'Delete server' }).click();
  await expect(operator.page.getByText('No server fits.')).toBeVisible();
  for (const person of [owner, troll, witness]) {
    await expect(person.heading('Find your people')).toBeVisible();
  }

  await openPage(operator, 'Audit log');
  await operator.page.getByLabel('Only what administrators did').check();
  await expect(operator.list('Audit log').getByRole('listitem').first()).toContainText(
    `${operator.username} deleted somebody’s server`,
  );
});

test('whoever stops being an administrator sees nothing more', async () => {
  await admin('revoke', operator.username);
  await openPage(operator, 'People');
  await expect(operator.page.getByRole('alert')).toBeVisible();
  await operator.page.reload();
  await expect(operator.button('Your account')).toBeVisible();
  await expect(operator.button('Administration')).toHaveCount(0);
});
