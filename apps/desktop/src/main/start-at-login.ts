import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';

/** Started this way, the window stays closed until somebody asks for it. */
export const HIDDEN = '--hidden';

const entry = () => join(app.getPath('appData'), 'autostart', 'eclipse.desktop');
/** An AppImage is unpacked to another place each time, but says where it is itself. */
const program = () => process.env['APPIMAGE'] ?? process.execPath;

/** Null where it makes no sense: a copy that is not installed would start without its files. */
export function startsAtLogin(): boolean | null {
  if (!app.isPackaged) return null;
  if (process.platform === 'linux') return existsSync(entry());
  return app.getLoginItemSettings({ args: [HIDDEN] }).openAtLogin;
}

export function startAtLogin(on: boolean): void {
  if (!app.isPackaged) return;
  if (process.platform !== 'linux') {
    app.setLoginItemSettings({ openAtLogin: on, args: [HIDDEN] });
  } else if (on) {
    mkdirSync(join(app.getPath('appData'), 'autostart'), { recursive: true });
    writeFileSync(entry(), desktopEntry(program()));
  } else {
    rmSync(entry(), { force: true });
  }
}

/** Quoted by the rules of the format, because the path may hold anything. */
export function desktopEntry(path: string): string {
  const quoted = path
    .replace(/["`$\\]/g, '\\$&')
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '%%');
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Eclipse',
    `Exec="${quoted}" ${HIDDEN}`,
    '',
  ].join('\n');
}
