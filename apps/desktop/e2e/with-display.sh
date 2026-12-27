#!/bin/sh
# Runs a command on a virtual screen that has a window manager. Without one, X11 lists no windows
# to share. Needs xvfb and openbox.
exec xvfb-run -a sh -c 'openbox & exec "$@"' sh "$@"
