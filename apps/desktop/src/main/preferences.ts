import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { desktopSettingsSchema } from '../shared/desktop.js';
import { isMissing } from './session-store.js';

const boundsSchema = z.object({
  x: z.int(),
  y: z.int(),
  width: z.int().positive(),
  height: z.int().positive(),
});
const preferencesSchema = desktopSettingsSchema.extend({
  bounds: boundsSchema.nullable(),
  maximized: z.boolean(),
});
export type StoredPreferences = z.output<typeof preferencesSchema>;

/** What Eclipse remembers about this computer. None of it is secret. */
export class Preferences {
  private current: StoredPreferences;

  constructor(
    private readonly file: string,
    defaults: StoredPreferences,
  ) {
    this.current = defaults;
    try {
      const stored = z
        .record(z.string(), z.unknown())
        .parse(JSON.parse(readFileSync(file, 'utf8')));
      // One by one, so that a value that no longer fits does not cost the others.
      for (const [name, schema] of Object.entries(preferencesSchema.shape)) {
        const parsed = schema.safeParse(stored[name]);
        if (parsed.success) this.current = { ...this.current, [name]: parsed.data };
      }
    } catch (error) {
      if (!isMissing(error)) console.error('The preferences cannot be read:', error);
    }
  }

  get all(): Readonly<StoredPreferences> {
    return this.current;
  }

  /** At once, because it also happens while the app quits. */
  change(change: {
    [Name in keyof StoredPreferences]?: StoredPreferences[Name] | undefined;
  }): void {
    const known = Object.entries(change).filter(([, value]) => value !== undefined);
    this.current = { ...this.current, ...Object.fromEntries(known) };
    try {
      writeFileSync(`${this.file}.new`, JSON.stringify(this.current, null, 2));
      renameSync(`${this.file}.new`, this.file);
    } catch (error) {
      console.error('The preferences could not be saved:', error);
    }
  }
}
