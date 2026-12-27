import { randomBytes } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { type ElectronApplication, expect, type Page, test } from '@playwright/test';
import type { EclipseBridge } from '../src/shared/ipc.js';
import { API_URL, Backend, codeFrom, launch, newProfile } from './harness.js';

// One person's story, so each test continues where the one before stopped.
test.describe.configure({ mode: 'serial' });

const backend = new Backend();
const username = `e_${randomBytes(6).toString('hex')}`;
let email = `${username}@test.example`;
let password = 'correct horse battery';
let profile: string;
let app: ElectronApplication;
let page: Page;

declare global {
  interface Window {
    eclipse: EclipseBridge;
  }
}

const heading = (name: string) => page.getByRole('heading', { name, exact: true });
const button = (name: string) => page.getByRole('button', { name, exact: true });
const section = (name: string) => page.getByRole('region', { name, exact: true });

async function signIn(): Promise<void> {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await button('Sign in').click();
}

const openAccount = () => button('Your account').click();

const post = (path: string, body: object) =>
  fetch(`${API_URL}/v1${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

test.beforeAll(async () => {
  profile = await newProfile();
  await backend.start();
  ({ app, page } = await launch(profile));
});

test.afterAll(async () => {
  await app.close();
  await backend.stop();
});

test('lets somebody who closed the app verify later', async () => {
  const later = `l_${username}@test.example`;
  await button('Create an account').click();
  await page.getByLabel('Email').fill(later);
  await page.getByLabel('Username').fill(`l_${username}`);
  await page.getByLabel('Password').fill(password);
  await button('Create account').click();
  const code = await codeFrom(later, 'Verify');
  await app.close();
  ({ app, page } = await launch(profile));

  await button('Verify your email').click();
  await page.getByLabel('Email').fill(later);
  await page.getByLabel('Password').fill(password);
  await page.getByLabel('Code').fill(code);
  await button('Verify email').click();
  await button('Skip this').click();
  await openAccount();
  await expect(heading(`l_${username}`)).toBeVisible();
  await button('Sign out').click();
  await expect(heading('Sign in to Eclipse')).toBeVisible();
});

test('registers, verifies the email and gets in', async () => {
  await button('Create an account').click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Username').fill('No spaces');
  await page.getByLabel('Password').fill('short');
  await button('Create account').click();
  await expect(page.getByLabel('Username')).toBeFocused();
  await expect(page.getByLabel('Password')).toHaveAttribute('aria-invalid', 'true');

  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(password);
  await button('Create account').click();
  await expect(heading('Check your email')).toBeVisible();

  await page.getByLabel('Code').fill('00000-00000');
  await button('Verify email').click();
  await expect(page.getByRole('alert')).toBeVisible();

  // The way people often type a code.
  const code = await codeFrom(email, 'Verify');
  await page.getByLabel('Code').fill(code.toLowerCase().replace('-', ' '));
  await button('Verify email').click();
  await button('Skip this').click();
  await openAccount();
  await expect(heading(username)).toBeVisible();
});

test('keeps the refresh token out of the page and off the disk in the clear', async () => {
  const { stored, cookies, session, invalid } = await page.evaluate(async () => ({
    stored: localStorage.length + sessionStorage.length,
    cookies: document.cookie,
    session: await window.eclipse.getAccessToken(),
    invalid: await window.eclipse
      .getAccessToken({ renew: true, extra: 1 } as { renew: boolean })
      .then(
        () => 'accepted',
        () => 'refused',
      ),
  }));
  expect(stored).toBe(0);
  expect(cookies).toBe('');
  expect(JSON.stringify(session)).not.toContain('refresh');
  expect(invalid).toBe('refused');

  const { staysSignedIn } = await page.evaluate(() => window.eclipse.getAppInfo());
  // The build server has a keyring, so there the encrypted path must be what runs.
  if (process.env['CI']) expect(staysSignedIn).toBe(true);
  const files = await readdir(profile);
  expect(files.includes('session')).toBe(staysSignedIn);
  if (staysSignedIn) {
    const file = join(profile, 'session');
    expect((await readFile(file)).toString('latin1')).not.toContain('refreshToken');
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600);
  }
});

test('after a restart, stays signed in only where the token can be protected', async () => {
  const { staysSignedIn } = await page.evaluate(() => window.eclipse.getAppInfo());
  await app.close();
  ({ app, page } = await launch(profile));
  if (!staysSignedIn) await signIn();
  await openAccount();
  if (staysSignedIn) {
    await expect(heading(username)).toBeVisible();
  } else {
    await expect(page.getByText('This computer has no keyring')).toBeVisible();
  }
  // Still one device, not one per start.
  await expect(section('Devices').getByRole('listitem')).toHaveCount(1);
});

test('losing the connection does not sign anybody out', async () => {
  await backend.disconnect();
  await section('Password').getByLabel('Current password').fill(password);
  await section('Password').getByLabel('New password').fill('another good password');
  await button('Change password').click();
  await expect(page.getByRole('alert')).toContainText('isn’t answering');
  await backend.connect();
  await expect(heading(username)).toBeVisible();
});

test('changing the password signs other devices out', async () => {
  const device = { name: 'Old laptop', platform: 'linux', appVersion: '0.0.0' };
  const other = await post('/auth/login', { email, password, device });
  const { refreshToken } = (await other.json()) as { refreshToken: string };

  await section('Password').getByLabel('Current password').fill('not my password');
  await button('Change password').click();
  await expect(section('Password').getByLabel('Current password')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  password = 'another good password';
  await section('Password').getByLabel('Current password').fill('correct horse battery');
  await button('Change password').click();
  await expect(page.getByText('Password changed.')).toBeVisible();
  expect((await post('/auth/refresh', { refreshToken })).status).toBe(401);
});

test('lists devices and signs one out', async () => {
  const device = { name: 'Old laptop', platform: 'linux', appVersion: '0.0.0' };
  const other = await post('/auth/login', { email, password, device });
  const { refreshToken } = (await other.json()) as { refreshToken: string };
  await app.close();
  ({ app, page } = await launch(profile));
  if (!(await page.evaluate(() => window.eclipse.getAppInfo())).staysSignedIn) await signIn();
  await openAccount();

  await expect(section('Devices').getByRole('listitem')).toHaveCount(2);
  await button('Sign out Old laptop').click();
  await expect(section('Devices').getByRole('listitem')).toHaveCount(1);
  expect((await post('/auth/refresh', { refreshToken })).status).toBe(401);
});

test('moves to a new email address', async () => {
  const newEmail = `new_${email}`;
  await section('Email').getByLabel('New email').fill(newEmail);
  await section('Email').getByLabel('Current password').fill(password);
  await button('Change email').click();
  await page.getByLabel('Code').fill(await codeFrom(newEmail, 'Confirm'));
  await button('Confirm email').click();
  await expect(page.locator('header').getByText(newEmail)).toBeVisible();
  email = newEmail;
});

test('returns to sign-in when the session is ended elsewhere', async () => {
  const device = { name: 'Phone', platform: 'linux', appVersion: '0.0.0' };
  const login = await post('/auth/login', { email, password, device });
  const { accessToken } = (await login.json()) as { accessToken: string };
  await fetch(`${API_URL}/v1/auth/sessions`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  await section('Email').getByLabel('New email').fill('whatever@test.example');
  await section('Email').getByLabel('Current password').fill(password);
  await button('Change email').click();
  await expect(heading('Sign in to Eclipse')).toBeVisible();
  expect(await readdir(profile)).not.toContain('session');
});

test('resets a forgotten password', async () => {
  await button('Forgot password').click();
  await page.getByLabel('Email').fill(email);
  await button('Send code').click();
  password = 'a third good password';
  await page.getByLabel('Code').fill(await codeFrom(email, 'Reset'));
  await page.getByLabel('New password').fill(password);
  await button('Change password').click();
  await expect(page.getByText('Your password is changed')).toBeVisible();
  await page.getByLabel('Password').fill(password);
  await button('Sign in').click();
  await openAccount();
  await expect(heading(username)).toBeVisible();
});

test('signs out, and refuses a wrong password', async () => {
  await button('Sign out').click();
  await expect(heading('Sign in to Eclipse')).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('not my password');
  await button('Sign in').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await signIn();
  await openAccount();
  await expect(heading(username)).toBeVisible();
});

test('deletes the account after asking for the password', async () => {
  await button('Delete account').click();
  const dialog = page.getByRole('dialog', { name: 'Delete account?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  await button('Delete account').click();
  await dialog.getByLabel('Current password').fill(password);
  await dialog.getByRole('button', { name: 'Delete account' }).click();
  await expect(heading('Sign in to Eclipse')).toBeVisible();
  await signIn();
  await expect(page.getByRole('alert')).toBeVisible();
});
