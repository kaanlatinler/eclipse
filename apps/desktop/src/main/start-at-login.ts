import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';

/** Started this way, the window stays closed until somebody asks for it. */
const HIDDEN = '--hidden';

const entry = () => join(app.getPath('appData'), 'autostart', 'eclipse.desktop');
/** An AppImage is unpacked to another place each time, but says where it is itself. */
const program = () => process.env['APPIMAGE'] ?? process.execPath;

/** Whether the system started the app, and not the person. */
export function startedAtLogin(): boolean {
  if (process.argv.includes(HIDDEN)) return true;
  // macOS passes no arguments, but says so itself.
  return process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin;
}

/** An update of an AppImage has another file name. Whatever else the entry says stays. */
export function refreshStartAtLogin(): void {
  if (!app.isPackaged || process.platform !== 'linux' || !existsSync(entry())) return;
  const before = readFileSync(entry(), 'utf8');
  const line = execLine(program());
  const after = before.replace(/^Exec=.*$/m, () => line);
  if (after !== before) writeFileSync(entry(), after);
}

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

const desktopEntry = (path: string): string =>
  ['[Desktop Entry]', 'Type=Application', 'Name=Eclipse', execLine(path), ''].join('\n');

/** Quoted by the rules of the format, because the path may hold anything. */
function execLine(path: string): string {
  const quoted = path
    .replace(/["`$\\]/g, '\\$&')
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '%%');
  return `Exec="${quoted}" ${HIDDEN}`;
}
