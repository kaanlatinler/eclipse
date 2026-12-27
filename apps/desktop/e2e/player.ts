import { randomBytes } from 'node:crypto';
import { type ElectronApplication, expect, type Page } from '@playwright/test';
import { API_URL, codeFrom, launch, newProfile } from './harness.js';

export const password = 'correct horse battery';

/** Somebody with an account and a running app of their own. */
export class Player {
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

  /** Opens a page of the server. */
  async go(title: string): Promise<void> {
    await this.button(title).click();
    await expect(this.heading(title)).toBeVisible();
  }

  async createServer(name: string): Promise<void> {
    await this.button('Create a server instead').click();
    await this.page.getByLabel('Name of a new server').fill(name);
    await this.button('Create server').click();
    await expect(this.heading(name)).toBeVisible();
  }

  /** A new invitation. Leaves the page with all of them open. */
  async invite(): Promise<string> {
    await this.go('Invitations');
    await this.button('Create invitation').click();
    const code = this.list('Open invitations').getByText(/^[0-9A-Za-z]{12}$/);
    return code.innerText();
  }

  async accept(code: string): Promise<void> {
    await this.page.getByLabel('Invitation code').fill(code);
    await this.button('Look at invitation').click();
    await this.button('Join server').click();
  }
}
