#!/bin/sh
# Runs a command on a virtual screen that has a window manager. Without one, X11 lists no windows
# to share. Needs xvfb and openbox, and xdotool for the shortcut that works in any program.
exec xvfb-run -a sh -c 'openbox & exec "$@"' sh "$@"
