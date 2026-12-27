/** Cuts the pictures of `capture.mjs` and writes them in the sizes that browsers ask for. */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { format, resolveConfig } from 'prettier';
import { WIDTHS } from '../src/lib/widths.ts';

const from = join(import.meta.dirname, 'shots');
const to = join(import.meta.dirname, '../public/shots');
const list = join(import.meta.dirname, '../src/lib/shots.ts');

/** Name: the picture it comes from, and for a detail left, top, width and height. */
const SHOTS = {
  channel: ['channel-members'],
  'channel-detail': ['channel', [644, 170, 1400, 1240]],
  'servers-detail': ['channel', [0, 0, 1240, 930]],
  'text-detail': ['channel', [644, 580, 1480, 1110]],
  'occupants-detail': ['voice-grid', [0, 460, 640, 480]],
  'channels-tall': ['voice-grid', [0, 0, 640, 1080]],
  'call-detail': ['call', [640, 114, 2200, 1650]],
  call: ['call'],
  'screen-detail': ['voice-screen', [640, 114, 2120, 1590]],
  'direct-detail': ['direct', [640, 590, 1240, 930]],
  direct: ['direct'],
  'friends-detail': ['friends', [1080, 60, 1480, 1110]],
  'file-detail': ['direct', [640, 905, 960, 720]],
  'notifications-detail': ['notifications', [1080, 60, 1320, 990]],
  search: ['search'],
  'search-detail': ['search', [2180, 0, 700, 560]],
  group: ['group', [640, 740, 1400, 1100]],
  grid: ['voice-grid'],
  'grid-detail': ['voice-grid', [640, 130, 2220, 1580]],
  speaker: ['voice-speaker'],
  'speaker-detail': ['voice-speaker', [640, 130, 2220, 1580]],
  screen: ['voice-screen'],
  'stage-detail': ['voice-screen', [640, 130, 2220, 1580]],
  ringing: ['ringing', [4, 4, 632, 276]],
  switcher: ['switcher', [4, 4, 1112, 1200]],
  role: ['role', [4, 4, 832, 1600]],
  'role-detail': ['role', [0, 600, 840, 630]],
  permissions: ['channel-permissions', [4, 4, 832, 980]],
  reports: ['reports', [1080, 60, 1360, 700]],
  log: ['moderation-log', [1080, 60, 1360, 1000]],
  invitations: ['invitations', [1080, 60, 1360, 560]],
  voice: ['settings-voice-and-video'],
};

await mkdir(to, { recursive: true });
const sizes = {};
await Promise.all(
  Object.entries(SHOTS).map(async ([name, [source, cut]]) => {
    const file = join(from, `${source}.png`);
    const { width, height } = cut
      ? { width: cut[2], height: cut[3] }
      : await sharp(file).metadata();
    sizes[name] = { width, height };
    for (const size of new Set([...WIDTHS.filter((each) => each < width), width])) {
      const picture = sharp(file);
      if (cut) picture.extract({ left: cut[0], top: cut[1], width: cut[2], height: cut[3] });
      await picture
        .resize(size)
        .webp({ quality: 84, effort: 6 })
        .toFile(join(to, `${name}-${size}.webp`));
    }
  }),
);
const sorted = Object.fromEntries(Object.keys(SHOTS).map((name) => [name, sizes[name]]));
await writeFile(
  list,
  await format(
    `// Written by capture/images.mjs. Width and height of every picture in public/shots.
export const SHOTS = ${JSON.stringify(sorted)} as const;
export type ShotName = keyof typeof SHOTS;`,
    { ...(await resolveConfig(list)), parser: 'typescript' },
  ),
);
