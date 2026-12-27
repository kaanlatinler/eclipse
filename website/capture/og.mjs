/** Draws public/og.png, the preview of links to the website. `pnpm og` after a change of its text. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const root = join(import.meta.dirname, '..');
const data = async (path, type) =>
  `data:${type};base64,${(await readFile(join(root, path))).toString('base64')}`;
const font = await data(
  'node_modules/@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2',
  'font/woff2',
);
const shot = await data('public/shots/grid-1920.webp', 'image/webp');

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(`<style>
  @font-face { font-family: S; src: url(${font}); font-weight: 400 900 }
  * { margin: 0; box-sizing: border-box }
  body { width: 1200px; height: 630px; overflow: hidden; background: #0e0d12; color: #ebe9f1;
    font: 400 26px/1.4 S; position: relative }
  .moon { position: absolute; left: 540px; top: -170px; width: 760px; overflow: hidden }
  .shot { position: absolute; left: 610px; top: 150px; width: 860px; border-radius: 14px;
    box-shadow: 0 0 0 1px #33313c, 0 30px 80px #000c }
  .text { position: absolute; left: 64px; top: 0; bottom: 0; width: 500px; display: flex;
    flex-direction: column; justify-content: center }
  h1 { font-size: 68px; line-height: .98; letter-spacing: -.045em; font-weight: 680 }
  p { margin-top: 28px; color: #a29eb0 }
  b { position: absolute; top: 56px; font-size: 32px; font-weight: 680; letter-spacing: -.035em }
</style>
<svg class="moon" viewBox="0 0 200 200"><circle cx="100" cy="100" r="100" fill="#9583f5"/>
<circle cx="113.2" cy="86.8" r="90" fill="#0e0d12"/></svg>
<img class="shot" src="${shot}"><div class="text"><b>Eclipse</b><h1>Your whole community, in one window.</h1>
<p>Desktop communication platform</p></div>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: join(root, 'public/og.png') });
await browser.close();
