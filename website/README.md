# Eclipse website

The product website: what Eclipse is, what it does, downloads, help and legal texts. It is not a web version of the app. Next.js writes plain files into `out/`, so any web server can serve it and nothing has to run behind it.

It is a project of its own. It is not part of the pnpm workspace above it, and nothing of the app depends on it.

```sh
cd website
pnpm install
pnpm dev                                      # http://localhost:3000
pnpm lint && pnpm typecheck && pnpm test
pnpm build                                    # for a look: no address, hidden from search engines
SITE_URL=https://www.example.com pnpm build   # for the public
CHROMIUM=/usr/bin/google-chrome pnpm test:site  # goes through out/, with the same SITE_URL
node test/serve.mjs                           # shows out/ on port 4173
```

## Where things are

| What | Where |
| --- | --- |
| Name, repository, support email, invitation, social accounts | `src/config/site.ts` |
| Versions, installers, system requirements | `src/config/releases.ts` |
| What the legal pages need to know | `src/config/legal.ts` |
| All texts | `src/content/en/` |
| Colors, type, motion | `src/app/globals.css` |
| Pages, and the parts they are made of | `src/views/`, `src/components/` |
| Pictures of the app, and how they are made | `public/shots/`, `capture/` |

What is `null` in `src/config` does not exist yet. The pages then say so, or leave it out.

## Before it goes online

1. Choose the address and build with `SITE_URL`.
2. Fill in `supportEmail` and `communityInvite` in `src/config/site.ts`.
3. Fill in `src/config/legal.ts`, have a lawyer read both texts, and set `reviewed` to true. Until then both pages are marked as drafts, with the gaps in yellow, and search engines are told to leave them out.
4. Copy `out/` to the server. Build on Linux: on Windows, Next.js 16.5.3 gives some of the `.txt` files that pages load ahead wrong names, which are then missing (404). `deploy/nginx.conf` is an example for an Nginx that is already there.

## A new release

Publish it on GitHub first. Then add it at the top of `releases` in `src/config/releases.ts`, with the address, size and SHA-256 of each installer, and its date:

```ts
{
  version: '0.1.0',
  channel: 'stable',
  date: 'YYYY-MM-DD',
  files: [
    { platform: 'windows', architecture: 'x64', format: 'exe', url: '…', bytes: 0, sha256: '…' },
  ],
},
```

Say what changed in `src/content/en/changelog.ts`. `pnpm test` finds a missing or impossible entry. All download buttons, the footer and the changelog follow from this list.

## Another language

1. Copy `src/content/en` to `src/content/tr` and translate. TypeScript compares it with the English one.
2. Add `tr` to `Locale`, `LOCALES`, `contents` and `prefixes` (`'/tr'`) in `src/content/index.ts`.
3. Copy `src/app/(en)` to `src/app/(tr)/tr`, and change the language in its short files. The layout moves to `src/app/(tr)/layout.tsx`.
4. Add a link between the languages to the footer. The sitemap and the `hreflang` entries follow from `LOCALES`.

The Turkish letters that English lacks (ğ, ş, ı, İ) are in the `latin-ext` file of the font. Add it in `src/lib/font.ts` as a second font that follows the first in `--font-sans`.

## New pictures

The pictures show the real app. Drawn people talk in it through made-up cameras. As an ordinary user, on Linux with xvfb and openbox, with the development services of the app running and the app built (`docs/DEVELOPMENT.md`):

```sh
capture/run.sh     # makes sample accounts and takes the pictures. Only for a development database
pnpm run images    # cuts them and writes all sizes
CHROMIUM=/usr/bin/google-chrome pnpm run og   # the preview for links
```
