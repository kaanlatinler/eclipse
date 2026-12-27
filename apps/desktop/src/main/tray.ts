import { readFileSync } from 'node:fs';
import { app, Menu, nativeImage, Tray } from 'electron';
import black from '../../resources/trayTemplate.png?asset';
import blackLarge from '../../resources/trayTemplate@2x.png?asset';
import violet from '../../resources/tray.png?asset';
import violetLarge from '../../resources/tray@2x.png?asset';

/** The small picture near the clock. The caller keeps it, or it disappears. */
export function createTray(open: () => void): Tray {
  const isMac = process.platform === 'darwin';
  const image = nativeImage.createEmpty();
  const [normal, large] = isMac ? [black, blackLarge] : [violet, violetLarge];
  image.addRepresentation({ scaleFactor: 1, buffer: readFileSync(normal) });
  image.addRepresentation({ scaleFactor: 2, buffer: readFileSync(large) });
  // macOS colors it to fit the menu bar.
  if (isMac) image.setTemplateImage(true);
  const tray = new Tray(image);
  tray.setToolTip('Eclipse');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Eclipse', click: open },
      { type: 'separator' },
      {
        label: 'Quit Eclipse',
        click: () => {
          app.quit();
        },
      },
    ]),
  );
  // On macOS a click opens the menu.
  if (!isMac) tray.on('click', open);
  return tray;
}
