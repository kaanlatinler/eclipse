// Creates .env for local development, with random secrets. Never overwrites one.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const target = new URL('../.env', import.meta.url);
if (existsSync(target)) {
  console.log('.env already exists. Nothing changed.');
} else {
  const secrets = new Map();
  const template = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
  // The same <generate:name> always gets the same value.
  const content = template.replaceAll(/<generate:([a-z0-9-]+)>/g, (_, name) => {
    if (!secrets.has(name)) secrets.set(name, randomBytes(24).toString('hex'));
    return secrets.get(name);
  });
  writeFileSync(target, content, { mode: 0o600 });
  console.log('Created .env with random local secrets.');
}
