#!/bin/sh
# Takes the pictures on a virtual screen. Needs the development services and `pnpm build`, and
# what the desktop tests need: xvfb and openbox.
cd "$(dirname "$0")" || exit 1
exec xvfb-run -a -s '-screen 0 3840x2400x24' sh -c 'openbox & exec node capture.mjs'
