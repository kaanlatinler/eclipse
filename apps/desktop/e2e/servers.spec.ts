import { randomBytes } from 'node:crypto';
import { type ElectronApplication, expect, type Page, test } from '@playwright/test';
import { API_URL, Backend, codeFrom, launch, newProfile } from './harness.js';

// Two people, two running apps, one story.
test.describe.configure({ mode: 'serial' });

const backend = new Backend();
const password = 'correct horse battery';

class Player {
  readonly username = `s_${randomBytes(6).toString('hex')}`;
  app!: ElectronApplication;
  page!: Page;

  async start(): Promise<void> {
    const email = `${this.username}@test.example`;
    const post = async (path: string, body: object) => {
      const response = await fetch(`${API_URL}/v1${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      expect(response.ok).toBe(true);
    };
    await post('/auth/register', { email, username: this.username, password });
    const code = await codeFrom(email, 'Verify');
    await post('/auth/email/verify', { email, password, code });
    ({ app: this.app, page: this.page } = await launch(await newProfile()));
    await this.page.getByLabel('Email').fill(email);
    await this.page.getByLabel('Password').fill(password);
    await this.button('Sign in').click();
    await expect(this.heading('Find your people')).toBeVisible();
  }

  button = (name: string | RegExp) =>
    this.page.getByRole('button', { name, exact: typeof name === 'string' });
  heading = (name: string) => this.page.getByRole('heading', { name, exact: true });
  select = (name: string) => this.page.getByRole('combobox', { name, exact: true });
  list = (name: string) => this.page.getByRole('list', { name, exact: true });
  dialog = (name: string) => this.page.getByRole('dialog', { name, exact: true });

  /** Opens a page of the server, and with it reads the server again. */
  async go(title: string): Promise<void> {
    await this.page.reload();
    await this.button(title).click();
    await expect(this.heading(title)).toBeVisible();
  }
}

const owner = new Player();
const guest = new Player();

test.beforeAll(async () => {
  test.setTimeout(60_000);
  await backend.start();
  await owner.start();
  await guest.start();
});

test.afterAll(async () => {
  await owner.app.close();
  await guest.app.close();
  await backend.stop();
});

test('creates a server and invites somebody', async () => {
  await owner.button('Create a server instead').click();
  await owner.page.getByLabel('Name of a new server').fill('Umbra');
  await owner.button('Create server').click();
  await expect(owner.heading('Umbra')).toBeVisible();
  await expect(owner.list('Channels').getByRole('listitem')).toHaveCount(2);

  await owner.button('Invitations').click();
  await owner.select('People who can use it').selectOption('1');
  await owner.button('Create invitation').click();
  const invitations = owner.list('Open invitations');
  const code = await invitations.getByText(/^[0-9A-Za-z]{12}$/).innerText();

  await guest.page.getByLabel('Invitation code').fill('nonsense');
  await guest.button('Look at invitation').click();
  await expect(guest.page.getByText('Enter the 12-character invitation code')).toBeVisible();
  await guest.page.getByLabel('Invitation code').fill(code);
  await guest.button('Look at invitation').click();
  await expect(guest.page.getByText('1 member', { exact: true })).toBeVisible();
  await guest.button('Join server').click();
  await expect(guest.heading('Umbra')).toBeVisible();
  await expect(guest.list('Members').getByRole('listitem')).toHaveCount(2);
});

test('offers a plain member only what they may do', async () => {
  const pages = guest.page.getByRole('navigation', { name: 'Server', exact: true });
  await expect(pages.getByRole('button')).toHaveText(['Members', 'Server settings']);
  await expect(guest.button(`Manage ${owner.username}`)).toHaveCount(0);
  await guest.button(`Manage ${guest.username}`).click();
  await guest.page.getByLabel('Nickname in this server').fill('Penny');
  await guest.button('Save nickname').click();
  await expect(guest.list('Members').getByText('Penny', { exact: true })).toBeVisible();
});

test('makes a private category that the member cannot see', async () => {
  await owner.button('Channels').click();
  await owner.button('New channel').click();
  await owner.select('Kind').selectOption('CATEGORY');
  await owner.page.getByLabel('Name', { exact: true }).fill('Staff');
  await owner.button('Create channel').click();
  await expect(owner.dialog('New channel')).toBeHidden();

  await owner.button('New channel').click();
  await owner.page.getByLabel('Name', { exact: true }).fill('secrets');
  await owner.select('Category').selectOption('Staff');
  await owner.button('Create channel').click();
  await guest.go('Members');
  await expect(guest.list('Channels').getByText('secrets')).toBeVisible();

  await owner.button('Permissions of Staff').click();
  await owner.select('Role').selectOption('Member');
  await owner.select('See channels').selectOption('DENY');
  await owner.button('Save permissions').click();
  await expect(owner.dialog('Who can use Staff')).toBeHidden();
  await guest.go('Members');
  await expect(guest.list('Channels').getByText('general')).toBeVisible();
  await expect(guest.list('Channels').getByText('secrets')).toHaveCount(0);

  // Deleting the category must not open it.
  await owner.button('Edit Staff').click();
  await owner.button('Delete').click();
  await owner.button('Delete channel').click();
  await expect(owner.list('All channels').getByText('Staff')).toHaveCount(0);
  await expect(owner.list('All channels').getByText('secrets')).toBeVisible();
  await guest.go('Members');
  await expect(guest.list('Channels').getByText('general')).toBeVisible();
  await expect(guest.list('Channels').getByText('secrets')).toHaveCount(0);
});

test('orders channels', async () => {
  await expect(owner.list('All channels').getByRole('listitem')).toHaveCount(3);
  await owner.button('Move Lounge up').click();
  await expect(owner.list('Channels').getByRole('listitem').first()).toHaveText('Lounge');
});

test('gives a role that opens the server’s tools, and takes it back', async () => {
  await owner.button('Roles').click();
  await owner.button('New role').click();
  await owner.page.getByLabel('Name', { exact: true }).fill('Greeter');
  await owner.page.getByLabel('Create and revoke invitations').check();
  await owner.button('Create role').click();
  await expect(owner.dialog('New role')).toBeHidden();
  await owner.button('Move Greeter up').click();
  await expect(owner.list('Roles').getByRole('listitem').nth(1)).toContainText('Greeter');

  await owner.button('Members').click();
  await owner.button('Manage Penny').click();
  await owner.page.getByLabel('Greeter').check();
  await owner.button('Save roles').click();
  await expect(owner.list('Members').getByText('Greeter')).toBeVisible();
  await guest.go('Invitations');
  await guest.button('Create invitation').click();
  await expect(guest.list('Open invitations').getByRole('listitem')).toHaveCount(1);

  await owner.button('Manage Penny').click();
  await owner.page.getByLabel('Greeter').uncheck();
  await owner.button('Save roles').click();
  await expect(owner.list('Members').getByText('Greeter')).toHaveCount(0);
  // The guest's screen is stale. The server refuses, and the tool disappears.
  await guest.button(/^Revoke /).click();
  await expect(guest.button('Invitations')).toHaveCount(0);
});

test('bans, shows why, and lifts the ban', async () => {
  await owner.button('Manage Penny').click();
  await owner.button('Ban').click();
  await owner.page.getByLabel('Reason, for the server’s staff').fill('Too loud');
  await owner.button('Ban member').click();
  await expect(owner.list('Members').getByRole('listitem')).toHaveCount(1);
  await guest.page.reload();
  await expect(guest.heading('Find your people')).toBeVisible();

  await owner.button('Bans').click();
  await expect(owner.page.getByText('Too loud')).toBeVisible();
  await owner.button(`Lift the ban of ${guest.username}`).click();
  await expect(owner.page.getByText('Nobody is banned.')).toBeVisible();
});

test('saves the profile, and shows it to others', async () => {
  await owner.button('Your account').click();
  await owner.page.getByLabel('Display name').fill('Kaan L');
  await owner.page.getByLabel('Color', { exact: true }).fill('purple');
  await owner.button('Save profile').click();
  await expect(owner.page.getByLabel('Color', { exact: true })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await owner.page.getByLabel('Color', { exact: true }).fill('#F3CD8F');
  await owner.button('Save profile').click();
  await expect(owner.page.getByText('Profile saved.')).toBeVisible();
  await expect(owner.heading('Kaan L')).toBeVisible();
  await owner.button('Umbra').click();
  await expect(owner.list('Members').getByText('Kaan L')).toBeVisible();
});

test('deletes the server with the password', async () => {
  await owner.button('Server settings').click();
  await owner.page.getByLabel('Name', { exact: true }).fill('Umbra Two');
  await owner.button('Save changes').click();
  await expect(owner.heading('Umbra Two')).toBeVisible();
  await owner.button('Delete server').click();
  const dialog = owner.dialog('Delete Umbra Two?');
  await dialog.getByLabel('Current password').fill(password);
  await dialog.getByRole('button', { name: 'Delete server' }).click();
  await expect(owner.heading('Find your people')).toBeVisible();
});
